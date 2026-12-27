-- A deadline for each contest, and one hard deadline for the whole event. Run in the Supabase SQL editor after
-- 23-files.sql, before pushing the code that goes with it. It can be run again without harm.
-- If 1, 16, 18, 19, 20, 22 or 23 is ever run again, run this one after them.
--   * Up to the end of a contest's last day (Dhaka) people sign up, invite, join, leave and change their answers themselves.
--   * After it only the admin can. A payment that was rejected can still be sent again until the hard deadline.
--   * The hard deadline is the organisers' own. The website never sends it to a participant, except to someone who has to
--     pay again by then. The admin can always change an entry.
--   * These replace settings.registration_closes and settings.answers_editable_until, which are not used any more.

do $$ begin
  if to_regclass('app.files') is null then raise exception 'Run 23-files.sql first.'; end if;
end $$;

---------------------------------------------------------------- the dates

alter table app.contests add column if not exists closes date;      -- the last day, to its end. Empty only while the contest is TBA
alter table app.settings add column if not exists final_day date;   -- the hard deadline

-- The first time: the old last day for answers becomes the hard deadline, and a contest that is no longer TBA gets the same day.
update app.settings set final_day = coalesce((answers_editable_until at time zone 'Asia/Dhaka')::date, date '2027-01-25') where final_day is null;
update app.contests t set closes = (select s.final_day from app.settings s) where t.closes is null and not t.tba;
update app.settings set registration_closes = null where registration_closes is not null;

create or replace function app.end_of(day date) returns timestamptz language sql immutable set search_path = '' as $$
  select (day + 1)::timestamp at time zone 'Asia/Dhaka' $$;
create or replace function app.final_over() returns boolean language sql stable set search_path = '' as $$
  select coalesce(now() >= app.end_of(s.final_day), false) from app.settings s $$;
create or replace function app.closes_at(contest text) returns timestamptz language sql stable set search_path = '' as $$
  select app.end_of(coalesce(t.closes, s.final_day)) from app.contests t, app.settings s where t.id = closes_at.contest $$;

-- Refuses when people cannot change this contest's entries themselves any more.
create or replace function app.check_deadline(contest text) returns void language plpgsql stable set search_path = '' as $$
begin
  if app.final_over() then perform app.fail('Changes are closed.'); end if;
  if now() >= app.closes_at(contest) then perform app.fail('The deadline for this contest is over. To change something, contact the organisers.'); end if;
end $$;
create or replace function app.check_final() returns void language plpgsql stable set search_path = '' as $$
begin
  if app.final_over() then perform app.fail('Changes are closed.'); end if;
end $$;

-- Signing up. Whoever was already paying when the deadline passed has one more hour to send the details.
create or replace function app.check_signup_open(contest text, me int) returns void language plpgsql stable set search_path = '' as $$
declare v timestamptz := app.closes_at(contest);
begin
  if v is null or now() < v then return; end if;
  if not exists (select 1 from app.holds h where h.profile = me and h.contest_id = check_signup_open.contest and h.until > now() - interval '1 day')
    then perform app.fail('Registration for this contest is closed.'); end if;
  if now() >= v + interval '1 hour'
    then perform app.fail('Registration for this contest is closed. If you have already sent the money, contact the organisers with your transaction ID.'); end if;
end $$;

---------------------------------------------------------------- teams (the ones in 16)

create or replace function public.invite(entry int, member_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry); c app.contests; n int;
begin
  perform app.check_deadline(e.contest_id);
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
  perform app.check_deadline(e.contest_id);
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
  if accept then perform app.check_deadline(e.contest_id); end if;
  if accept and app.joined(me, e.contest_id) then perform app.fail('You are already in a team for this contest.'); end if;
  update app.members set status = case when accept then 'accepted' else 'declined' end
  where entry_id = e.id and profile = me;
end $$;

-- Also after the payment is confirmed, so the leader can invite someone else in time.
create or replace function public.leave_team(entry int) returns void
language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); e app.entries := app.entry(entry);
begin
  if e.leader = me then perform app.fail('The leader cannot leave the team.'); end if;
  perform app.check_deadline(e.contest_id);
  delete from app.members where entry_id = e.id and profile = me and status = 'accepted';
  if not found then perform app.fail('You are not in this team.'); end if;
end $$;

---------------------------------------------------------------- answers (the one in 23)

create or replace function public.update_answers(entry int, info jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry); c app.contests;
begin
  perform app.check_deadline(e.contest_id);
  select * into c from app.contests where id = e.contest_id;
  update app.entries x set info = app.kept_info(c, e.info) || app.check_info(c, app.no_files(c, coalesce(update_answers.info, '{}')) || app.old_files(c, e.info), false) where x.id = e.id;
end $$;

---------------------------------------------------------------- admin

create or replace function public.admin_final_day() returns date language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return (select s.final_day from app.settings s);
end $$;

