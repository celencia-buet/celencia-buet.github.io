-- Payments, second version. Run in the Supabase SQL editor after 19-ambassador-questions.sql, before pushing the code
-- that goes with it. It can be run again without harm. If 5, 8, 9, 14, 15, 16, 18 or 19 is ever run again, run this one after it.
--   * Each contest has its own bKash and Nagad numbers (pay_numbers). A contest without a number cannot open.
--   * A payment checker sees and checks only the contests ticked for them (staff.contests).
--   * A code takes a fixed amount off at once. One code for each person. The amount is settings.discount for every code,
--     unless a code has its own (ambassadors.discount).
--   * While someone pays, their seat and their place on the code are held for 10 minutes (holds).
--   * Paid after the time ended: the discount stays if a place is still free, otherwise the difference is asked for (entries.owed).

do $$ begin
  if to_regprocedure('app.check_page(jsonb)') is null then raise exception 'Run 19-ambassador-questions.sql first.'; end if;
end $$;

---------------------------------------------------------------- tables

create table if not exists app.pay_numbers (
  contest_id text not null references app.contests(id) on update cascade on delete cascade,
  method text not null check (method in ('bKash', 'Nagad')),
  number text not null,                    -- +8801XXXXXXXXX
  shown boolean not null default true,     -- hidden ones are not offered, but still accepted from someone who already paid
  added_at timestamptz not null default now(),
  primary key (contest_id, method, number)
);

-- A seat, and a place on a code, kept while someone pays. A row is only a promise until `until`, but it stays for a day:
-- it remembers what a person who pays late was asked to send. Not logged and not in the backup.
create table if not exists app.holds (
  profile int not null references app.profiles(number) on delete cascade,
  contest_id text not null references app.contests(id) on update cascade on delete cascade,
  code text not null default '',
  fee int not null,
  discount int not null,
  until timestamptz not null,
  primary key (profile, contest_id)
);
create index if not exists holds_code on app.holds (code, until);

alter table app.settings add column if not exists discount int not null default 0 check (discount between 0 and 100000);
alter table app.ambassadors add column if not exists discount int check (discount between 0 and 100000);   -- empty: settings.discount
alter table app.staff add column if not exists contests text[];                                            -- payment checkers; empty: all
alter table app.entries add column if not exists pay_to text not null default '';                          -- the number they sent it to
alter table app.entries add column if not exists discount int not null default 0;                          -- taken off the fee
alter table app.entries add column if not exists owed int not null default 0 check (owed >= 0);            -- still to be sent
alter table app.entries add column if not exists pay2 jsonb;                                               -- a second payment: method, sender, trx, to, amount
create unique index if not exists entries_pay2_trx on app.entries ((pay2 ->> 'trx'));

alter table app.pay_numbers enable row level security;
alter table app.holds enable row level security;
revoke all on app.pay_numbers, app.holds from public, anon, authenticated;
drop trigger if exists log on app.pay_numbers;
create trigger log after insert or update or delete on app.pay_numbers for each row execute function app.log_change();

---------------------------------------------------------------- seats and places, counting the held ones

-- Call with the contest row locked. me: whose own hold does not count against them.
create or replace function app.check_seats(c app.contests, me int) returns void language plpgsql set search_path = '' as $$
begin
  if c.seat_limit is not null and c.seat_limit <=
     (select count(*) from app.entries e where e.contest_id = c.id and e.pay_status <> 'rejected')
     + (select count(*) from app.holds h where h.contest_id = c.id and h.until > now() and h.profile is distinct from me)
  then perform app.fail('All seats for this contest are taken.'); end if;
end $$;

-- Places free on a code. Null: no limit.
create or replace function app.places_left(p_code text, me int) returns int language sql stable set search_path = '' as $$
  select case when a.token_limit is not null then greatest(0, a.token_limit - app.tokens_used(a.code, null)
    - (select count(*)::int from app.holds h where h.code = a.code and h.until > now() and h.profile is distinct from me)) end
  from app.ambassadors a where a.code = p_code $$;

