-- Safer registration, team changes and a faster receiving list. Run once, in the Supabase SQL editor,
-- after 15-truss.sql. Safe to run again. No table changes and no data is touched.
--   * check_registration: everything is checked before the person sends money.
--   * After registration closes, only the admin can change a team.
--   * A team leader can withdraw an invite that has not been answered.
--   * Payment checkers get every payment (Supabase cuts lists off at 1,000 rows, but not a single JSON answer).
--   * kit_list gives the same answer as before, many times faster.
-- If you ever run 1, 5, 13 or 14 again, run this file again after them.

do $$ begin
  if to_regclass('app.trusses') is null then raise exception 'Run 15-truss.sql first.'; end if;
end $$;

create index if not exists members_profile on app.members (profile);

---------------------------------------------------------------- one set of checks, used before and after paying

-- Everything about a registration except the payment. register() locks the contest first, so the last seat is safe.
create or replace function app.check_entry(me int, contest text, team_name text, member_ids text[], info jsonb,
                                           out v_team text, out v_info jsonb, out others int[])
language plpgsql set search_path = '' as $$
declare c app.contests; s app.settings; code text; n int;
begin
  others := '{}';
  select * into s from app.settings;
  if now() < s.registration_opens then perform app.fail('Registration has not opened yet.'); end if;
  if now() > s.registration_closes then perform app.fail('Registration is closed.'); end if;
  select * into c from app.contests t where t.id = check_entry.contest;
  if c.id is null or not c.open then perform app.fail('This contest is not open for registration.'); end if;
  if app.joined(me, c.id) then perform app.fail('You are already registered for ' || c.name || '.'); end if;
  perform app.check_seats(c);

  if c.type = 'team' then
    v_team := app.check_team_name(check_entry.team_name, c.id, null);
    foreach code in array coalesce(member_ids, '{}') loop
      continue when app.plain(code) = '';
      n := app.find(code);
      if n = me then perform app.fail('You are already in the team. Add only your teammates.', 'members'); end if;
      if n = any(others) then perform app.fail('You entered the same ID twice.', 'members'); end if;
      if app.joined(n, c.id) then perform app.fail(app.code(n) || ' is already in a team for this contest.', 'members'); end if;
      others := others || n;
    end loop;
    if cardinality(others) + 1 > c.max_members
      then perform app.fail('A team can have at most ' || c.max_members || ' people.', 'members'); end if;
    if cardinality(others) + 1 < c.min_members
      then perform app.fail('A team needs at least ' || c.min_members || ' people.', 'members'); end if;
  end if;
  v_info := app.check_info(c, check_entry.info, false);
end $$;

-- The same rules as the trigger hold_token (9-clubs.sql), asked before paying. The trigger still has the last word.
create or replace function app.check_code(me int, typed text) returns void language plpgsql set search_path = '' as $$
declare v text := app.ref_code(typed); a app.ambassadors;
begin
  if v = '' then return; end if;
  select * into a from app.ambassadors x where x.code = v;
  if a.code is null then perform app.fail('This code does not exist. Check it, or clear the box.', 'refCode'); end if;
  if not a.active then perform app.fail('This code is switched off. Clear the box to register.', 'refCode'); end if;
  if a.profile = me then perform app.fail('You cannot use your own code.', 'refCode'); end if;
  if a.token_limit is not null and app.tokens_used(a.code, null) >= a.token_limit
     and not ((select s.token_per from app.settings s) = 'person' and exists (select 1 from app.entries e
           where e.ref_code = a.code and e.has_token and e.leader = me))
    then perform app.fail('All places on this code are taken. Clear the box to register without money back.', 'refCode'); end if;
end $$;

-- Saves nothing. Answers with an error if registering now would fail for any reason but the payment.
create or replace function public.check_registration(contest text, team_name text, member_ids text[], info jsonb, ref_code text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare me int := app.me();
begin
  perform app.check_entry(me, contest, team_name, member_ids, info);
  perform app.check_code(me, ref_code);
end $$;

create or replace function public.register(contest text, team_name text, member_ids text[], info jsonb,
                                           method text, sender text, trx_id text)
returns int language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); fee int; chk record; pay record; new_id int;
begin
  select t.fee into fee from app.contests t where t.id = register.contest for update;
  chk := app.check_entry(me, contest, team_name, member_ids, info);
  pay := app.check_payment(method, sender, trx_id, null);
  insert into app.entries (contest_id, leader, team_name, info, pay_method, pay_sender, pay_trx, pay_amount)
  values (contest, me, chk.v_team, chk.v_info, method, pay.v_sender, pay.v_trx, fee) returning id into new_id;
  insert into app.members values (new_id, contest, me, 'accepted');
  insert into app.members select new_id, contest, x, 'invited' from unnest(chk.others) x;
  return new_id;
end $$;

---------------------------------------------------------------- teams are fixed once registration closes

create or replace function app.check_team_open() returns void language plpgsql stable set search_path = '' as $$
begin
  if now() > (select s.registration_closes from app.settings s)
    then perform app.fail('Registration is closed, so teams cannot change now. Contact the organisers.'); end if;
end $$;

