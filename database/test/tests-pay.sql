-- Tests for 20-payments.sql. Runs after tests.sql and tests-call.sql, on the database they leave behind.
\o /dev/null
\ir ../20-payments.sql
\ir ../20-payments.sql
\ir ../21-cancel-payment.sql
\ir ../21-cancel-payment.sql
reset role; select t.as(null);
delete from app.entries; delete from app.staff where role = 'payments'; delete from app.ambassadors;
update app.settings set registration_opens = null, registration_closes = null;
insert into app.contests (id, name, type, min_members, max_members, fee, open, tba, sort) values
  ('p1', 'Pay One', 'solo', 1, 1, 500, false, false, 90), ('p2', 'Pay Two', 'team', 1, 3, 300, false, false, 91), ('p3', 'Pay Three', 'solo', 1, 1, 500, false, false, 92);
insert into app.profiles (number, email, name, phone, university, student_id, tshirt)
  select 70000 + i, 'p' || i || '@x.com', 'Payer ' || i, '+88017550000' || lpad(i::text, 2, '0'), 'Rajshahi University of Engineering & Technology (RUET)', 'PAY' || i, 'M'
  from generate_series(1, 12) i;
-- short ways to do the two steps; the answers of the contest and the members are empty
create function t.hold(contest text, code text default '', team text default null, ids text[] default '{}') returns jsonb language sql as
  $$ select public.hold_registration(contest, team, ids, '{}', code) $$;
create function t.pay(contest text, trx text, team text default null, paid_to text default '01711111111', method text default 'bKash') returns jsonb language sql as
  $$ select public.register_held(contest, team, '{}', '{}', method, '01755000001', trx, paid_to) $$;
create function t.late(who int) returns void language sql as $$ update app.holds set until = now() - interval '1 second' where profile = who $$;
grant execute on function t.hold(text, text, text, text[]), t.pay(text, text, text, text, text) to anon, authenticated;

set role anon;
select t.fails('select t.hold(''p1'')', 'permission denied', 'a visitor cannot hold a seat');
select t.fails('select cancel_hold(''p1'')', 'permission denied', 'or cancel one');
reset role; set role authenticated;

-- numbers
select t.as('p1@x.com');
select t.fails('select admin_numbers()', 'do not have access', 'a participant cannot read every number');
select t.fails('select admin_set_number(''p1'', ''bKash'', ''01711111111'', true)', 'do not have access', 'or add one');
select t.fails('select admin_set_discount(5)', 'do not have access', 'or set the discount');
select t.as('admin@x.com');
select t.fails('select admin_set_contest_open(''p1'', true)', 'payment number', 'a contest without a number cannot open');
select t.fails('select admin_set_number(''p1'', ''bKash'', ''123'', true)', '11 digit', 'a number is checked');
select admin_set_number('p1', 'bKash', '01711-111111', true), admin_set_number('p1', 'Nagad', '01711111111', true), admin_set_number('p2', 'bKash', '01722222222', true),
       admin_set_number('p2', 'bKash', '01711111111', true), admin_set_number('p3', 'bKash', '01711111111', true);
select admin_set_contest_open('p1', true), admin_set_contest_open('p2', true), admin_set_contest_open('p3', true);
select t.ok(jsonb_array_length(admin_numbers() -> 'numbers') = 5, 'numbers are saved for each contest');
select t.fails('select admin_set_number(''p3'', ''bKash'', ''01711111111'', false)', 'at least one number', 'the last number of an open contest cannot be hidden');
select t.fails('select admin_remove_number(''p3'', ''bKash'', ''01711111111'')', 'at least one number', 'or removed');
select admin_set_number('p2', 'bKash', '01722222222', false);
select t.ok(not public_info()::text like '%1711111111%' and not public_info() -> 'settings' ? 'discount', 'visitors see no payment numbers and no discount');