-- Why this person cannot use this code for this contest, or null. skip: their own entry, when one comes back from rejected.
create or replace function app.code_problem(me int, contest text, v text, skip int) returns text language plpgsql stable set search_path = '' as $$
declare a app.ambassadors; other text;
begin
  select * into a from app.ambassadors x where x.code = v;
  if a.code is null then return 'This code does not exist. Check it, or clear the box.'; end if;
  if not a.active then return 'This code is switched off. Clear the box to register.'; end if;
  if a.profile = me then return 'You cannot use your own code.'; end if;
  select c.name into other from app.entries e join app.contests c on c.id = e.contest_id
    where e.leader = me and e.has_token and e.id is distinct from skip limit 1;
  if other is not null then return 'You have already used a code for ' || other || '. Each person gets one discount. Clear the box to register.'; end if;
  select c.name into other from app.holds h join app.contests c on c.id = h.contest_id
    where h.profile = me and h.contest_id <> code_problem.contest and h.code <> '' and h.until > now() limit 1;
  if other is not null then return 'You are using a code for ' || other || ' right now. Each person gets one discount.'; end if;
  if app.places_left(v, me) = 0 then return 'All places on this code are taken. Try another code, or clear the box to pay the full fee.'; end if;
  return null;
end $$;

-- What a code takes off this fee. At least ৳10 is always left to pay, because every registration needs a transaction ID.
create or replace function app.discount_for(v text, fee int) returns int language sql stable set search_path = '' as $$
  select coalesce((select greatest(0, least(coalesce(a.discount, s.discount), discount_for.fee - 10))
    from app.ambassadors a, app.settings s where a.code = v), 0) $$;

---------------------------------------------------------------- checks

-- The one in 16. held: the person has or had a hold, so the dates, the open switch and the seats were checked when it was made.
drop function if exists app.check_entry(int, text, text, text[], jsonb);
create or replace function app.check_entry(me int, contest text, team_name text, member_ids text[], info jsonb, held boolean,
                                           out v_team text, out v_info jsonb, out others int[])
language plpgsql set search_path = '' as $$
declare c app.contests; s app.settings; code text; n int;
begin
  others := '{}';
  select * into s from app.settings;
  select * into c from app.contests t where t.id = check_entry.contest;
  if not held then
    if now() < s.registration_opens then perform app.fail('Registration has not opened yet.'); end if;
    if now() > s.registration_closes then perform app.fail('Registration is closed.'); end if;
    if c.id is null or not c.open then perform app.fail('This contest is not open for registration.'); end if;
  end if;
  if app.joined(me, c.id) then perform app.fail('You are already registered for ' || c.name || '.'); end if;
  if not held then perform app.check_seats(c, me); end if;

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

-- The one in 1, which also looks at second payments.
create or replace function app.check_payment(method text, sender text, trx text, own_entry int,
                                             out v_sender text, out v_trx text)
language plpgsql set search_path = '' as $$
begin
  v_sender := app.phone(sender);
  v_trx := upper(replace(app.plain(trx), ' ', ''));
  if method is null or method not in ('bKash', 'Nagad') then perform app.fail('Choose bKash or Nagad.', 'method'); end if;
  if v_sender is null then perform app.fail('Enter the 11 digit number you paid from.', 'sender'); end if;
  if v_trx !~ '^[A-Z0-9]{8,12}$' then perform app.fail('Transaction ID is 8 to 12 letters and digits.', 'trxId'); end if;
  perform pg_advisory_xact_lock(hashtext('trx ' || v_trx));   -- two people cannot send the same ID at once
  if exists (select 1 from app.entries where (pay_trx = v_trx or pay2 ->> 'trx' = v_trx) and id is distinct from own_entry)
    then perform app.fail('This transaction ID has already been submitted.', 'trxId'); end if;
end $$;

-- The number they say they sent it to must belong to the contest.
create or replace function app.check_pay_to(contest text, method text, typed text) returns text language plpgsql stable set search_path = '' as $$
declare v text := app.phone(typed);
begin
  if not exists (select 1 from app.pay_numbers n where n.contest_id = check_pay_to.contest and n.method = check_pay_to.method and n.number = v)
    then perform app.fail('Choose the number you sent the money to.', 'paidTo'); end if;
  return v;
end $$;

create or replace function app.numbers(contest text) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('method', n.method, 'number', n.number) order by n.method, n.added_at, n.number), '[]')
  from app.pay_numbers n where n.contest_id = numbers.contest and n.shown $$;

---------------------------------------------------------------- registering

