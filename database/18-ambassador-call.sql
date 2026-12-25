-- The call for campus ambassadors, the real contests (as TBA), and Google Form links from the site.
-- Run once, in the Supabase SQL editor, after 17-history-errors.sql. Safe to run again.
--   * Before launch: clear the test data first (notes/Commands.md, "Before opening registration"), then run this.
--     A made-up contest is removed only when nobody is in it. If any is left, the last line says so: clear, run again.
--   * People apply between two dates. The CV goes through a Google Form, as contest files do.
--   * The admin marks each applicant. Nobody sees it until the results are published, which also makes the codes.
--   * A contest marked "tba" shows its name and time only, and cannot be open.
-- If you ever run 7, 9, 12, 13, 14, 15, 16 or 17 again, run this file again after them.

do $$ begin
  if to_regclass('app.errors') is null then raise exception 'Run 17-history-errors.sql first.'; end if;
end $$;

---------------------------------------------------------------- contests that are not announced yet

alter table app.contests add column if not exists tba boolean not null default false;
alter table app.contests drop constraint if exists contests_tba_closed;
alter table app.contests add constraint contests_tba_closed check (not (tba and open));

-- The made-up contests from 2-placeholder-data.sql, unless someone is in them.
delete from app.contests c where c.id in ('solo', 'team', 'quiz', 'cad', 'poster', 'showcase')
  and c.about like '%Placeholder description for the demo.' and not exists (select 1 from app.entries e where e.contest_id = c.id);

-- Type, team size and fee are not known yet, so the site does not show them while tba is true.
insert into app.contests (id, name, type, max_members, fee, open, tba, sort, date_text, venue, about, rules) values
  ('truss', 'House of Trusses', 'team', 3, 0, false, true, 11, '29 January 2027, 10:45 AM to 1:00 PM and 2:30 PM to 4:00 PM', 'Auditorium Complex',
   'Build a truss and see how much load it takes.',
   '["At least one teammate must be at the truss venue at all times.", "Testing stops for lunch and Jummah, then the same queue continues."]'),
  ('tower', 'Paper Tower Challenge', 'team', 3, 0, false, true, 12, '29 January 2027, 2:30 PM to 4:00 PM', 'CE Building', 'Build a tower from paper.', '[]'),
  ('draft', 'Draft It!', 'team', 3, 0, false, true, 13, '29 January 2027, 11:30 AM to 12:25 PM', 'CE Building', 'Test your drafting skills.', '[]'),
  ('concrete', 'Eco-Concrete', 'team', 3, 0, false, true, 14, '29 January 2027, 2:30 PM to 4:00 PM', 'CE Building', 'A hands-on concrete contest.', '[]'),
  ('mechanics', 'Mechanics Mayhem', 'team', 3, 0, false, true, 15, '29 January 2027, 10:45 AM to 11:15 AM', 'CE Building', 'A round on engineering mechanics.', '[]'),
  ('blitz', 'Brainy Blitz', 'team', 3, 0, false, true, 16, '29 January 2027, 2:30 PM to 2:50 PM and 4:00 PM to 4:40 PM', 'CE Building, final in the Auditorium Complex',
   'A quiz with a preliminary round and a final.', '[]'),
  ('poster-paradox', 'Poster Paradox', 'team', 3, 0, false, true, 17, '29 January 2027, 10:45 AM to 1:00 PM', 'CE Building', 'Present your idea on a poster.', '[]'),
  ('datathon', 'ResilAIence: The AI Datathon', 'team', 3, 0, false, true, 18, 'Dates TBA', 'Online', 'Solve a national problem with a real dataset and AI.', '[]')
on conflict (id) do nothing;

-- The queue screens belong to House of Trusses.
update app.truss_setup set contest = 'truss' where contest is null;

-- The made-up dates. Empty means not set, so the site does not show them.
update app.settings set registration_closes = null where registration_closes = '2027-01-31 23:59:59+06';
update app.settings set answers_editable_until = null where answers_editable_until = '2027-02-05 23:59:59+06';

