-- The contest editor and the switch for codes. Run in the Supabase SQL editor after 21-cancel-payment.sql, before pushing the
-- code that goes with it. It can be run again without harm. If 1, 18 or 20 is ever run again, run this one after it.
--   * The admin changes a contest's text, team size, fee and questions on the site (admin_save_contest).
--   * A question can be "off": it is not asked any more, and answers already given are kept.
--   * settings.code_mode. 'now': a code takes money off at once, as before. 'later': the full fee is paid, the code is only
--     written down (entries.later), and there is no 10 minute limit unless the contest has a seat limit.

do $$ begin
  if to_regprocedure('public.cancel_hold(text)') is null then raise exception 'Run 21-cancel-payment.sql first.'; end if;
end $$;

---------------------------------------------------------------- columns

alter table app.settings add column if not exists code_mode text not null default 'now' check (code_mode in ('now', 'later'));
alter table app.settings add column if not exists later_text text not null default 'Pay the full fee now. People who used a code get part of it back after the event.';
alter table app.entries add column if not exists later boolean not null default false;   -- used a code and paid in full: money back is to be decided
alter table app.holds add column if not exists later boolean not null default false;     -- told "money back later"
alter table app.holds add column if not exists free boolean not null default false;      -- no time limit: it keeps no seat and no place

---------------------------------------------------------------- answers

-- The one in 1. Questions that are off are not asked.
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
      then perform app.fail('This is needed for this contest.', 'info_' || (f ->> 'id')); end if;
    result := result || jsonb_build_object(f ->> 'id', v);
  end loop;
  return result;
end $$;

-- Answers to questions that are off, to keep when the others are changed.
create or replace function app.kept_info(c app.contests, info jsonb) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(f ->> 'id', info -> (f ->> 'id')), '{}') from jsonb_array_elements(c.fields) f
  where coalesce((f ->> 'off')::boolean, false) and info ? (f ->> 'id') $$;

create or replace function public.update_answers(entry int, info jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry); c app.contests;
begin
  if not coalesce(now() <= (select answers_editable_until from app.settings), false)
    then perform app.fail('The time to change this is over. Contact the organisers.'); end if;
  select * into c from app.contests where id = e.contest_id;
  update app.entries x set info = app.kept_info(c, e.info) || app.check_info(c, update_answers.info, false) where x.id = e.id;
end $$;