-- For the Check button next to the code. Saves nothing.
create or replace function public.check_code(contest text, ref_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me int := app.me(); v text := app.ref_code(ref_code); c app.contests; p text;
begin
  select * into c from app.contests t where t.id = check_code.contest;
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  if v = '' then perform app.fail('Type a code first.', 'refCode'); end if;
  p := app.code_problem(me, c.id, v, null);
  if p is not null then perform app.fail(p, 'refCode'); end if;
  return jsonb_build_object('fee', c.fee, 'discount', app.discount_for(v, c.fee), 'left', app.places_left(v, me));
end $$;

-- Step 1. Checks everything but the payment, then holds the seat and the place on the code for 10 minutes.
-- Coming back with the same code keeps the time that is left, so going back and forth does not add more.
create or replace function public.hold_registration(contest text, team_name text, member_ids text[], info jsonb, ref_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); v text := app.ref_code(ref_code); c app.contests; h app.holds; p text;
begin
  select t.* into c from app.contests t where t.id = hold_registration.contest for update;   -- the last seat goes to one person
  perform app.check_entry(me, contest, team_name, member_ids, info, false);
  if app.numbers(c.id) = '[]' then perform app.fail('Payment for this contest is not ready yet. Please try again later.'); end if;
  if v <> '' then
    perform 1 from app.ambassadors a where a.code = v for update;                            -- and so does the last place
    p := app.code_problem(me, c.id, v, null);
    if p is not null then perform app.fail(p, 'refCode'); end if;
  end if;
  delete from app.holds x where x.until < now() - interval '1 day';
  select * into h from app.holds x where x.profile = me and x.contest_id = c.id;
  if h.profile is null or h.code <> v or h.until <= now() then
    insert into app.holds as x (profile, contest_id, code, fee, discount, until)
      values (me, c.id, v, c.fee, app.discount_for(v, c.fee), now() + interval '10 minutes')
    on conflict (profile, contest_id) do update
      set code = excluded.code, fee = excluded.fee, discount = excluded.discount, until = excluded.until
    returning * into h;
  end if;
  return jsonb_build_object('seconds', floor(extract(epoch from h.until - now()))::int, 'fee', h.fee, 'discount', h.discount,
    'code', h.code, 'numbers', app.numbers(c.id));
end $$;

-- Step 2, in time or late. Answers with what is still to be sent (owed), which is 0 unless the last place was gone.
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
  if late then
    if c.seat_limit is not null and c.seat_limit <= (select count(*) from app.entries e where e.contest_id = c.id and e.pay_status <> 'rejected')
         + (select count(*) from app.holds x where x.contest_id = c.id and x.until > now() and x.profile <> me)
      then perform app.fail('The last seat was taken after your time ended. If you have sent the money, contact the organisers with your transaction ID to get it back.'); end if;
    if v_code <> '' then
      perform 1 from app.ambassadors a where a.code = v_code for update;
      if app.code_problem(me, c.id, v_code, null) is not null then v_owed := v_off; v_off := 0; v_code := ''; end if;
    end if;
  end if;
  insert into app.entries (contest_id, leader, team_name, info, pay_method, pay_sender, pay_trx, pay_amount, pay_to, discount, owed, ref_code, has_token)
  values (c.id, me, chk.v_team, chk.v_info, method, pay.v_sender, pay.v_trx, h.fee - h.discount, v_to, v_off, v_owed, v_code, v_code <> '')
  returning id into new_id;
  insert into app.members values (new_id, c.id, me, 'accepted');
  insert into app.members select new_id, c.id, x, 'invited' from unnest(chk.others) x;
  delete from app.holds x where x.profile = me and x.contest_id = c.id;
  return jsonb_build_object('entry', new_id, 'owed', v_owed);
end $$;

-- register_held and hold_registration replace these.
drop function if exists public.register_with_code(text, text, text[], jsonb, text, text, text, text);
drop function if exists public.register(text, text, text[], jsonb, text, text, text);
drop function if exists public.check_registration(text, text, text[], jsonb, text);
drop function if exists app.check_code(int, text);

-- A rejected entry gives its place back. When it returns, the place is taken again if one is free and the person has not
-- used a code elsewhere meanwhile. Otherwise the discount is asked for.
create or replace function app.hold_token() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then return new; end if;
  if new.pay_status = 'rejected' then new.has_token := false; return new; end if;
  if old.pay_status = 'rejected' and new.ref_code <> '' then
    perform 1 from app.ambassadors a where a.code = new.ref_code for update;
    if app.code_problem(new.leader, new.contest_id, new.ref_code, new.id) is null then new.has_token := true;
    else
      new.owed := new.owed + new.discount;
      new.discount := 0; new.has_token := false; new.ref_code := '';
    end if;
  end if;
  return new;
end $$;

-- The second payment, for what is still owed.
create or replace function public.pay_rest(entry int, method text, sender text, trx_id text, paid_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries := app.my_entry(entry); pay record; v_to text;
begin
  if e.owed = 0 or e.pay_status <> 'pending' then perform app.fail('Nothing is left to pay for this registration.'); end if;
  if e.pay2 is not null then perform app.fail('Two payments are already saved. Contact the organisers.'); end if;
  pay := app.check_payment(method, sender, trx_id, null);
  v_to := app.check_pay_to(e.contest_id, method, paid_to);
  update app.entries x set owed = 0,
    pay2 = jsonb_build_object('method', pay_rest.method, 'sender', pay.v_sender, 'trx', pay.v_trx, 'to', v_to, 'amount', e.owed) where x.id = e.id;
end $$;

-- A rejected entry with two payments starts with the first one again, and then asks for the rest.
drop function if exists public.resubmit_payment(int, text, text, text);
create or replace function public.resubmit_payment(entry int, method text, sender text, trx_id text, paid_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare e app.entries; c app.contests; pay record; v_to text;
begin
  -- lock the contest before the entry, the same order as registering
  select t.* into c from app.contests t join app.entries x on x.contest_id = t.id where x.id = entry for update of t;
  e := app.my_entry(entry);
  if e.pay_status <> 'rejected' then perform app.fail('This payment cannot be changed.'); end if;
  perform app.check_seats(c, e.leader);
  pay := app.check_payment(method, sender, trx_id, e.id);
  v_to := app.check_pay_to(e.contest_id, method, paid_to);
  update app.entries x set pay_method = resubmit_payment.method, pay_sender = pay.v_sender, pay_trx = pay.v_trx, pay_to = v_to, pay_status = 'pending',
    owed = e.owed + coalesce((e.pay2 ->> 'amount')::int, 0), pay2 = null where x.id = e.id;
end $$;

---------------------------------------------------------------- the participant's page

create or replace function public.my_page() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text := app.email(); p app.profiles;
begin
  select * into p from app.profiles where email = v_email;
  if p.number is null then return jsonb_build_object('profile', null, 'entries', '[]'::jsonb, 'ambassador', null); end if;
  return jsonb_build_object(
    'profile', to_jsonb(p) - 'number' || jsonb_build_object('id', app.code(p.number)),
    -- A code holder sees their own code and counter, never who used it.
    'ambassador', (select jsonb_build_object('code', a.code, 'kind', a.kind, 'club', a.club, 'limit', a.token_limit,
                          'used', app.tokens_used(a.code, null), 'active', a.active, 'discount', coalesce(a.discount, s.discount))
                   from app.ambassadors a, app.settings s where a.profile = p.number),
    'entries', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'contest', e.contest_id, 'team_name', e.team_name, 'info', e.info,
        'ref_code', case when e.leader = p.number then e.ref_code end,
        'has_token', case when e.leader = p.number then e.has_token end,
        -- The form link goes only to the person who registered, and only after the payment is confirmed.
        'submit_url', case when e.leader = p.number and e.pay_status = 'verified'
          then (select s.form_url from app.submissions s where s.contest_id = e.contest_id) end,
        'submit_until', case when e.leader = p.number and e.pay_status = 'verified'
          then (select s.closes_at from app.submissions s where s.contest_id = e.contest_id) end,
        'is_leader', e.leader = p.number, 'my_status', mine.status,
        'payment', case when e.leader = p.number
          then jsonb_build_object('status', e.pay_status, 'method', e.pay_method, 'sender', e.pay_sender,
                                  'trx_id', e.pay_trx, 'amount', e.pay_amount, 'to', e.pay_to, 'discount', e.discount,
                                  'owed', e.owed, 'second', e.pay2,
                                  'numbers', case when e.owed > 0 or e.pay_status = 'rejected' then app.numbers(e.contest_id) end)
          else jsonb_build_object('status', e.pay_status) end,
        -- A teammate's name is shown only after they accept, so IDs cannot be used to look people up.
        'members', (select jsonb_agg(jsonb_build_object('id', app.code(m.profile), 'status', m.status,
                      'leader', m.profile = e.leader,
                      'name', case when m.status = 'accepted' then o.name end) order by m.profile <> e.leader, m.profile)
                    from app.members m join app.profiles o on o.number = m.profile where m.entry_id = e.id)
      ) order by e.id), '[]')
      from app.members mine join app.entries e on e.id = mine.entry_id
      where mine.profile = p.number and mine.status <> 'declined'));