create or replace function public.admin_set_contest_open(contest text, is_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c app.contests;
begin
  perform app.require_role('admin');
  if is_open is null then perform app.fail('Choose open or closed.'); end if;
  select * into c from app.contests x where x.id = admin_set_contest_open.contest for update;
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  if is_open and c.tba then perform app.fail('Add this contest''s details first. It is still TBA.'); end if;
  update app.contests x set open = is_open where x.id = c.id;
end $$;

---------------------------------------------------------------- the call

create table if not exists app.call_setup (
  only_row boolean primary key default true check (only_row),   -- there is one row
  opens_at timestamptz,          -- no opening date means there is no call
  closes_at timestamptz,
  published_at timestamptz,      -- when the results were shown
  form_url text,                 -- the Google Form for the CV, with CELID where the ID goes
  check (closes_at > opens_at)
);
insert into app.call_setup (opens_at, closes_at) values ('2027-01-01 00:00+06', '2027-01-07 23:59:59+06') on conflict do nothing;

create table if not exists app.applications (
  profile int primary key references app.profiles(number) on delete cascade,   -- one person, one application
  year text not null check (year in ('1st', '2nd', '3rd', '4th', '5th', 'Masters')),
  why text not null check (length(why) between 1 and 600),
  choice text check (choice in ('yes', 'no')),   -- empty: not decided
  applied_at timestamptz not null default now()
);
alter table app.call_setup enable row level security;
alter table app.applications enable row level security;
revoke all on app.call_setup, app.applications from public, anon, authenticated;

drop trigger if exists log on app.call_setup;
create trigger log after insert or update or delete on app.call_setup for each row execute function app.log_change();
drop trigger if exists log on app.applications;
create trigger log after insert or update or delete on app.applications for each row execute function app.log_change();

-- Same as 16-registration-checks.sql, with the call's dates and which contest has the test queue.
create or replace function public.public_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'only_row' from app.settings s),
    'universities', (select coalesce(jsonb_agg(name order by name), '[]') from app.universities where approved),
    'contests', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('seats_taken',
                   case when c.seat_limit is not null then (select count(*) from app.entries e
                     where e.contest_id = c.id and e.pay_status <> 'rejected') end,
                   'tool', case when c.id = (select t.contest from app.truss_setup t) then 'queue' end) order by c.sort, c.name), '[]') from app.contests c),
    'call', (select jsonb_build_object('opens', s.opens_at, 'closes', s.closes_at, 'published', s.published_at is not null)
             from app.call_setup s where s.opens_at is not null),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'text', n.heading, 'heading', n.heading, 'body', n.body,
                  'important', n.important, 'made_at', n.made_at) order by n.id desc), '[]')
                from (select * from app.notices order by id desc limit 30) n))
$$;

-- The caller's own application. The answer is here only once the results are published.
create or replace function public.my_call() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text := app.email(); n int; s app.call_setup; a app.applications;
begin
  select p.number into n from app.profiles p where p.email = v_email;
  if n is null then return null; end if;
  select * into a from app.applications x where x.profile = n;
  if a.profile is null then return null; end if;
  select * into s from app.call_setup;
  return jsonb_build_object('year', a.year, 'why', a.why,
    'form_url', case when now() between s.opens_at and s.closes_at and s.published_at is null then s.form_url end,
    'result', case when s.published_at is null then null
      when a.choice = 'yes' or exists (select 1 from app.ambassadors b where b.profile = n and b.kind = 'amb') then 'yes' else 'no' end);
end $$;

-- Applying again while the call is open changes the answers.
create or replace function public.apply_ambassador(year text, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); s app.call_setup; w text := btrim(regexp_replace(coalesce(why, ''), E'\r', '', 'g'));
begin
  select * into s from app.call_setup;
  if s.opens_at is null or now() < s.opens_at then perform app.fail('Applications have not opened yet.'); end if;
  if s.published_at is not null or now() > s.closes_at then perform app.fail('Applications are closed.'); end if;
  if year is null or year not in ('1st', '2nd', '3rd', '4th', '5th', 'Masters') then perform app.fail('Choose your year.', 'year'); end if;
  if length(w) < 10 then perform app.fail('Write a sentence or two.', 'why'); end if;
  if length(w) > 600 then perform app.fail('Keep it under 600 characters.', 'why'); end if;
  insert into app.applications as a (profile, year, why) values (me, apply_ambassador.year, w)
  on conflict (profile) do update set year = excluded.year, why = excluded.why;
end $$;

---------------------------------------------------------------- admin: the call