-- Small changes inside functions made by 20-payments.sql.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.admin_fix_entry(int, text, jsonb, text, text, text, text, int, int)'::regprocedure);
  if position('app.kept_info' in d) = 0 then
    if position('info = app.check_info(c, admin_fix_entry.info, true)' in d) = 0 then raise exception 'admin_fix_entry was not as expected. Run 20-payments.sql again, then this file.'; end if;
    execute replace(d, 'info = app.check_info(c, admin_fix_entry.info, true)', 'info = app.kept_info(c, e.info) || app.check_info(c, admin_fix_entry.info, true)');
  end if;
  d := pg_get_functiondef('public.my_page()'::regprocedure);
  if position('''later'', e.later' in d) = 0 then
    if position('''discount'', e.discount,' in d) = 0 then raise exception 'my_page was not as expected. Run 20-payments.sql again, then this file.'; end if;
    execute replace(d, '''discount'', e.discount,', '''discount'', e.discount, ''later'', e.later,');
  end if;
  d := pg_get_functiondef('public.public_info()'::regprocedure);
  if position('not h.free' in d) = 0 then
    if position('h.until > now())' in d) = 0 then raise exception 'public_info was not as expected. Run 20-payments.sql again, then this file.'; end if;
    execute replace(d, 'h.until > now())', 'h.until > now() and not h.free)');
  end if;
  d := pg_get_functiondef('public.admin_backup()'::regprocedure);
  if position('''schema'', 22' in d) = 0 then
    if position('''schema'', 20' in d) = 0 then raise exception 'admin_backup was not as expected. Run 20-payments.sql again, then this file.'; end if;
    execute replace(d, '''schema'', 20', '''schema'', 22');
  end if;
end $$;

---------------------------------------------------------------- codes: money off now, or money back later

create or replace function app.code_later() returns boolean language sql stable set search_path = '' as $$
  select s.code_mode = 'later' from app.settings s $$;

-- The one in 20. A hold without a time limit keeps no seat.
create or replace function app.check_seats(c app.contests, me int) returns void language plpgsql set search_path = '' as $$
begin
  if c.seat_limit is not null and c.seat_limit <=
     (select count(*) from app.entries e where e.contest_id = c.id and e.pay_status <> 'rejected')
     + (select count(*) from app.holds h where h.contest_id = c.id and h.until > now() and not h.free and h.profile is distinct from me)
  then perform app.fail('All seats for this contest are taken.'); end if;
end $$;

-- The one in 20. "Money back later" holds keep no place on a code.
create or replace function app.places_left(p_code text, me int) returns int language sql stable set search_path = '' as $$
  select case when a.token_limit is not null then greatest(0, a.token_limit - app.tokens_used(a.code, null)
    - (select count(*)::int from app.holds h where h.code = a.code and h.until > now() and not h.later and h.profile is distinct from me)) end
  from app.ambassadors a where a.code = p_code $$;

-- The one in 20. With money back later nobody is refused for places: every use is written down and the list is cut afterwards.
create or replace function app.code_problem(me int, contest text, v text, skip int) returns text language plpgsql stable set search_path = '' as $$
declare a app.ambassadors; other text;
begin
  select * into a from app.ambassadors x where x.code = v;
  if a.code is null then return 'This code does not exist. Check it, or clear the box.'; end if;
  if not a.active then return 'This code is switched off. Clear the box to register.'; end if;
  if a.profile = me then return 'You cannot use your own code.'; end if;
  select c.name into other from app.entries e join app.contests c on c.id = e.contest_id
    where e.leader = me and e.has_token and e.id is distinct from skip limit 1;
  if other is not null then return 'You have already used a code for ' || other || '. Each person can use one code. Clear the box to register.'; end if;
  if app.code_later() then return null; end if;
  select c.name into other from app.holds h join app.contests c on c.id = h.contest_id
    where h.profile = me and h.contest_id <> code_problem.contest and h.code <> '' and not h.later and h.until > now() limit 1;
  if other is not null then return 'You are using a code for ' || other || ' right now. Each person can use one code.'; end if;
  if app.places_left(v, me) = 0 then return 'All places on this code are taken. Try another code, or clear the box to pay the full fee.'; end if;
  return null;
end $$;

create or replace function app.discount_for(v text, fee int) returns int language sql stable set search_path = '' as $$
  select coalesce((select case when s.code_mode = 'later' then 0 else greatest(0, least(coalesce(a.discount, s.discount), discount_for.fee - 10)) end
    from app.ambassadors a, app.settings s where a.code = v), 0) $$;

-- The one in 20. later: the words to show when nothing comes off now. Someone in the middle of paying is told what they were told before.
create or replace function public.check_code(contest text, ref_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me int := app.me(); v text := app.ref_code(ref_code); c app.contests; h app.holds; p text; t text := (select s.later_text from app.settings s);
begin
  select * into c from app.contests t where t.id = check_code.contest;
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  if v = '' then perform app.fail('Type a code first.', 'refCode'); end if;
  p := app.code_problem(me, c.id, v, null);
  if p is not null then perform app.fail(p, 'refCode'); end if;
  select * into h from app.holds x where x.profile = me and x.contest_id = c.id and x.code = v and x.until > now() and (not x.free or c.seat_limit is null);
  if h.profile is not null then
    return jsonb_build_object('fee', h.fee, 'discount', h.discount, 'left', null, 'later', case when h.later then t else '' end);
  end if;
  return jsonb_build_object('fee', c.fee, 'discount', app.discount_for(v, c.fee), 'left', case when not app.code_later() then app.places_left(v, me) end,
    'later', case when app.code_later() then t else '' end);
end $$;

-- The one in 20. Without a seat limit, and with money back later, nothing can run out, so there is no time limit.
create or replace function public.hold_registration(contest text, team_name text, member_ids text[], info jsonb, ref_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); v text := app.ref_code(ref_code); c app.contests; h app.holds; p text; v_later boolean := app.code_later(); v_free boolean;
begin
  select t.* into c from app.contests t where t.id = hold_registration.contest for update;   -- the last seat goes to one person
  perform app.check_entry(me, contest, team_name, member_ids, info, false);
  if app.numbers(c.id) = '[]' then perform app.fail('Payment for this contest is not ready yet. Please try again later.'); end if;
  if v <> '' then
    perform 1 from app.ambassadors a where a.code = v for update;                            -- and so does the last place
    p := app.code_problem(me, c.id, v, null);
    if p is not null then perform app.fail(p, 'refCode'); end if;
  end if;
  v_free := v_later and c.seat_limit is null;
  delete from app.holds x where x.until < now() - interval '1 day';
  select * into h from app.holds x where x.profile = me and x.contest_id = c.id;
  if h.profile is null or h.code <> v or h.until <= now() or (h.free and not v_free) then
    insert into app.holds as x (profile, contest_id, code, fee, discount, until, later, free)
      values (me, c.id, v, c.fee, app.discount_for(v, c.fee), now() + case when v_free then interval '1 day' else interval '10 minutes' end, v_later, v_free)
    on conflict (profile, contest_id) do update
      set code = excluded.code, fee = excluded.fee, discount = excluded.discount, until = excluded.until, later = excluded.later, free = excluded.free
    returning * into h;
  end if;
  return jsonb_build_object('seconds', floor(extract(epoch from h.until - now()))::int, 'fee', h.fee, 'discount', h.discount,
    'code', h.code, 'numbers', app.numbers(c.id), 'free', h.free,
    'later', case when h.later and h.code <> '' then (select s.later_text from app.settings s) else '' end);
end $$;

-- The one in 20. A person who was told "money back later" keeps that, whatever the switch says when they finish.
create or replace function public.register_held(contest text, team_name text, member_ids text[], info jsonb,
                                                method text, sender text, trx_id text, paid_to text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me int := app.me(); c app.contests; h app.holds; chk record; pay record; v_to text; late boolean;
  v_code text; v_off int; v_owed int := 0; new_id int;
begin
  select t.* into c from app.contests t where t.id = register_held.contest for update;
  select * into h from app.holds x where x.profile = me and x.contest_id = c.id and x.until > now() - interval '1 day' for update;
  if h.profile is null then perform app.fail('Go back to the details and press Continue to payment again.'); end if;
  chk := app.check_entry(me, contest, team_name, member_ids, info, true);
  pay := app.check_payment(method, sender, trx_id, null);
  v_to := app.check_pay_to(c.id, method, paid_to);
  late := h.until <= now();
  v_code := h.code; v_off := h.discount;
  -- a hold without a time limit kept no seat, so a limit added since is checked now
  if (late or h.free) and c.seat_limit is not null and c.seat_limit <= (select count(*) from app.entries e where e.contest_id = c.id and e.pay_status <> 'rejected')
       + (select count(*) from app.holds x where x.contest_id = c.id and x.until > now() and not x.free and x.profile <> me)
    then perform app.fail(case when late then 'The last seat was taken after your time ended.' else 'The last seat was taken before you sent this.' end
      || ' If you have sent the money, contact the organisers with your transaction ID to get it back.'); end if;
  if v_code <> '' and h.later then
    -- two unfinished registrations with a code at once: the first one sent keeps it. Both paid the full fee, so nothing is owed.
    if exists (select 1 from app.entries e where e.leader = me and e.has_token) or not exists (select 1 from app.ambassadors a where a.code = v_code) then v_code := ''; end if;
  elsif late and v_code <> '' then
    perform 1 from app.ambassadors a where a.code = v_code for update;
    if app.code_problem(me, c.id, v_code, null) is not null then v_owed := v_off; v_off := 0; v_code := ''; end if;
  end if;
  insert into app.entries (contest_id, leader, team_name, info, pay_method, pay_sender, pay_trx, pay_amount, pay_to, discount, owed, ref_code, has_token, later)
  values (c.id, me, chk.v_team, chk.v_info, method, pay.v_sender, pay.v_trx, h.fee - h.discount, v_to, v_off, v_owed, v_code, v_code <> '', h.later and v_code <> '')
  returning id into new_id;
  insert into app.members values (new_id, c.id, me, 'accepted');
  insert into app.members select new_id, c.id, x, 'invited' from unnest(chk.others) x;
  delete from app.holds x where x.profile = me and x.contest_id = c.id;
  return jsonb_build_object('entry', new_id, 'owed', v_owed);
end $$;

-- mode 'now' needs an amount, 'later' needs the words people read. The other one keeps what it had.
create or replace function public.admin_set_code_mode(mode text, amount int, words text) returns void
language plpgsql security definer set search_path = '' as $$
declare w text := btrim(regexp_replace(coalesce(words, ''), '\s+', ' ', 'g'));
begin
  perform app.require_role('admin');
  if mode = 'now' then
    if amount is null or amount < 1 or amount > 100000 then perform app.fail('Enter how much comes off. If you have not decided, choose Money back later.', 'amount'); end if;
    update app.settings set code_mode = 'now', discount = amount where only_row;
  elsif mode = 'later' then
    if length(w) not between 10 and 200 then perform app.fail('Write 10 to 200 characters.', 'text'); end if;
    update app.settings set code_mode = 'later', later_text = w where only_row;
  else perform app.fail('Choose what a code does.'); end if;
end $$;

---------------------------------------------------------------- the contest editor

-- details: name, date, venue, about, rules [text], type, max_members, fee, seats, fields [{id, label, required, options, off, placeholder}].
-- ready: take off TBA. Opening is a separate step (admin_set_contest_open). Errors about question 1 are for the field "q0".
create or replace function public.admin_save_contest(contest text, details jsonb, ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c app.contests; f jsonb; i int := 0; v_id text; v_label text; opts jsonb; list jsonb := '[]'; ids text[] := '{}'; v_live boolean; taken int; biggest int; gone text;
  v_name text := app.plain(details ->> 'name'); v_type text := details ->> 'type';
  v_date text := btrim(coalesce(details ->> 'date', '')); v_venue text := btrim(coalesce(details ->> 'venue', '')); v_about text := btrim(coalesce(details ->> 'about', ''));
  v_fee int; v_seats int; v_most int; v_rules jsonb;
begin
  perform app.require_role('admin');
  select t.* into c from app.contests t where t.id = admin_save_contest.contest for update;   -- nobody registers in the middle of this
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  v_live := coalesce(ready, false) or not c.tba;
  begin
    v_fee := (details ->> 'fee')::int; v_seats := (details ->> 'seats')::int; v_most := (details ->> 'max_members')::int;
  exception when others then perform app.fail('Use whole numbers.'); end;

  if length(v_name) not between 2 and 80 then perform app.fail('Enter the contest''s name.', 'name'); end if;
  if exists (select 1 from app.contests t where t.id <> c.id and lower(t.name) = lower(v_name)) then perform app.fail('Another contest has this name.', 'name'); end if;
  if length(v_date) > 120 then perform app.fail('Keep it under 120 characters.', 'date'); end if;
  if length(v_venue) > 120 then perform app.fail('Keep it under 120 characters.', 'venue'); end if;
  if length(v_about) > 600 then perform app.fail('Keep it under 600 characters.', 'about'); end if;
  if jsonb_typeof(coalesce(details -> 'rules', '[]')) <> 'array' or jsonb_typeof(coalesce(details -> 'fields', '[]')) <> 'array' then perform app.fail('The details were not understood.'); end if;
  select coalesce(jsonb_agg(btrim(r) order by n), '[]') into v_rules from jsonb_array_elements_text(coalesce(details -> 'rules', '[]')) with ordinality x(r, n) where btrim(r) <> '';
  if jsonb_array_length(v_rules) > 30 or exists (select 1 from jsonb_array_elements_text(v_rules) r where length(r) > 300)
    then perform app.fail('Use at most 30 rules, each under 300 characters.', 'rules'); end if;

  if v_type is null or v_type not in ('solo', 'team') then perform app.fail('Choose solo or team.', 'type'); end if;
  if v_type <> c.type and exists (select 1 from app.entries e where e.contest_id = c.id) then perform app.fail('People have registered, so solo or team cannot change.', 'type'); end if;
  if v_type <> 'team' and exists (select 1 from app.truss_setup t where t.contest = c.id) then perform app.fail('The contest with the test queue is for teams.', 'type'); end if;
  if v_type = 'solo' then v_most := 1;
  else
    if v_most is null or v_most not between 2 and 20 then perform app.fail('Enter 2 to 20 people.', 'maxMembers'); end if;
    select coalesce(max(n), 0) into biggest from (select count(*) n from app.members m where m.contest_id = c.id and m.status <> 'declined' group by m.entry_id) x;
    if v_most < biggest then perform app.fail('A team already has ' || biggest || ' people. Use ' || biggest || ' or more.', 'maxMembers'); end if;
  end if;
  if (v_live or v_fee is not null) and (v_fee is null or v_fee not between 10 and 100000) then perform app.fail('Enter the fee in taka, 10 or more.', 'fee'); end if;
  if v_seats is not null then
    if v_seats not between 1 and 100000 then perform app.fail('Enter a number, or leave it empty for no limit.', 'seats'); end if;
    select count(*) into taken from app.entries e where e.contest_id = c.id and e.pay_status <> 'rejected';
    if v_seats < taken then perform app.fail(taken || ' are already taken. Use ' || taken || ' or more.', 'seats'); end if;
  end if;

  if jsonb_array_length(coalesce(details -> 'fields', '[]')) > 20 then perform app.fail('Ask at most 20 questions.'); end if;
  for f in select x from jsonb_array_elements(coalesce(details -> 'fields', '[]')) with ordinality y(x, n) order by n loop
    v_id := f ->> 'id'; v_label := app.plain(f ->> 'label'); opts := null;
    if v_id is null or v_id !~ '^[a-z][a-z0-9_]{0,29}$' or v_id = any(ids) then perform app.fail('The questions were not understood. Reload the page and try again.', 'q' || i); end if;
    if length(v_label) not between 1 and 150 then perform app.fail('Write the question, in under 150 characters, or remove it.', 'q' || i); end if;
    if jsonb_typeof(f -> 'options') = 'array' then
      -- answers are compared after app.plain, so the choices are cleaned the same way
      select coalesce(jsonb_agg(o order by n), '[]') into opts from (select app.plain(r) o, min(n) n from jsonb_array_elements_text(f -> 'options') with ordinality x(r, n)
        where app.plain(r) <> '' group by app.plain(r)) z;
      if jsonb_array_length(opts) not between 2 and 40 or exists (select 1 from jsonb_array_elements_text(opts) o where length(o) > 100)
        then perform app.fail('Give 2 to 40 choices, one on each line, each under 100 characters.', 'q' || i); end if;
    end if;
    list := list || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', v_id, 'label', v_label, 'required', coalesce((f ->> 'required')::boolean, false),
      'options', opts, 'off', case when (f ->> 'off')::boolean then true end, 'placeholder', nullif(left(app.plain(f ->> 'placeholder'), 100), ''))));
    ids := ids || v_id; i := i + 1;
  end loop;
  -- someone may have answered since the page was opened
  select x ->> 'label' into gone from jsonb_array_elements(c.fields) x where x ->> 'id' <> all(ids)
    and exists (select 1 from app.entries e where e.contest_id = c.id and coalesce(e.info ->> (x ->> 'id'), '') <> '') limit 1;
  if gone is not null then perform app.fail('People have answered "' || gone || '", so it cannot be removed. Reload the page and use Stop asking.'); end if;

  update app.contests t set name = v_name, date_text = v_date, venue = v_venue, about = v_about, rules = v_rules, type = v_type,
    min_members = least(case when v_type = 'team' then t.min_members else 1 end, v_most), max_members = v_most, fee = coalesce(v_fee, 0), seat_limit = v_seats, fields = list,
    tba = not v_live where t.id = c.id;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('admin_save_contest', 'admin_set_code_mode', 'update_answers', 'check_code', 'hold_registration', 'register_held')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select 'Done. Contests can be edited on the site, and codes have a switch.' as result;