end $$;

-- The one in 19. Seats held by people who are paying count as taken.
create or replace function public.public_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - '{only_row,discount}'::text[] from app.settings s),
    'universities', (select coalesce(jsonb_agg(name order by name), '[]') from app.universities where approved),
    'contests', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('seats_taken',
                   case when c.seat_limit is not null then (select count(*) from app.entries e where e.contest_id = c.id and e.pay_status <> 'rejected')
                     + (select count(*) from app.holds h where h.contest_id = c.id and h.until > now()) end,
                   'tool', case when c.id = (select t.contest from app.truss_setup t) then 'queue' end) order by c.sort, c.name), '[]') from app.contests c),
    'call', (select jsonb_build_object('opens', s.opens_at, 'closes', s.closes_at, 'published', s.published_at is not null, 'page', s.page)
             from app.call_setup s where s.opens_at is not null),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'text', n.heading, 'heading', n.heading, 'body', n.body,
                  'important', n.important, 'made_at', n.made_at) order by n.id desc), '[]')
                from (select * from app.notices order by id desc limit 30) n))
$$;

---------------------------------------------------------------- payment checkers and their contests

-- Whether the caller may check payments of this contest. The admin and a checker without a list see all.
create or replace function app.checks(contest text) returns boolean language sql stable set search_path = '' as $$
  select coalesce((select s.role = 'admin' or s.contests is null or checks.contest = any(s.contests)
    from app.staff s where s.email = app.email()), false) $$;

