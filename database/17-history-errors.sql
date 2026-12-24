-- The History and Errors screens for the admin. Run once, in the Supabase SQL editor, after
-- 16-registration-checks.sql. Safe to run again. No existing table or row is touched.
--   * admin_history: reads app.audit_log, which has recorded every change since 1-setup.sql.
--   * report_error: the site calls it when something breaks for someone. Signed-out visitors may call it too,
--     so everything it saves is cut short and limited, and it can never fail or answer anything.
--   * Errors are deleted after 30 days. They are not in the backup, like app.backups.

do $$ begin
  if to_regprocedure('app.check_entry(int, text, text, text[], jsonb)') is null
    then raise exception 'Run 16-registration-checks.sql first.'; end if;
end $$;

---------------------------------------------------------------- history

-- The entry a logged row is about, if any.
create or replace function app.history_entry(what text, r jsonb) returns int language sql immutable set search_path = '' as $$
  select (case what when 'entries' then r ->> 'id' when 'members' then r ->> 'entry_id' when 'trusses' then r ->> 'entry' end)::int $$;

create index if not exists audit_log_at on app.audit_log (at desc, id desc);

-- Which filter a change belongs to: pay, people, teams, event or site. An entry can be both a payment and a team change.
-- Null means nothing a person would call a change (saved with nothing different, or only a place in line moved).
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
    when what = 'profiles' then '{people}'::text[]
    when what in ('kits', 'trusses', 'truss_setup') then '{event}'::text[]
    else '{site}'::text[] end $$;

-- Twenty changes at a time, newest first. Rows saved together by one person are one change (a team and its invites).
--   person, entry   only what concerns that person or entry
--   kind            pay, people, teams, event or site
--   by_who          me, staff or participants
--   before          the `next` of the page before
create or replace function public.admin_history(person text default null, entry int default null, kind text default null,
                                                by_who text default null, before bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me text := app.email(); num int; mine int[]; helpers text[]; most int := 12; found_rows jsonb; next_id bigint; answer jsonb;
begin
  perform app.require_role('admin');
  if person is not null then
    num := app.find(person);
    select array_agg(distinct x) into mine from (
      select (coalesce(a.new_row, a.old_row) ->> 'entry_id')::int as x from app.audit_log a
        where a.what = 'members' and (coalesce(a.new_row, a.old_row) ->> 'profile')::int = num
      union select (coalesce(a.new_row, a.old_row) ->> 'id')::int from app.audit_log a
        where a.what = 'entries' and (coalesce(a.new_row, a.old_row) ->> 'leader')::int = num) t;
  elsif entry is not null then
    mine := array[entry];
  end if;
  mine := coalesce(mine, '{}');
  -- everyone who has or had a role, except the caller
  select coalesce(array_agg(distinct s.email), '{}') into helpers from (
    select st.email from app.staff st
    union select coalesce(a.new_row, a.old_row) ->> 'email' from app.audit_log a where a.what = 'staff') s where s.email <> me;

  with hits as (
    select a.id, a.at, a.who, app.history_entry(a.what, x.r) as about from app.audit_log a, lateral (select coalesce(a.new_row, a.old_row) as r) x
    where app.history_kinds(a.what, a.action, a.old_row, a.new_row) is not null
      and (admin_history.kind is null or admin_history.kind = any(app.history_kinds(a.what, a.action, a.old_row, a.new_row)))
      and (by_who is null
        or (by_who = 'me' and a.who in (me, 'database owner'))
        or (by_who = 'staff' and a.who = any(helpers))
        or (by_who = 'participants' and a.who not in (me, 'database owner') and not a.who = any(helpers)))
      and ((person is null and admin_history.entry is null)
        or (a.what in ('entries', 'trusses') and app.history_entry(a.what, x.r) = any(mine))
        or (a.what = 'members' and case when num is null then (x.r ->> 'entry_id')::int = any(mine) else (x.r ->> 'profile')::int = num end)
        or (num is not null and a.what = 'profiles' and (x.r ->> 'number')::int = num)
        or (num is not null and a.what in ('kits', 'ambassadors') and (x.r ->> 'profile')::int = num))
  ), groups as (
    select max(h.id) as id, h.at, h.who, array_agg(h.id) as hit, array_agg(h.about) as about from hits h
    group by h.at, h.who having before is null or max(h.id) < before order by max(h.id) desc limit 21
  ), page as (select * from groups order by id desc limit 20)
  select case when (select count(*) from groups) > 20 then (select min(p.id) from page p) end,
    coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'at', p.at, 'who', p.who, 'count', g.n, 'rows', g.rows) order by p.id desc), '[]')
  into next_id, found_rows
  from page p cross join lateral (
    -- On the full page a small change is shown whole, and from a big one (a university merge) only the rows that matched,
    -- and not too many. For one person or entry: the rows that matched, and the rest of the same entry (who was invited).
    select max(b.n) as n, jsonb_agg(jsonb_build_object('what', b.what, 'action', b.action, 'old', b.old_row, 'new', b.new_row) order by b.id)
        filter (where b.pos <= most) as rows
    from (
      select c.*, count(*) over () as n, row_number() over (order by c.id) as pos from (
        select a.*, count(*) over () as whole from app.audit_log a
        where a.at = p.at and a.who = p.who and app.history_kinds(a.what, a.action, a.old_row, a.new_row) is not null) c
      where c.id = any(p.hit)
        or case when person is null and admin_history.entry is null then c.whole <= most
             else app.history_entry(c.what, coalesce(c.new_row, c.old_row)) = any(p.about) end) b) g;

  -- The names behind the numbers, also for people and entries that have since been deleted.
  with r as (
    select x ->> 'what' as what, y.v as v from jsonb_array_elements(found_rows) g, jsonb_array_elements(g -> 'rows') x,
      lateral (values (x -> 'old'), (x -> 'new')) y(v) where jsonb_typeof(y.v) = 'object'
  ), entry_ids as (
    select distinct app.history_entry(what, v) as id from r where what in ('entries', 'members', 'trusses')
  ), entry_rows as (
    select i.id, coalesce(to_jsonb(e), (select a.old_row from app.audit_log a where a.what = 'entries' and a.action = 'delete'
             and (a.old_row ->> 'id')::int = i.id order by a.id desc limit 1)) as v, e.id is not null as there
    from entry_ids i left join app.entries e on e.id = i.id
  ), numbers as (
    select distinct n from (
      select (case what when 'profiles' then v ->> 'number' when 'entries' then v ->> 'leader' else v ->> 'profile' end)::int as n
      from r where what in ('profiles', 'entries', 'members', 'kits', 'ambassadors')
      union select (v ->> 'leader')::int from entry_rows) t where n is not null
  )
  select jsonb_build_object('changes', found_rows, 'next', next_id,
    'people', (select coalesce(jsonb_object_agg(n.n, jsonb_build_object('id', app.code(n.n), 'there', p.number is not null,
        'name', coalesce(p.name, (select a.old_row ->> 'name' from app.audit_log a where a.what = 'profiles' and a.action = 'delete'
          and (a.old_row ->> 'number')::int = n.n order by a.id desc limit 1), app.code(n.n)))), '{}')
      from numbers n left join app.profiles p on p.number = n.n),
    'entries', (select coalesce(jsonb_object_agg(e.id, jsonb_build_object('contest', e.v ->> 'contest_id', 'team', e.v ->> 'team_name',
        'trx', e.v ->> 'pay_trx', 'leader', (e.v ->> 'leader')::int, 'there', e.there)), '{}') from entry_rows e),
    'actors', (select coalesce(jsonb_object_agg(w.who, jsonb_build_object('me', w.who = me,
        'name', (select p.name from app.profiles p where p.email = w.who),
        'role', coalesce((select s.role from app.staff s where s.email = w.who), (select a.old_row ->> 'role' from app.audit_log a
          where a.what = 'staff' and a.action = 'delete' and a.old_row ->> 'email' = w.who order by a.id desc limit 1)))), '{}')
      from (select distinct g ->> 'who' as who from jsonb_array_elements(found_rows) g) w))
  into answer;
  return answer;