create or replace function public.admin_applications() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return jsonb_build_object(
    'setup', (select to_jsonb(s) - 'only_row' from app.call_setup s),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', app.code(p.number), 'name', p.name, 'university', p.university,
        'phone', p.phone, 'email', p.email, 'year', a.year, 'why', a.why, 'choice', a.choice, 'at', a.applied_at) order by a.applied_at, p.number), '[]')
      from app.applications a join app.profiles p on p.number = a.profile));
end $$;

-- A Google Form link in the pre-filled form, or null for none.
create or replace function app.check_form(url text) returns text language plpgsql set search_path = '' as $$
declare u text := btrim(coalesce(url, ''));
begin
  if u = '' then return null; end if;
  if u !~ '^https://docs\.google\.com/forms/[^\s]+$' then perform app.fail('This is not a Google Forms link.', 'form_url'); end if;
  if position('CELID' in u) = 0 then perform app.fail('CELID is missing. In the form, use Get pre-filled link and type CELID in the CEL ID box.', 'form_url'); end if;
  return u;
end $$;

-- changes may hold any of: opens, closes, form_url
create or replace function public.admin_set_call(changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s app.call_setup;
begin
  perform app.require_role('admin');
  select * into s from app.call_setup for update;
  if changes ? 'opens' then s.opens_at := nullif(changes ->> 'opens', '')::timestamptz; end if;
  if changes ? 'closes' then s.closes_at := nullif(changes ->> 'closes', '')::timestamptz; end if;
  if changes ? 'form_url' then s.form_url := app.check_form(changes ->> 'form_url'); end if;
  if (changes ? 'opens' or changes ? 'closes') then
    if s.published_at is not null then perform app.fail('The results are published, so the dates cannot change.'); end if;
    if s.opens_at is null or s.closes_at is null then perform app.fail('Choose both dates.', 'closes'); end if;
    if s.closes_at <= s.opens_at then perform app.fail('The last day must be after the first.', 'closes'); end if;
  end if;
  update app.call_setup set opens_at = s.opens_at, closes_at = s.closes_at, form_url = s.form_url where only_row;
end $$;

create or replace function public.admin_choose(member_id text, choice text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  if exists (select 1 from app.call_setup s where s.published_at is not null)
    then perform app.fail('The results are published. Add a code under Codes to include someone else.'); end if;
  if choice is not null and choice not in ('yes', 'no') then perform app.fail('Choose selected or not.'); end if;
  update app.applications a set choice = admin_choose.choice where a.profile = app.find(member_id);
  if not found then perform app.fail('This person has not applied.'); end if;
end $$;

-- "Nusrat Jahan" from "... (RUET)" gets NUSRAT-RUET, then NUSRAT-RUET2. Empty when no such code can be made.
create or replace function app.name_code(n int) returns text language plpgsql stable set search_path = '' as $$
declare first text; uni text; base text; v text; i int := 1;
begin
  select upper(regexp_replace(split_part(p.name, ' ', 1), '[^A-Za-z]', '', 'g')),
         upper(regexp_replace(coalesce(substring(p.university from '\(([^)]+)\)\s*$'), p.university), '[^A-Za-z0-9]', '', 'g'))
    into first, uni from app.profiles p where p.number = n;
  if length(first) < 2 or length(uni) < 2 then return ''; end if;
  base := left(first, 9) || '-' || left(uni, 8);
  v := base;
  while exists (select 1 from app.ambassadors a where a.code = v) loop i := i + 1; v := base || i; end loop;
  return v;
end $$;

-- Shows everyone their result and makes a code for each selected person who has none. Returns how many were selected.
create or replace function public.admin_publish_call(places int) returns int
language plpgsql security definer set search_path = '' as $$
declare s app.call_setup; a record; n int := 0;
begin
  perform app.require_role('admin');
  select * into s from app.call_setup for update;
  if s.published_at is not null then perform app.fail('The results are already published.'); end if;
  if s.opens_at is null or now() <= s.closes_at then perform app.fail('Applications are still open. Publish after the last day.'); end if;
  if places is null or places < 1 or places > 100000 then perform app.fail('Enter how many places each code gets.', 'places'); end if;
  if not exists (select 1 from app.applications x where x.choice = 'yes') then perform app.fail('Nobody is selected yet.'); end if;
  for a in select x.profile from app.applications x where x.choice = 'yes' order by x.applied_at, x.profile loop
    n := n + 1;
    if not exists (select 1 from app.ambassadors b where b.profile = a.profile)
      then perform public.admin_add_ambassador(app.code(a.profile), places, app.name_code(a.profile)); end if;
  end loop;
  update app.call_setup set published_at = now() where only_row;
  return n;
end $$;

---------------------------------------------------------------- admin: a contest's Google Form

create or replace function public.admin_forms() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return (select coalesce(jsonb_object_agg(s.contest_id, s.form_url), '{}') from app.submissions s);
end $$;

-- An empty link takes the button away.
create or replace function public.admin_set_form(contest text, form_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  perform app.require_role('admin');
  u := app.check_form(form_url);
  if not exists (select 1 from app.contests c where c.id = contest) then perform app.fail('Unknown contest.'); end if;
  if u is null then delete from app.submissions s where s.contest_id = contest; return; end if;
  insert into app.submissions as s (contest_id, form_url) values (contest, u)
  on conflict (contest_id) do update set form_url = excluded.form_url;
end $$;

---------------------------------------------------------------- the History screen knows applications

create or replace function app.history_kinds(what text, action text, o jsonb, n jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when action = 'update' and (o - '{has_token,place}'::text[]) = (n - '{has_token,place}'::text[]) then null
    when what = 'entries' and action <> 'update' then '{pay,teams}'::text[]
    when what = 'entries' then array_remove(array[
      case when (o -> 'pay_status', o -> 'pay_trx', o -> 'pay_sender', o -> 'pay_method', o -> 'pay_amount')
        is distinct from (n -> 'pay_status', n -> 'pay_trx', n -> 'pay_sender', n -> 'pay_method', n -> 'pay_amount') then 'pay' end,
      case when (o -> 'team_name', o -> 'info', o -> 'contest_id', o -> 'leader', o -> 'ref_code')
        is distinct from (n -> 'team_name', n -> 'info', n -> 'contest_id', n -> 'leader', n -> 'ref_code') then 'teams' end], null)
    when what = 'members' then '{teams}'::text[]
    when what in ('profiles', 'applications') then '{people}'::text[]
    when what in ('kits', 'trusses', 'truss_setup') then '{event}'::text[]
    else '{site}'::text[] end $$;

-- admin_history (17-history-errors.sql) lists the tables that are about a person. Adds this one to its two lists.
do $$
declare d text := pg_get_functiondef('public.admin_history(text, int, text, text, bigint)'::regprocedure);
begin
  if position('''ambassadors'', ''applications''' in d) = 0 then
    d := replace(d, '''kits'', ''ambassadors''', '''kits'', ''ambassadors'', ''applications''');
    if position('''ambassadors'', ''applications''' in d) = 0 then raise exception 'admin_history was not as expected.'; end if;
    execute d;
  end if;
end $$;

---------------------------------------------------------------- the full backup, with the two new tables

create or replace function public.admin_backup() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare data jsonb;
begin
  perform app.require_role('admin');
  select jsonb_build_object(
    'format', 'celenica-backup', 'schema', 18, 'made_at', now(),
    'tables', jsonb_build_object(
      'settings',     (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.settings x),
      'universities', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.universities x),
      'contests',     (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.contests x),
      'profiles',     (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.profiles x),
      'entries',      (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from app.entries x),
      'members',      (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.members x),
      'ambassadors',  (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.ambassadors x),
      'submissions',  (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.submissions x),
      'staff',        (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.staff x),
      'notices',      (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from app.notices x),
      'kits',         (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.kits x),
      'truss_setup',  (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.truss_setup x),
      'trusses',      (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.trusses x),
      'call_setup',   (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.call_setup x),
      'applications', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.applications x),
      'audit_log',    (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from app.audit_log x)))
  into data;
  insert into app.backups (who) values (app.email());
  return data;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('my_call', 'apply_ambassador', 'admin_applications', 'admin_set_call', 'admin_choose', 'admin_publish_call',
      'admin_forms', 'admin_set_form', 'admin_set_contest_open')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select coalesce('Done, but these made-up contests still have test entries: ' || string_agg(c.name, ', ')
  || '. Clear the test data (notes/Commands.md), then run this file again.', 'Done. The real contests are in, marked TBA.') as result
from app.contests c where c.about like '%Placeholder description for the demo.';