-- Only what is needed to match a payment. No names, emails or student IDs.
create or replace function public.payment_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare mine text[];
begin
  perform app.require_role('admin', 'payments');
  select case when s.role = 'payments' then s.contests end into mine from app.staff s where s.email = app.email();
  return (select coalesce(jsonb_agg(jsonb_build_object('entry', e.id, 'contest', c.name, 'contest_id', c.id, 'amount', e.pay_amount,
            'method', e.pay_method, 'sender', e.pay_sender, 'trx_id', e.pay_trx, 'to', e.pay_to, 'status', e.pay_status,
            'fee', c.fee, 'discount', e.discount, 'owed', e.owed, 'second', e.pay2,
            'submitted_at', e.created_at) order by e.created_at, e.id), '[]')
          from app.entries e join app.contests c on c.id = e.contest_id where mine is null or c.id = any(mine));
end $$;

-- A checker can only confirm or reject a waiting payment of their own contests. Only the admin can undo.
create or replace function public.set_payment_status(entry int, status text) returns void
language plpgsql security definer set search_path = '' as $$
declare r text := app.require_role('admin', 'payments'); e app.entries := app.entry(entry);
begin
  if not app.checks(e.contest_id) then raise exception 'You do not check payments for this contest.' using errcode = '42501'; end if;
  if status is null or status not in ('pending', 'verified', 'rejected') then perform app.fail('Unknown status.'); end if;
  if r <> 'admin' and (e.pay_status <> 'pending' or status = 'pending') then
    raise exception 'This payment was already checked. Ask the admin to change it.' using errcode = '42501';
  end if;
  if status = 'verified' and e.pay_status = 'rejected' then perform app.fail('Undo the rejection first.'); end if;
  if status = 'verified' and e.owed > 0 then perform app.fail('৳' || e.owed || ' is still to come for this registration, so it cannot be confirmed yet.'); end if;
  update app.entries x set pay_status = set_payment_status.status where x.id = e.id;
end $$;

