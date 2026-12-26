-- Files sent while signing up, straight to the organiser's Google Drive. Run in the Supabase SQL editor after
-- 22-contest-editor.sql, before pushing the code that goes with it. It can be run again without harm.
-- If 1, 18, 19, 20 or 22 is ever run again, run this one after it.
--   * The files are never here, only who sent what and its number in the Drive.
--   * The database and the script in Google (drive-upload on the organiser's PC) share a key. The database signs a ticket that says
--     which folder and name a file gets; the script answers with a signed proof. So a browser cannot make up either.
--   * A contest's file locks when the payment is confirmed. The admin can unlock it for one replacement.

do $$ begin
  if to_regprocedure('public.admin_save_contest(text, jsonb, boolean)') is null then raise exception 'Run 22-contest-editor.sql first.'; end if;
end $$;

---------------------------------------------------------------- tables

-- The script's address and key. One row. Not in the backup, because the key is a secret: paste both again after a restore.
create table if not exists app.drive (
  only_row boolean primary key default true check (only_row),
  url text not null,
  key text not null
);

-- place: a contest's id, or 'call' (the ambassador application). field: the question's id, or 'photo'.
-- state: 'asked' (a ticket was given), 'here' (in the Drive), 'gone' (replaced or deleted).
create table if not exists app.files (
  id uuid primary key default gen_random_uuid(),
  profile int not null references app.profiles(number) on update cascade on delete cascade,
  place text not null,
  field text not null,
  name text not null,                      -- as it was called on the person's device
  drive_name text not null,
  state text not null default 'asked' check (state in ('asked', 'here', 'gone')),
  size int,
  drive_id text,
  folder_id text,
  thumb text,                              -- a small picture of an ambassador's photo, so the admin need not open the Drive for each
  at timestamptz not null default now()
);
create index if not exists files_mine on app.files (profile, place, field, state);
create index if not exists files_place on app.files (place, state);
alter table app.entries add column if not exists files_open boolean not null default false;   -- unlocked by the admin, for one replacement

alter table app.drive enable row level security;
alter table app.files enable row level security;
revoke all on app.drive, app.files from public, anon, authenticated;

---------------------------------------------------------------- signing

create or replace function app.hmac(msg text, key text) returns text language plpgsql immutable set search_path = '' as $$
declare k bytea := convert_to(key, 'UTF8'); i bytea; o bytea; n int;
begin
  if length(k) > 64 then k := sha256(k); end if;
  k := k || decode(repeat('00', 64 - length(k)), 'hex');
  i := k; o := k;
  for n in 0..63 loop
    i := set_byte(i, n, get_byte(k, n) # 54);
    o := set_byte(o, n, get_byte(k, n) # 92);
  end loop;
  return encode(sha256(o || sha256(i || convert_to(msg, 'UTF8'))), 'hex');
end $$;

create or replace function app.the_drive() returns app.drive language plpgsql stable set search_path = '' as $$
declare d app.drive;
begin
  select * into d from app.drive;
  if d.url is null then perform app.fail('Files cannot be sent yet. Please try again later.'); end if;
  return d;
end $$;

-- What the browser passes to the script. t is text, because the signature is over these exact letters.
create or replace function app.ticket(what jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare d app.drive := app.the_drive(); t text;
begin
  t := (what || jsonb_build_object('until', floor(extract(epoch from now()))::bigint + 3600))::text;
  return jsonb_build_object('url', d.url, 't', t, 's', app.hmac(t, d.key));
end $$;

---------------------------------------------------------------- which file belongs to which answer

-- The newest file of each file question of a contest: {"q2": "<file id>"}, '' when there is none. What the browser says does not count.
create or replace function app.my_files(c app.contests, me int) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(f ->> 'id', coalesce((select x.id::text from app.files x where x.profile = me and x.place = c.id and x.field = f ->> 'id'
      and x.state = 'here' order by x.at desc limit 1), '')), '{}')
  from jsonb_array_elements(c.fields) f where coalesce((f ->> 'file')::boolean, false) and not coalesce((f ->> 'off')::boolean, false) $$;

-- The file answers an entry already has.
create or replace function app.old_files(c app.contests, info jsonb) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(f ->> 'id', info -> (f ->> 'id')), '{}') from jsonb_array_elements(c.fields) f
  where coalesce((f ->> 'file')::boolean, false) and info ? (f ->> 'id') $$;

-- The one in 22, with its own words for a missing file.
create or replace function app.check_info(c app.contests, input jsonb, allow_blank boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare f jsonb; v text; result jsonb := '{}';
begin
  for f in select * from jsonb_array_elements(c.fields) loop
    continue when coalesce((f ->> 'off')::boolean, false);
    v := app.plain(input ->> (f ->> 'id'));
    if length(v) > 500 then perform app.fail('This answer is too long.', 'info_' || (f ->> 'id')); end if;
    if v <> '' and jsonb_typeof(f -> 'options') = 'array' and not (f -> 'options') ? v
      then perform app.fail('Choose one of the options.', 'info_' || (f ->> 'id')); end if;
    if v = '' and coalesce((f ->> 'required')::boolean, false) and not allow_blank
      then perform app.fail(case when coalesce((f ->> 'file')::boolean, false) then 'Send this file first.' else 'This is needed for this contest.' end, 'info_' || (f ->> 'id')); end if;
    result := result || jsonb_build_object(f ->> 'id', v);
  end loop;
  return result;
end $$;

-- The one in 22. A file answer changes only when a new file arrives (file_received).
create or replace function public.update_answers(entry int, info jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry); c app.contests;
begin
  if not coalesce(now() <= (select answers_editable_until from app.settings), false)
    then perform app.fail('The time to change this is over. Contact the organisers.'); end if;
  select * into c from app.contests where id = e.contest_id;
  update app.entries x set info = app.kept_info(c, e.info) || app.check_info(c, app.no_files(c, coalesce(update_answers.info, '{}')) || app.old_files(c, e.info), false) where x.id = e.id;
end $$;

-- Answers without anything typed for a file question.
create or replace function app.no_files(c app.contests, info jsonb) returns jsonb language sql stable set search_path = '' as $$
  select info - coalesce((select array_agg(f ->> 'id') from jsonb_array_elements(c.fields) f where coalesce((f ->> 'file')::boolean, false)), '{}') $$;

---------------------------------------------------------------- sending

-- Whether this person may send a file here now. Fails with the reason.
create or replace function app.may_send(me int, place text, field text) returns text language plpgsql stable set search_path = '' as $$
declare c app.contests; s app.settings; k app.call_setup; e app.entries; label text;
begin
  if place = 'call' then
    select * into k from app.call_setup;
    if field <> 'photo' then perform app.fail('Unknown file.'); end if;
    if k.opens_at is null or now() < k.opens_at then perform app.fail('Applications have not opened yet.'); end if;
    if now() > k.closes_at or k.published_at is not null then perform app.fail('Applications are closed.'); end if;
    return 'Photo';
  end if;
  select * into c from app.contests t where t.id = may_send.place;
  select f ->> 'label' into label from jsonb_array_elements(c.fields) f
    where f ->> 'id' = field and coalesce((f ->> 'file')::boolean, false) and not coalesce((f ->> 'off')::boolean, false);
  if label is null then perform app.fail('This contest does not ask for this file. Reload the page.'); end if;
  select * into s from app.settings;
  select * into e from app.entries x where x.contest_id = c.id and x.leader = me;
  if e.id is not null then
    if e.files_open then return label; end if;
    if e.pay_status = 'verified' then perform app.fail('Your payment is confirmed, so this file is locked. If it is the wrong one, contact the organisers.'); end if;
    if not coalesce(now() <= s.answers_editable_until, false) then perform app.fail('The time to change this is over. Contact the organisers.'); end if;
    return label;
  end if;
  if exists (select 1 from app.holds h where h.profile = me and h.contest_id = c.id and h.until > now() - interval '1 day') then return label; end if;
  if not c.open or now() < s.registration_opens or now() > s.registration_closes then perform app.fail('This contest is not open for registration.'); end if;
  return label;
end $$;

-- Step 1: a ticket for one file. The name in the Drive starts with the person's ID.
create or replace function public.file_ticket(place text, field text, file_name text, size bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); label text := app.may_send(me, place, field); f app.files; p app.profiles; d app.drive := app.the_drive(); folder text;
begin
  if size is null or size < 1 or size > 30000000 then perform app.fail('The file is too big. The limit is 30 MB.'); end if;
  delete from app.files x where x.state = 'asked' and x.at < now() - interval '1 day';
  if (select count(*) from app.files x where x.profile = me and x.at > now() - interval '1 hour') >= 20
    then perform app.fail('You have sent many files in a short time. Please try again in an hour.'); end if;
  select * into p from app.profiles x where x.number = me;
  folder := case when place = 'call' then 'Ambassador photos' else (select c.name from app.contests c where c.id = file_ticket.place) end;
  insert into app.files (profile, place, field, name, drive_name)
    values (me, file_ticket.place, file_ticket.field, left(coalesce(nullif(app.plain(file_name), ''), 'file'), 200), left(app.code(me) || ' ' || p.name || ', ' || label, 110)) returning * into f;
  return app.ticket(jsonb_build_object('id', f.id, 'folder', folder, 'name', f.drive_name)) || jsonb_build_object('id', f.id);
end $$;

-- Step 2: the script's proof. The new file takes the place of the old one in the entry or application, and only then may the old one go:
-- the answer holds a ticket for putting it in the Drive's trash, or null.
create or replace function public.file_received(file uuid, drive_id text, folder_id text, size int, proof text, thumb text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); d app.drive := app.the_drive(); f app.files; old text[]; e app.entries;
begin
  select * into f from app.files x where x.id = file_received.file and x.profile = me for update;
  if f.id is null then perform app.fail('This file is not known here. Please choose it again.'); end if;
  if coalesce(proof, '') <> app.hmac(concat_ws('|', 'got', f.id, drive_id, size, folder_id), d.key) then perform app.fail('The file could not be confirmed. Please choose it again.'); end if;
  if f.state = 'here' then return null; end if;   -- told twice
  if f.state <> 'asked' then perform app.fail('Please choose the file again.'); end if;
  if f.place <> 'call' or length(thumb) > 30000 or thumb !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' then thumb := null; end if;
  update app.files x set state = 'here', drive_id = file_received.drive_id, folder_id = file_received.folder_id, size = file_received.size, at = clock_timestamp(),
    thumb = file_received.thumb where x.id = f.id;
  with gone as (update app.files x set state = 'gone', thumb = null
    where x.profile = me and x.place = f.place and x.field = f.field and x.state = 'here' and x.id <> f.id returning x.drive_id as d)
  select array_agg(g.d) into old from gone g where g.d is not null;
  if f.place = 'call' then
    update app.applications a set answers = a.answers || jsonb_build_object('photo', f.id) where a.profile = me;
  else
    select * into e from app.entries x where x.contest_id = f.place and x.leader = me for update;
    if e.id is not null then update app.entries x set info = x.info || jsonb_build_object(f.field, f.id::text), files_open = false where x.id = e.id; end if;
  end if;
  return case when old is not null then app.ticket(jsonb_build_object('id', gen_random_uuid(), 'trash', to_jsonb(old))) end;
end $$;

-- For the ambassador application, called while it is being saved.
create or replace function app.need_photo(me int) returns text language plpgsql stable set search_path = '' as $$
declare v text;
begin
  select x.id::text into v from app.files x where x.profile = me and x.place = 'call' and x.field = 'photo' and x.state = 'here' order by x.at desc limit 1;
  if v is null then perform app.fail('Send your photo first.', 'photo'); end if;
  return v;
end $$;

---------------------------------------------------------------- admin

create or replace function public.admin_unlock_files(entry int, is_open boolean) returns void language plpgsql security definer set search_path = '' as $$
declare e app.entries;
begin
  perform app.require_role('admin');
  e := app.entry(entry);
  update app.entries x set files_open = coalesce(is_open, false) where x.id = e.id;
end $$;

-- Every file that is in the Drive, and whether the Drive is connected. The key is never sent.
create or replace function public.admin_files() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return jsonb_build_object('url', (select d.url from app.drive d),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'who', app.code(f.profile), 'place', f.place, 'field', f.field, 'name', f.name, 'drive_name', f.drive_name,
      'size', f.size, 'drive', f.drive_id, 'folder', f.folder_id, 'thumb', f.thumb, 'at', f.at) order by f.at), '[]') from app.files f where f.state = 'here'));