-- codes and discount
select admin_set_discount(100);
select admin_add_ambassador('CEL-70001', 2, 'AMB1'), admin_add_ambassador('CEL-70002', 1, 'ONE1'), admin_add_ambassador('CEL-70003', null, 'CLUB1', 'club', 'ASCE, RUET');
select t.fails('select admin_update_ambassador(''AMB1'', 2, true, -1)', 'amount in taka', 'a discount is not negative');
select admin_update_ambassador('ONE1', 1, true, 150), admin_update_ambassador('CLUB1', null, true, 0);
select t.as('p1@x.com');
select t.ok((my_page() -> 'ambassador' ->> 'discount')::int = 100, 'an ambassador sees what the code gives');
select t.as('p4@x.com');
select t.ok(check_code('p1', ' amb1 ') = '{"fee": 500, "discount": 100, "left": 2}', 'a code can be tried first');
select t.ok(check_code('p1', 'one1') ->> 'discount' = '150' and check_code('p1', 'club1') ->> 'discount' = '0' and check_code('p1', 'club1') -> 'left' = 'null', 'a code can have its own amount, or none');
select t.fails('select check_code(''p1'', ''NOPE'')', 'does not exist', 'an unknown code is refused');

-- holding and paying in time
select t.fails('select t.pay(''p1'', ''PAYTRX0001'')', 'Go back to the details', 'nobody registers without step 1');
select t.ok(h ->> 'discount' = '100' and (h ->> 'seconds')::int between 598 and 600 and jsonb_array_length(h -> 'numbers') = 2, 'step 1 holds a place and gives the numbers') from t.hold('p1', 'amb1') h;
reset role; update app.holds set until = until - interval '4 minutes' where profile = 70004; set role authenticated;
select t.ok((t.hold('p1', 'AMB1') ->> 'seconds')::int < 361, 'coming back with the same code does not add time');
select t.as('p5@x.com');
select t.ok(check_code('p1', 'AMB1') ->> 'left' = '1', 'others see one place less meanwhile');
select t.as('p4@x.com');
select t.fails('select t.pay(''p1'', ''PAYTRX0001'', null, ''01722222222'')', 'number you sent', 'the number must belong to the contest');
select t.fails('select t.pay(''p1'', ''short'')', '8 to 12', 'the transaction ID is checked');
select t.ok(t.pay('p1', 'PAYTRX0001') ->> 'owed' = '0', 'paid in time, nothing is owed');
select t.ok(p ->> 'amount' = '400' and p ->> 'discount' = '100' and p ->> 'to' = '+8801711111111' and p -> 'numbers' = 'null', 'the page shows what was paid, less the discount')
  from (select my_page() -> 'entries' -> 0 -> 'payment' p) x;
select t.fails('select t.hold(''p1'')', 'already registered', 'once for each contest');
select t.fails('select t.hold(''p2'', ''CLUB1'', ''Team P'')', 'already used a code for Pay One', 'one code for each person, in every contest');
select t.hold('p2', '', 'Team P');
select t.fails('select t.pay(''p2'', ''PAYTRX0001'', ''Team P'')', 'already been submitted', 'a transaction ID is used once');
select t.ok(t.pay('p2', 'PAYTRX0002', 'Team P', '01722222222') ->> 'owed' = '0', 'a number hidden after the money was sent is still taken');

-- cancelling
select t.as('p5@x.com'); select t.hold('p1', 'ONE1');
select t.as('p6@x.com'); select cancel_hold('p1');
select t.fails('select t.hold(''p1'', ''ONE1'')', 'All places', 'nobody can cancel for someone else');
select t.as('p5@x.com'); select cancel_hold('p1');
select t.fails('select t.pay(''p1'', ''PAYTRX0099'')', 'Go back to the details', 'after cancelling there is nothing to pay for');
select t.as('p6@x.com'); select t.ok(t.hold('p1', 'ONE1') ->> 'discount' = '150', 'a cancelled place is free at once');
select cancel_hold('p1');

-- the last place
select t.as('p5@x.com'); select t.hold('p1', 'ONE1');
select t.fails('select t.hold(''p3'', ''AMB1'')', 'using a code for Pay One', 'not two codes at once either');
select t.as('p6@x.com');
select t.fails('select t.hold(''p1'', ''ONE1'')', 'All places', 'a held place is taken for others');
reset role; select t.late(70005); set role authenticated;
select t.as('p6@x.com'); select t.ok(t.hold('p1', 'ONE1') ->> 'discount' = '150', 'and free again when the time ends');
select t.ok(t.pay('p1', 'PAYTRX0003') ->> 'owed' = '0', 'so the next person gets it');
select t.as('p5@x.com');
select t.ok(t.pay('p1', 'PAYTRX0004') ->> 'owed' = '150', 'paid late with the place gone: registered, and the difference is owed');
select t.ok(e ->> 'ref_code' = '' and e -> 'payment' ->> 'amount' = '350' and e -> 'payment' ->> 'discount' = '0' and jsonb_array_length(e -> 'payment' -> 'numbers') = 2, 'and the page has the numbers for it')
  from (select my_page() -> 'entries' -> 0 e) x;