drop function if exists public.list_staff();
create or replace function public.list_staff() returns table (email text, role text, added_at timestamptz, contests text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return query select s.email, s.role, s.added_at, s.contests from app.staff s order by s.role, s.email;
end $$;

-- contests: which ones a payment checker checks. Needed for that role, ignored for the others.
drop function if exists public.add_staff(text, text);
create or replace function public.add_staff(email text, role text, contests text[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := lower(app.plain(email)); list text[];
begin
  perform app.require_role('admin');
  if v !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then perform app.fail('Enter a valid email address.', 'email'); end if;
  if role is null or role not in ('admin', 'payments', 'volunteer', 'helpdesk', 'truss_desk', 'truss_station')
    then perform app.fail('Choose a role.', 'role'); end if;
  if v = app.email() and role <> 'admin' then perform app.fail('You cannot remove your own admin access.'); end if;
  if role = 'payments' then
    select array_agg(c.id order by c.sort, c.id) into list from app.contests c where c.id = any(add_staff.contests);
    if list is null then perform app.fail('Choose at least one contest.', 'contests'); end if;
  end if;
  insert into app.staff as s (email, role, contests) values (v, add_staff.role, list)
  on conflict on constraint staff_pkey do update set role = excluded.role, contests = excluded.contests;
end $$;

---------------------------------------------------------------- admin: numbers, discount, fixing an entry

create or replace function public.admin_numbers() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return jsonb_build_object('discount', (select s.discount from app.settings s), 'numbers',
    (select coalesce(jsonb_agg(jsonb_build_object('contest', n.contest_id, 'method', n.method, 'number', n.number, 'shown', n.shown)
       order by n.contest_id, n.method, n.added_at, n.number), '[]') from app.pay_numbers n));
end $$;

-- Adds a number, or shows or hides one. The last shown number of an open contest stays.
create or replace function public.admin_set_number(contest text, method text, number text, is_shown boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := app.phone(number); c app.contests;
begin
  perform app.require_role('admin');
  select t.* into c from app.contests t where t.id = admin_set_number.contest for update;
  if c.id is null then perform app.fail('Unknown contest.'); end if;
  if method is null or method not in ('bKash', 'Nagad') then perform app.fail('Choose bKash or Nagad.', 'method'); end if;
  if v is null then perform app.fail('Enter an 11 digit Bangladeshi mobile number.', 'number'); end if;
  insert into app.pay_numbers as n (contest_id, method, number, shown) values (c.id, admin_set_number.method, v, coalesce(is_shown, true))
  on conflict on constraint pay_numbers_pkey do update set shown = excluded.shown;
  if c.open and app.numbers(c.id) = '[]' then perform app.fail('An open contest needs at least one number. Close the contest first, or add another number.'); end if;
end $$;

-- For a number typed wrong. Once someone has sent money to it, it can only be hidden.
create or replace function public.admin_remove_number(contest text, method text, number text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := app.phone(number); c app.contests;
begin
  perform app.require_role('admin');
  select t.* into c from app.contests t where t.id = admin_remove_number.contest for update;
  if exists (select 1 from app.entries e where e.contest_id = c.id and ((e.pay_to = v and e.pay_method = admin_remove_number.method)
      or (e.pay2 ->> 'to' = v and e.pay2 ->> 'method' = admin_remove_number.method)))
    then perform app.fail('Someone has already sent money to this number. Hide it instead.'); end if;
  delete from app.pay_numbers n where n.contest_id = c.id and n.method = admin_remove_number.method and n.number = v;
  if c.open and app.numbers(c.id) = '[]' then perform app.fail('An open contest needs at least one number. Close the contest first, or add another number.'); end if;
end $$;

-- The one in 18, which also wants a payment number.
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
  update app.contests t set open = is_open where t.id = c.id;
end $$;

-- The amount off for every code that has none of its own. People who are paying right now keep what they were told.
create or replace function public.admin_set_discount(amount int) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  if amount is null or amount < 0 or amount > 100000 then perform app.fail('Enter an amount in taka, or 0 for none.', 'amount'); end if;
  update app.settings set discount = amount where only_row;
end $$;

create or replace function public.admin_ambassadors() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'code', a.code, 'kind', a.kind, 'club', a.club, 'discount', a.discount,
            'id', app.code(p.number), 'name', p.name, 'university', p.university, 'phone', p.phone,
            'limit', a.token_limit, 'active', a.active, 'used', app.tokens_used(a.code, null),
            'confirmed', (select count(*) from app.entries e where e.ref_code = a.code and e.has_token and e.pay_status = 'verified')
          ) order by a.added_at, a.code), '[]')
          from app.ambassadors a join app.profiles p on p.number = a.profile);
end $$;

-- amount: this code's own discount. Null goes back to the usual one.
drop function if exists public.admin_update_ambassador(text, int, boolean);
create or replace function public.admin_update_ambassador(amb text, uses int, is_active boolean, amount int) returns void
language plpgsql security definer set search_path = '' as $$
declare a app.ambassadors;
begin
  perform app.require_role('admin');
  select * into a from app.ambassadors x where x.code = amb;
  if a.code is null then perform app.fail('Unknown code.'); end if;
  if (uses is null and a.kind = 'amb') or uses < 0 or uses > 100000 then perform app.fail('Enter a number of places.'); end if;
  if amount < 0 or amount > 100000 then perform app.fail('Enter an amount in taka, or leave it empty for the usual one.'); end if;
  update app.ambassadors x set token_limit = uses, active = is_active, discount = amount where x.code = amb;
end $$;

-- Team name, answers and payment details of an entry. The code stays as it was: the money was asked for with it.
-- amount: what the first payment should be. still_owed: 0 accepts what was sent.
drop function if exists public.admin_update_entry_with_code(int, text, jsonb, text, text, text, text);
drop function if exists public.admin_update_entry(int, text, jsonb, text, text, text);
create or replace function public.admin_fix_entry(entry int, team_name text, info jsonb, method text, sender text, trx_id text,
                                                  paid_to text, amount int, still_owed int)
returns void language plpgsql security definer set search_path = '' as $$
declare e app.entries; c app.contests; pay record; v_team text; v_to text;
begin
  perform app.require_role('admin');
  e := app.entry(entry);
  select * into c from app.contests t where t.id = e.contest_id;
  if c.type = 'team' then v_team := app.check_team_name(team_name, c.id, e.id); end if;
  pay := app.check_payment(method, sender, trx_id, e.id);
  if e.pay2 ->> 'trx' = pay.v_trx then perform app.fail('This transaction ID is the second payment of this entry.', 'trxId'); end if;
  v_to := case when app.plain(coalesce(paid_to, '')) = '' then '' else app.check_pay_to(c.id, method, paid_to) end;
  if amount is null or amount < 0 or amount > 1000000 then perform app.fail('Enter the amount in taka.', 'amount'); end if;
  if still_owed is null or still_owed < 0 or still_owed > 1000000 then perform app.fail('Enter the amount in taka, or 0.', 'owed'); end if;
  if still_owed > 0 and e.pay_status = 'verified' then perform app.fail('Undo the confirmation first.', 'owed'); end if;
  update app.entries x set team_name = v_team, info = app.check_info(c, admin_fix_entry.info, true), pay_method = admin_fix_entry.method,
    pay_sender = pay.v_sender, pay_trx = pay.v_trx, pay_to = v_to, pay_amount = amount, owed = still_owed where x.id = e.id;
end $$;

---------------------------------------------------------------- history and backup

create or replace function app.history_kinds(what text, action text, o jsonb, n jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when action = 'update' and (o - '{has_token,place}'::text[]) = (n - '{has_token,place}'::text[]) then null
    when what = 'entries' and action <> 'update' then '{pay,teams}'::text[]
    when what = 'entries' then array_remove(array[
      case when (o -> 'pay_status', o -> 'pay_trx', o -> 'pay_sender', o -> 'pay_method', o -> 'pay_amount', o -> 'pay_to', o -> 'owed', o -> 'discount', o -> 'pay2')
        is distinct from (n -> 'pay_status', n -> 'pay_trx', n -> 'pay_sender', n -> 'pay_method', n -> 'pay_amount', n -> 'pay_to', n -> 'owed', n -> 'discount', n -> 'pay2') then 'pay' end,
      case when (o -> 'team_name', o -> 'info', o -> 'contest_id', o -> 'leader', o -> 'ref_code')
        is distinct from (n -> 'team_name', n -> 'info', n -> 'contest_id', n -> 'leader', n -> 'ref_code') then 'teams' end], null)
    when what = 'members' then '{teams}'::text[]
    when what in ('profiles', 'applications') then '{people}'::text[]
    when what in ('kits', 'trusses', 'truss_setup') then '{event}'::text[]
    when what = 'pay_numbers' then '{pay}'::text[]
    else '{site}'::text[] end $$;

do $$
declare d text := pg_get_functiondef('public.admin_backup()'::regprocedure);
begin
  if position('''schema'', 20' in d) = 0 then
    if position('''schema'', 19' in d) = 0 then raise exception 'admin_backup was not as expected. Run 19-ambassador-questions.sql again, then this file.'; end if;
    d := replace(d, '''schema'', 19', '''schema'', 20');
    if position('app.pay_numbers' in d) = 0 then
      d := replace(d, '''audit_log'',', '''pay_numbers'',  (select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from app.pay_numbers x),
      ''audit_log'',');
    end if;
    execute d;
  end if;
end $$;

---------------------------------------------------------------- the ambassador form asks for the exact post

-- The one in 19, with the post: clubs name them differently, so an executive or top post is written out.
-- answers: year, department, facebook, linkedin, whatsapp (empty: the number on the profile), role, post, club, before (Yes or No), before_text, reach, why
create or replace function public.apply_ambassador(answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me int := app.me(); s app.call_setup; r jsonb;
  v_year text := answers ->> 'year';
  v_dept text := app.plain(answers ->> 'department');
  v_fb text := app.social_link(answers ->> 'facebook', 'facebook');
  v_li text := btrim(coalesce(answers ->> 'linkedin', ''));
  v_wa text := btrim(coalesce(answers ->> 'whatsapp', ''));
  v_role text := answers ->> 'role';
  v_post text := app.plain(answers ->> 'post');
  v_club text := app.plain(answers ->> 'club');
  v_before text := answers ->> 'before';
  v_text text := btrim(regexp_replace(coalesce(answers ->> 'before_text', ''), E'\r', '', 'g'));
  v_reach text := answers ->> 'reach';
  w text := btrim(regexp_replace(coalesce(answers ->> 'why', ''), E'\r', '', 'g'));
begin
  select * into s from app.call_setup;
  if s.opens_at is null or now() < s.opens_at then perform app.fail('Applications have not opened yet.'); end if;
  if s.published_at is not null or now() > s.closes_at then perform app.fail('Applications are closed.'); end if;
  if length(v_dept) not between 2 and 80 then perform app.fail('Choose your department.', 'department'); end if;
  if v_year is null or v_year not in ('1st', '2nd', '3rd', '4th', '5th', 'Masters') then perform app.fail('Choose your year.', 'year'); end if;
  if v_fb is null then perform app.fail('Paste the link to your Facebook profile, like facebook.com/your.name', 'facebook'); end if;
  if v_li <> '' then
    v_li := app.social_link(v_li, 'linkedin');
    if v_li is null then perform app.fail('Paste the link to your LinkedIn profile, or leave it empty.', 'linkedin'); end if;
  end if;
  if v_wa <> '' then
    v_wa := app.phone(v_wa);
    if v_wa is null then perform app.fail('Enter an 11 digit Bangladeshi mobile number.', 'whatsapp'); end if;
  end if;
  if v_role is null or v_role not in ('None', 'Member', 'Executive', 'Top post') then perform app.fail('Choose your role.', 'role'); end if;
  if v_role not in ('Executive', 'Top post') then v_post := '';
  elsif length(v_post) not between 2 and 80 then perform app.fail('Write your post in the club.', 'post'); end if;
  if v_role = 'None' then v_club := '';
  elsif length(v_club) not between 2 and 100 then perform app.fail('Write the name of your club or chapter.', 'club'); end if;
  if v_reach is null or v_reach not in ('Under 50', '50 to 150', 'More than 150') then perform app.fail('Choose how many.', 'reach'); end if;
  if v_before is null or v_before not in ('Yes', 'No') then perform app.fail('Choose yes or no.', 'before'); end if;
  if v_before = 'No' then v_text := '';
  elsif length(v_text) not between 3 and 300 then perform app.fail('Write where, in under 300 characters.', 'before_text'); end if;
  if length(w) < 10 then perform app.fail('Write a sentence or two.', 'why'); end if;
  if length(w) > 600 then perform app.fail('Keep it under 600 characters.', 'why'); end if;
  r := jsonb_build_object('department', v_dept, 'facebook', v_fb, 'linkedin', v_li, 'whatsapp', v_wa, 'role', v_role, 'post', v_post, 'club', v_club,
    'before', v_before, 'before_text', v_text, 'reach', v_reach);
  insert into app.applications as a (profile, year, why, answers) values (me, v_year, w, r)
  on conflict (profile) do update set year = excluded.year, why = excluded.why, answers = excluded.answers;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('check_code', 'hold_registration', 'register_held', 'pay_rest', 'resubmit_payment', 'my_page', 'payment_queue', 'set_payment_status',
      'list_staff', 'add_staff', 'admin_numbers', 'admin_set_number', 'admin_remove_number', 'admin_set_contest_open', 'admin_set_discount',
      'admin_ambassadors', 'admin_update_ambassador', 'admin_fix_entry', 'apply_ambassador')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select 'Done. Payment numbers, checkers for each contest and discounts are in.' as result;