end $$;

---------------------------------------------------------------- errors

create table if not exists app.errors (        -- one row for each problem, however often it happens
  id int generated always as identity primary key,
  key text not null unique,                    -- the same title, page and message is the same problem
  title text not null,
  page text not null,
  saw text not null,                           -- what the person was shown
  detail text not null,                        -- for whoever fixes it
  times int not null default 0,
  first_at timestamptz not null,
  last_at timestamptz not null,
  fixed_at timestamptz                         -- empty means new
);
create table if not exists app.error_hits (    -- who it happened to: the newest 50 for each problem
  id bigint generated always as identity primary key,
  error int not null references app.errors(id) on delete cascade,
  at timestamptz not null,
  profile int,                                 -- not a foreign key, so clearing the test data still works
  who text not null check (who in ('person', 'staff', 'no profile', 'signed out')),
  role text,
  device text not null,
  saved_at timestamptz not null default now()
);
create index if not exists error_hits_error on app.error_hits (error, at desc);
create index if not exists error_hits_saved on app.error_hits (saved_at);
alter table app.errors enable row level security;
alter table app.error_hits enable row level security;
revoke all on app.errors, app.error_hits from public, anon, authenticated;

create or replace function app.forget_old_errors() returns void language sql set search_path = '' as $$
  delete from app.error_hits where at < now() - interval '30 days';
  delete from app.errors where last_at < now() - interval '30 days';
$$;