select t.as('p7@x.com'); select t.hold('p1', 'AMB1');
reset role; select t.late(70007); set role authenticated;
select t.as('p7@x.com');
select t.pay('p1', 'PAYTRX0005');
select t.ok(my_page() -> 'entries' -> 0 -> 'payment' @> '{"discount": 100, "owed": 0}', 'paid late with a place still free: the discount stays');

-- checkers
select t.as('admin@x.com');
select t.fails('select add_staff(''chk1@x.com'', ''payments'')', 'at least one contest', 'a payment checker needs a contest');
select add_staff('chk1@x.com', 'payments', '{p1,nothing}'), add_staff('chk2@x.com', 'payments', '{p2,p3}'), add_staff('vol@x.com', 'volunteer', '{p1}');
select t.ok((select contests from list_staff() where email = 'chk1@x.com') = '{p1}' and (select contests from list_staff() where email = 'vol@x.com') is null, 'the contests of a checker are saved, for no other role');
create temp table e as select (x ->> 'entry')::int id, x ->> 'trx_id' trx from jsonb_array_elements(payment_queue()) x;
select t.as('chk1@x.com');
select t.ok(jsonb_array_length(payment_queue()) = 4 and not payment_queue()::text like '%Pay Two%' and not payment_queue()::text like '%Payer%', 'a checker gets only their own contest, and no names');
select t.fails(format('select set_payment_status(%s, ''verified'')', (select id from e where trx = 'PAYTRX0002')), 'do not check payments for this', 'and cannot confirm another one');
select t.fails(format('select set_payment_status(%s, ''verified'')', (select id from e where trx = 'PAYTRX0004')), '৳150 is still to come', 'or one that is not fully paid');
select set_payment_status((select id from e where trx = 'PAYTRX0001'), 'verified');
select t.as('chk2@x.com');
select t.ok(jsonb_array_length(payment_queue()) = 1, 'the other checker gets the other contests');

-- the second payment
select t.as('p5@x.com');
select t.fails(format('select pay_rest(%s, ''bKash'', ''01755000001'', ''PAYTRX0004'', ''01711111111'')', (select id from e where trx = 'PAYTRX0004')), 'already been submitted', 'the difference needs its own transaction');
select pay_rest((select id from e where trx = 'PAYTRX0004'), 'Nagad', '01755000001', 'PAYTRX0006', '01711111111');
select t.fails(format('select pay_rest(%s, ''Nagad'', ''01755000001'', ''PAYTRX0007'', ''01711111111'')', (select id from e where trx = 'PAYTRX0004')), 'Nothing is left', 'and is sent once');
select t.as('p8@x.com'); select t.hold('p1');
select t.fails('select t.pay(''p1'', ''PAYTRX0006'')', 'already been submitted', 'a second payment''s ID cannot be used by someone else');
select t.as('chk1@x.com');
select t.ok(x -> 'second' ->> 'amount' = '150' and x ->> 'owed' = '0', 'the checker sees both payments') from jsonb_array_elements(payment_queue()) x where x ->> 'trx_id' = 'PAYTRX0004';
select set_payment_status((select id from e where trx = 'PAYTRX0004'), 'rejected');
select t.as('p5@x.com');
select resubmit_payment((select id from e where trx = 'PAYTRX0004'), 'bKash', '01755000001', 'PAYTRX0008', '01711111111');
select t.ok(p ->> 'owed' = '150' and p -> 'second' = 'null' and p ->> 'status' = 'pending', 'after a rejection both payments are sent again') from (select my_page() -> 'entries' -> 0 -> 'payment' p) x;