create or replace function public.admin_set_final_day(day date) returns void language plpgsql security definer set search_path = '' as $$
declare late text; n int;
begin
  perform app.require_role('admin');
  if day is null then perform app.fail('Choose a date.', 'day'); end if;
  select string_agg(t.name, ', ' order by t.sort, t.name), count(*) into late, n from app.contests t where t.closes > day;
  if n > 0 then perform app.fail(late || case when n = 1 then ' has' else ' have' end || ' a later deadline. Change that first.', 'day'); end if;
  update app.settings set final_day = day where only_row;
end $$;

-- For admin_save_contest: the typed deadline, or the one that is there when the page is too old to know about it.
create or replace function app.typed_deadline(details jsonb, live boolean, was date) returns date language plpgsql stable set search_path = '' as $$
declare v date; f date := (select s.final_day from app.settings s);
begin
  if not details ? 'closes' then return was; end if;
  begin v := nullif(details ->> 'closes', '')::date;
  exception when others then perform app.fail('Choose a date.', 'closes'); end;
  if v is null and live then perform app.fail('Choose the last day for this contest.', 'closes'); end if;
  if v > f then perform app.fail('This is after the hard deadline, ' || to_char(f, 'FMDD FMMonth YYYY') || '. Choose an earlier day, or move the hard deadline first.', 'closes'); end if;
  return v;
end $$;

-- The one in 23. A contest whose deadline is over needs a later one first.
create or replace function public.admin_set_contest_open(contest text, is_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c app.contests;
begin
  perform app.require_role('admin');
  if is_open is null then perform app.fail('Choose open or closed.'); end if;
  select t.* into c from app.contests t where t.id = admin_set_contest_open.contest for update;
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  if is_open and c.tba then perform app.fail('Add this contest''s details first. It is still TBA.'); end if;
  if is_open and c.closes is null then perform app.fail('Choose this contest''s deadline under Details and form first.'); end if;
  if is_open and now() >= app.end_of(c.closes) then perform app.fail('Its deadline, ' || to_char(c.closes, 'FMDD FMMonth YYYY') || ', is over. Choose a later one under Details and form first.'); end if;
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
    ('app.check_entry(int, text, text, text[], jsonb, boolean)', 'check_signup_open',
      'if app.joined(me, c.id) then', 'perform app.check_signup_open(c.id, me);
  if app.joined(me, c.id) then', 20),
    ('app.may_send(int, text, text)', 'check_deadline',
      'if not coalesce(now() <= s.answers_editable_until, false) then perform app.fail(''The time to change this is over. Contact the organisers.''); end if;',
      'perform app.check_deadline(c.id);', 23),
    ('app.may_send(int, text, text)', 'check_signup_open',
      'if exists (select 1 from app.holds h', 'perform app.check_signup_open(c.id, me);
  if exists (select 1 from app.holds h', 23),
    ('public.pay_rest(int, text, text, text, text)', 'check_final',
      'if e.pay2 is not null then', 'perform app.check_final();
  if e.pay2 is not null then', 20),
    ('public.resubmit_payment(int, text, text, text, text)', 'check_final',
      'perform app.check_seats(c, e.leader);', 'perform app.check_final();
  perform app.check_seats(c, e.leader);', 20),
    ('public.admin_save_contest(text, jsonb, boolean)', 'typed_deadline',
      'tba = not v_live where', 'tba = not v_live, closes = app.typed_deadline(details, v_live, c.closes) where', 22),
    ('public.public_info()', 'final_over',
      '''{only_row,discount}''::text[]', '''{only_row,discount,final_day,answers_editable_until,registration_closes}''::text[] || jsonb_build_object(''final_over'', app.final_over())', 20),
    -- Only whoever has to send money details again is told the hard deadline.
    ('public.my_page()', 'final_day',
      '''owed'', e.owed, ''second'', e.pay2,', '''owed'', e.owed, ''second'', e.pay2,
                                  ''final_day'', case when e.owed > 0 or e.pay_status = ''rejected'' then (select s.final_day from app.settings s) end,', 20),
    ('public.admin_backup()', '''schema'', 24', '''schema'', 23', '''schema'', 24', 23)
  ) v(fn, has, old, new, made_in) loop
    d := pg_get_functiondef(x.fn::regprocedure);
    continue when position(x.has in d) > 0;
    if position(x.old in d) = 0 then raise exception '% was not as expected. Run files 20, 21, 22 and 23 again, then this one.', x.fn; end if;
    execute replace(d, x.old, x.new);
  end loop;
end $$;

drop function if exists app.check_team_open();

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('invite', 'withdraw_invite', 'respond_invite', 'leave_team', 'update_answers', 'admin_final_day', 'admin_set_final_day', 'admin_set_contest_open')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select 'Done. The hard deadline is ' || to_char(final_day, 'FMDD FMMonth YYYY') || '. Change it under Admin, Settings, Deadlines.' as result from app.settings;