-- problem: { title, page, saw, detail, message, device, ago }. `ago` is in seconds: a phone's clock can be wrong,
-- and an error that happened without signal is sent later.
create or replace function public.report_error(problem jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text; num int; v_role text; kind text; v_key text; happened timestamptz; e_id int; secs numeric;
  cut record;
begin
  if problem is null or jsonb_typeof(problem) <> 'object' or length(problem::text) > 8000 then return; end if;
  v_email := case when auth.jwt() -> 'app_metadata' -> 'providers' ? 'google' then nullif(lower(auth.jwt() ->> 'email'), '') end;
  if v_email is not null then
    select p.number into num from app.profiles p where p.email = v_email;
    select s.role into v_role from app.staff s where s.email = v_email;
  end if;
  kind := case when num is not null then 'person' when v_role is not null then 'staff' when v_email is not null then 'no profile' else 'signed out' end;

  -- Nobody can fill the database: 30 an hour for each person, and 60 for everyone without an ID together.
  if num is not null then
    if (select count(*) from app.error_hits h where h.saved_at > now() - interval '1 hour' and h.profile = num) >= 30 then return; end if;
  elsif (select count(*) from app.error_hits h where h.saved_at > now() - interval '1 hour' and h.profile is null) >= 60 then return;
  end if;

  select left(btrim(coalesce(problem ->> 'title', '')), 120) as title, left(coalesce(problem ->> 'page', ''), 80) as page,
         left(coalesce(problem ->> 'saw', ''), 300) as saw, left(coalesce(problem ->> 'detail', ''), 1500) as detail,
         left(coalesce(problem ->> 'message', ''), 300) as message, left(coalesce(problem ->> 'device', ''), 80) as device into cut;
  if cut.title = '' then return; end if;
  secs := case when jsonb_typeof(problem -> 'ago') = 'number' then least(greatest((problem ->> 'ago')::numeric, 0), 604800) else 0 end;
  happened := now() - secs * interval '1 second';
  -- numbers in a message (an ID, a time) do not make it another problem
  v_key := md5(cut.title || '|' || cut.page || '|' || regexp_replace(cut.message, '[0-9]+', '#', 'g'));

  perform app.forget_old_errors();
  select e.id into e_id from app.errors e where e.key = v_key;
  -- 200 different problems at most, and only half of them from people without an ID
  if e_id is null and (select count(*) from app.errors) >= (case when num is null then 100 else 200 end) then return; end if;
  insert into app.errors as e (key, title, page, saw, detail, times, first_at, last_at)
  values (v_key, cut.title, cut.page, cut.saw, cut.detail, 1, happened, happened)
  on conflict (key) do update set times = e.times + 1, saw = excluded.saw, detail = excluded.detail,
    first_at = least(e.first_at, excluded.first_at), last_at = greatest(e.last_at, excluded.last_at),
    -- it comes back as new, unless this happened before it was fixed
    fixed_at = case when excluded.last_at > e.fixed_at then null else e.fixed_at end
  returning e.id into e_id;
  insert into app.error_hits (error, at, profile, who, role, device) values (e_id, happened, num, kind, v_role, cut.device);
  delete from app.error_hits h where h.error = e_id and h.id not in
    (select x.id from app.error_hits x where x.error = e_id order by x.at desc, x.id desc limit 50);
exception when others then
  return;   -- reporting an error must never cause one
end $$;

-- All errors, or with a CEL ID only those that person hit (and only their own times).
create or replace function public.admin_errors(person text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare num int;
begin
  perform app.require_role('admin');
  if person is not null then num := app.find(person); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'page', e.page, 'saw', e.saw, 'detail', e.detail,
      'times', e.times, 'last_at', e.last_at, 'fixed', e.fixed_at is not null, 'hits', h.hits) order by e.last_at desc, e.id desc), '[]')
    from app.errors e cross join lateral (
      select jsonb_agg(jsonb_build_object('at', x.at, 'who', x.who, 'role', x.role, 'device', x.device, 'name', p.name,
        'id', case when p.number is not null then app.code(p.number) end) order by x.at desc, x.id desc) as hits
      from app.error_hits x left join app.profiles p on p.number = x.profile
      where x.error = e.id and (num is null or x.profile = num) and x.at > now() - interval '30 days') h
    where e.last_at > now() - interval '30 days' and (num is null or h.hits is not null));
end $$;

-- How many problems are new, for Home.
create or replace function public.admin_new_errors() returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return (select count(*)::int from app.errors e where e.fixed_at is null and e.last_at > now() - interval '30 days');
end $$;

create or replace function public.admin_fix_error(problem int, fixed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  perform app.forget_old_errors();
  update app.errors e set fixed_at = case when fixed then now() end where e.id = problem;
  if not found then perform app.fail('This error is no longer in the list.'); end if;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('admin_history', 'report_error', 'admin_errors', 'admin_new_errors', 'admin_fix_error')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- things also break for people who have not signed in
grant execute on function public.report_error(jsonb) to anon;