end $$;

-- An empty key keeps the one that is there.
create or replace function public.admin_set_drive(url text, key text) returns void language plpgsql security definer set search_path = '' as $$
declare u text := btrim(coalesce(url, '')); k text := btrim(coalesce(key, ''));
begin
  perform app.require_role('admin');
  if u !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,}/exec$' then perform app.fail('Paste the Web app URL. It starts with https://script.google.com/macros/s/ and ends with /exec', 'url'); end if;
  if k = '' then select d.key into k from app.drive d; end if;
  if coalesce(k, '') !~ '^[A-Za-z0-9]{32,200}$' then perform app.fail('Paste the KEY from the setup log.', 'key'); end if;
  insert into app.drive (url, key) values (u, k) on conflict (only_row) do update set url = excluded.url, key = excluded.key;
end $$;

-- "Check the connection": a ticket that saves nothing, and whether the answer to it is right.
create or replace function public.admin_drive_ping() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i uuid := gen_random_uuid();
begin
  perform app.require_role('admin');
  return app.ticket(jsonb_build_object('id', i, 'ping', true)) || jsonb_build_object('id', i);
end $$;
create or replace function public.admin_drive_pong(id uuid, proof text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return coalesce(proof, '') = app.hmac('ping|' || id, (app.the_drive()).key);
end $$;

-- After the results: the photos of people who are not ambassadors, 50 at a time. Null when none are left.
create or replace function public.admin_drop_photos() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ids jsonb; i uuid := gen_random_uuid();
begin
  perform app.require_role('admin');
  if not exists (select 1 from app.call_setup s where s.published_at is not null) then perform app.fail('Publish the results first.'); end if;
  select jsonb_agg(z.drive_id) into ids from (select f.drive_id from app.files f where f.place = 'call' and f.state = 'here' and app.not_ambassador(f.profile) order by f.at limit 50) z;
  if ids is null then return null; end if;
  return app.ticket(jsonb_build_object('id', i, 'trash', ids));
end $$;
create or replace function app.not_ambassador(who int) returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from app.ambassadors b where b.profile = who and b.kind = 'amb')
    and not exists (select 1 from app.applications a where a.profile = who and a.choice = 'yes') $$;