-- a rejected entry that comes back
select t.as('admin@x.com');
select set_payment_status((select id from e where trx = 'PAYTRX0003'), 'rejected');
select t.fails(format('select set_payment_status(%s, ''verified'')', (select id from e where trx = 'PAYTRX0003')), 'Undo the rejection', 'a rejection is undone before confirming');
select t.as('p9@x.com'); select t.hold('p3', 'ONE1'); select t.pay('p3', 'PAYTRX0009');
select t.as('p6@x.com');
select resubmit_payment((select id from e where trx = 'PAYTRX0003'), 'bKash', '01755000001', 'PAYTRX0010', '01711111111');
select t.ok(p ->> 'owed' = '150' and p ->> 'discount' = '0', 'its place on the code went to someone else, so the discount is owed') from (select my_page() -> 'entries' -> 0 -> 'payment' p) x;
select t.as('admin@x.com');
select set_payment_status((select id from e where trx = 'PAYTRX0005'), 'rejected'), set_payment_status((select id from e where trx = 'PAYTRX0005'), 'pending');
reset role;
select t.ok((select has_token and discount = 100 and owed = 0 from app.entries where pay_trx = 'PAYTRX0005'), 'with the place still free it keeps the discount');

-- seats
update app.contests set seat_limit = 1 where id = 'p2'; update app.entries set pay_status = 'rejected' where contest_id = 'p2';
set role authenticated;
select t.as('p10@x.com'); select t.hold('p2', '', 'Team Q');
select t.as('p11@x.com'); select t.fails('select t.hold(''p2'', '''', ''Team R'')', 'All seats', 'a held seat is taken for others');
select t.ok((select x ->> 'seats_taken' from jsonb_array_elements(public_info() -> 'contests') x where x ->> 'id' = 'p2') = '1', 'and counted on the site');
reset role; select t.late(70010); set role authenticated;
select t.as('p11@x.com'); select t.hold('p2', '', 'Team R');
select t.as('p10@x.com'); select t.fails('select t.pay(''p2'', ''PAYTRX0011'', ''Team Q'')', 'last seat was taken', 'too late for the last seat says what to do');
reset role; update app.settings set registration_closes = now() - interval '1 minute'; set role authenticated;
select t.as('p11@x.com'); select t.ok(t.pay('p2', 'PAYTRX0012', 'Team R') ->> 'owed' = '0', 'someone who was paying when registration closed can finish');
select t.as('p10@x.com'); select t.fails('select t.hold(''p2'', '''', ''Team Q'')', 'Registration is closed', 'nobody new can start');
reset role; update app.settings set registration_closes = null;

-- fixing an entry
set role authenticated; select t.as('admin@x.com');
select t.fails(format('select admin_fix_entry(%s, null, ''{}'', ''bKash'', ''01755000001'', ''PAYTRX0008'', '''', 350, null)', (select id from e where trx = 'PAYTRX0004')), 'or 0', 'the amounts are needed');
select admin_fix_entry((select id from e where trx = 'PAYTRX0004'), null, '{}', 'bKash', '01755000001', 'PAYTRX0008', '01711111111', 350, 0);
select set_payment_status((select id from e where trx = 'PAYTRX0004'), 'verified');
select t.ok(true, 'the admin can accept what was sent');
select t.fails('select admin_remove_number(''p1'', ''bKash'', ''01711111111'')', 'already sent money', 'a number someone used can only be hidden');
select admin_set_number('p1', 'bKash', '01733333333', true), admin_remove_number('p1', 'bKash', '01733333333');
select t.ok(admin_history(kind => 'pay') -> 'changes' @> '[{"rows": [{"what": "pay_numbers"}]}]', 'changed numbers are in the history of payments');
select t.ok(admin_backup() ->> 'schema' = '20' and jsonb_array_length(admin_backup() #> '{tables,pay_numbers}') = 5, 'the backup holds the numbers');

-- the exact post of an ambassador
reset role; select t.window('-1 day', '1 day'); set role authenticated;
select t.as('p12@x.com');
select t.fails('select apply_ambassador(t.ans(''{"role": "Top post", "club": "ASCE"}''))', 'your post', 'a top post is written out');
select apply_ambassador(t.ans('{"role": "Top post", "club": "ASCE", "post": " Vice  Chair "}'));
select t.ok(my_call() -> 'answers' ->> 'post' = 'Vice Chair', 'and saved');
reset role;
select t.ok(not exists (select 1 from pg_proc p, regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '((?:\mupdate\s+app\.|\mdelete\s+from\s+app\.)[^;]*)', 'gi') m
  where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and m[1] !~* '\mwhere\M'), 'every update and delete in a function has a where, here too');
\o