create or replace function public.invite(entry int, member_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry); c app.contests; n int;
begin
  perform app.check_team_open();
  n := app.find(member_id);
  select * into c from app.contests where id = e.contest_id;
  if c.type <> 'team' then perform app.fail('This is not a team contest.'); end if;
  if n = e.leader then perform app.fail('You are already in the team. Add only your teammates.'); end if;
  if app.joined(n, c.id) then perform app.fail(app.code(n) || ' is already in a team for this contest.'); end if;
  if exists (select 1 from app.members where entry_id = e.id and profile = n and status = 'invited')
    then perform app.fail(app.code(n) || ' is already invited.'); end if;
  if (select count(*) from app.members where entry_id = e.id and status <> 'declined') >= c.max_members
    then perform app.fail('The team is full.'); end if;
  insert into app.members values (e.id, c.id, n, 'invited')
  on conflict (entry_id, profile) do update set status = 'invited';
end $$;

-- Only an invite nobody has answered. Someone who has joined can leave, or the admin can remove them.
create or replace function public.withdraw_invite(entry int, member_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry);
begin
  perform app.check_team_open();
  delete from app.members where entry_id = e.id and profile = app.find(member_id) and status = 'invited';
  if not found then perform app.fail('This invite has already been answered.'); end if;
end $$;

-- Declining is always allowed: it adds nobody.
create or replace function public.respond_invite(entry int, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); e app.entries := app.entry(entry);
begin
  if not exists (select 1 from app.members where entry_id = e.id and profile = me and status = 'invited')
    then perform app.fail('This invitation is no longer open.'); end if;
  if accept then perform app.check_team_open(); end if;
  if accept and app.joined(me, e.contest_id) then perform app.fail('You are already in a team for this contest.'); end if;
  update app.members set status = case when accept then 'accepted' else 'declined' end
  where entry_id = e.id and profile = me;
end $$;

create or replace function public.leave_team(entry int) returns void
language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); e app.entries := app.entry(entry);
begin
  if e.leader = me then perform app.fail('The leader cannot leave the team.'); end if;
  if e.pay_status = 'verified' then perform app.fail('The team is confirmed. Contact the organisers to change it.'); end if;
  perform app.check_team_open();
  delete from app.members where entry_id = e.id and profile = me;
  if not found then perform app.fail('You are not in this team.'); end if;
end $$;

---------------------------------------------------------------- seats taken, for contests that have a limit

create or replace function public.public_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'only_row' from app.settings s),
    'universities', (select coalesce(jsonb_agg(name order by name), '[]') from app.universities where approved),
    'contests', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('seats_taken',
                   case when c.seat_limit is not null then (select count(*) from app.entries e
                     where e.contest_id = c.id and e.pay_status <> 'rejected') end) order by c.sort, c.name), '[]') from app.contests c),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'text', n.heading, 'heading', n.heading, 'body', n.body,
                  'important', n.important, 'made_at', n.made_at) order by n.id desc), '[]')
                from (select * from app.notices order by id desc limit 30) n))
$$;

---------------------------------------------------------------- payment checkers: one JSON answer, so no 1,000 row limit

-- Only what is needed to match a payment. No names, emails or student IDs.
drop function if exists public.payment_queue();
create function public.payment_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin', 'payments');
  return (select coalesce(jsonb_agg(jsonb_build_object('entry', e.id, 'contest', c.name, 'amount', e.pay_amount,
            'method', e.pay_method, 'sender', e.pay_sender, 'trx_id', e.pay_trx, 'status', e.pay_status,
            'submitted_at', e.created_at) order by e.created_at, e.id), '[]')
          from app.entries e join app.contests c on c.id = e.contest_id);
end $$;

---------------------------------------------------------------- receiving: everyone in one pass

-- The same as app.kit_person (14-receiving.sql) for every person. Change both together.
create or replace function public.kit_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r text := app.require_permission('receive'); me text := app.email(); prefix text;
begin
  select s.id_prefix into prefix from app.settings s;
  return jsonb_build_object('role', r, 'settings', app.receiving(), 'people', (
    with paid as (
      select m.profile, case when bool_or(e.pay_status = 'verified') then 'yes' else 'pending' end as v
      from app.members m join app.entries e on e.id = m.entry_id where m.status = 'accepted' group by m.profile
    ), plan as materialized (
      select x ->> 'university' as university, coalesce((x ->> 'from')::int, 0) as starts, (x ->> 'station')::int as station
      from app.settings s, jsonb_array_elements(s.station_plan) x
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', prefix || lpad(p.number::text, greatest(4, length(p.number::text)), '0'),
      'name', p.name, 'university', p.university, 'tshirt', p.tshirt, 'paid', coalesce(paid.v, 'no'),
      'assigned', (select plan.station from plan where plan.university = p.university and plan.starts <= p.number
                   order by plan.starts desc limit 1),
      'station', k.station, 'at', k.given_at, 'mine', coalesce(k.given_by = me, false)) order by p.name), '[]')
    from app.profiles p left join paid on paid.profile = p.number left join app.kits k on k.profile = p.number));
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('check_registration', 'register', 'invite', 'withdraw_invite', 'respond_invite', 'leave_team',
      'payment_queue', 'kit_list')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