-- t and s: the ticket as it was given. proof: the script's answer to it.
create or replace function public.admin_photos_dropped(t text, s text, proof text) returns int language plpgsql security definer set search_path = '' as $$
declare k text := (app.the_drive()).key; n int;
begin
  perform app.require_role('admin');
  if coalesce(s, '') <> app.hmac(t, k) or coalesce(proof, '') <> app.hmac('trash|' || (t::jsonb ->> 'id'), k) then perform app.fail('The Drive did not confirm this. Try again.'); end if;
  update app.files f set state = 'gone', thumb = null where f.place = 'call' and f.state = 'here' and f.drive_id in (select jsonb_array_elements_text(t::jsonb -> 'trash'));
  get diagnostics n = row_count;
  return n;
end $$;

-- The one in 20. A contest that asks for a file needs the Drive.
create or replace function public.admin_set_contest_open(contest text, is_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c app.contests;
begin
  perform app.require_role('admin');
  if is_open is null then perform app.fail('Choose open or closed.'); end if;
  select t.* into c from app.contests t where t.id = admin_set_contest_open.contest for update;
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  if is_open and c.tba then perform app.fail('Add this contest''s details first. It is still TBA.'); end if;
  if is_open and app.numbers(c.id) = '[]' then perform app.fail('Add a payment number for this contest first.'); end if;
  if is_open and app.my_files(c, 0) <> '{}' and not exists (select 1 from app.drive d) then perform app.fail('This contest asks for a file. Connect your Google Drive under Settings first.'); end if;
  update app.contests t set open = is_open where t.id = c.id;
end $$;

---------------------------------------------------------------- small changes inside older functions

do $$
declare
  d text; x record;
begin
  for x in select * from (values
    ('app.check_entry(int, text, text, text[], jsonb, boolean)', 'app.my_files', 'app.check_info(c, check_entry.info, false)',
      'app.check_info(c, coalesce(check_entry.info, ''{}'') || app.my_files(c, me), false)', 20),
    ('public.admin_fix_entry(int, text, jsonb, text, text, text, text, int, int)', 'app.old_files', 'app.kept_info(c, e.info) || app.check_info(c, admin_fix_entry.info, true)',
      'app.kept_info(c, e.info) || app.check_info(c, admin_fix_entry.info, true) || app.old_files(c, e.info)', 22),
    ('public.apply_ambassador(jsonb)', 'app.need_photo', 'jsonb_build_object(''department'', v_dept,', 'jsonb_build_object(''photo'', app.need_photo(me), ''department'', v_dept,', 20),
    ('public.my_page()', 'files_open', '''later'', e.later,', '''later'', e.later, ''files_open'', e.files_open,', 22),
    ('public.my_page()', 'app.files', 'return jsonb_build_object(
    ''profile'', to_jsonb(p)', 'return jsonb_build_object(
    ''files'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', f.id, ''place'', f.place, ''field'', f.field, ''name'', f.name, ''size'', f.size) order by f.at), ''[]'')
      from app.files f where f.profile = p.number and f.state = ''here''),
    ''profile'', to_jsonb(p)', 20),
    ('public.admin_save_contest(text, jsonb, boolean)', '''file'', case', '''options'', opts, ''off'',', '''options'', opts, ''file'', case when (f ->> ''file'')::boolean then true end, ''off'',', 22),
    ('public.admin_save_contest(text, jsonb, boolean)', 'change its kind', 'where x ->> ''id'' <> all(ids)', 'where (x ->> ''id'' <> all(ids) /* or change its kind */
      or (x -> ''file'') is distinct from (select y -> ''file'' from jsonb_array_elements(list) y where y ->> ''id'' = x ->> ''id''))', 22)
  ) v(fn, has, old, new, made_in) loop
    d := pg_get_functiondef(x.fn::regprocedure);
    continue when position(x.has in d) > 0;
    if position(x.old in d) = 0 then raise exception '% was not as expected. Run files 20, 21 and 22 again, then this one.', x.fn; end if;
    execute replace(d, x.old, x.new);
  end loop;

  d := pg_get_functiondef('public.admin_backup()'::regprocedure);
  if position('''schema'', 23' in d) = 0 then
    if position('''schema'', 22' in d) = 0 then raise exception 'admin_backup was not as expected. Run 22-contest-editor.sql again, then this file.'; end if;
    d := replace(d, '''schema'', 22', '''schema'', 23');
    if position('app.files x' in d) = 0 then
      d := replace(d, '''audit_log'',', '''files'',        (select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from app.files x),
      ''audit_log'',');
    end if;
    execute d;
  end if;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('file_ticket', 'file_received', 'update_answers', 'admin_unlock_files', 'admin_files', 'admin_set_drive', 'admin_drive_ping', 'admin_drive_pong',
      'admin_drop_photos', 'admin_photos_dropped', 'admin_set_contest_open')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select 'Done. Files go to the Drive once it is connected under Admin, Settings, Google Drive.' as result;
