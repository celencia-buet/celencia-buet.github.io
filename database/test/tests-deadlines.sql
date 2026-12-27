-- Tests for 24-deadlines.sql. Runs after tests-files.sql, on the database it leaves behind (people 70001 to 70012).
\o /dev/null
reset role; select t.as(null);
delete from app.entries; delete from app.holds; delete from app.ambassadors; delete from app.files where place <> 'call';
update app.settings set registration_opens = null, registration_closes = now() - interval '1 day', answers_editable_until = '2027-01-25 23:59+06', code_mode = 'now';
insert into app.contests (id, name, type, max_members, fee, open, tba, sort, fields) values
  ('d1', 'Dead One', 'team', 3, 200, true, false, 101, '[{"id": "q1", "label": "Address"}, {"id": "q2", "label": "Plan", "file": true}]'),
  ('d2', 'Dead Two', 'solo', 1, 200, true, false, 102, '[]'), ('d3', 'Dead Three', 'team', 3, 0, false, true, 103, '[]');
insert into app.pay_numbers (contest_id, method, number) values ('d1', 'bKash', '+8801711111111'), ('d2', 'bKash', '+8801711111111');
\ir ../24-deadlines.sql
select t.ok(s.final_day = '2027-01-25' and s.registration_closes is null, 'the old last day becomes the hard deadline') from app.settings s;
select t.ok((select closes from app.contests where id = 'd1') = '2027-01-25' and (select closes from app.contests where id = 'd3') is null, 'contests that were live get it too, TBA ones stay empty');
update app.settings set final_day = '2027-01-24'; update app.contests set closes = '2027-01-10' where id = 'd1';
update app.contests set closes = '2027-01-24' where closes > '2027-01-24';
\ir ../24-deadlines.sql
select t.ok((select final_day from app.settings) = '2027-01-24' and (select closes from app.contests where id = 'd1') = '2027-01-10', 'running it again changes no date');
select t.ok(app.end_of('2027-01-10') = '2027-01-11 00:00+06'::timestamptz, 'a day counts to its end in Dhaka');

-- Today moves by moving the dates. Days: from today, in Dhaka.
create function t.days(final_in int, d1_in int, d2_in int) returns void language sql security definer as $$
  update app.contests set closes = null where id not in ('d1', 'd2');
  update app.settings set final_day = (now() at time zone 'Asia/Dhaka')::date + final_in;
  update app.contests set closes = (now() at time zone 'Asia/Dhaka')::date + case when id = 'd1' then d1_in else d2_in end where id in ('d1', 'd2') $$;
create function t.eid(trx text) returns int language sql security definer as $$ select id from app.entries where pay_trx = trx $$;
create function t.put(trx text, st text) returns void language sql security definer as $$ update app.entries set pay_status = st where pay_trx = trx $$;
create function t.in1(trx text, ids text[], team text) returns void language plpgsql as $$ begin
  perform public.hold_registration('d1', team, ids, '{"q1": "Dhaka"}', ''); perform public.register_held('d1', team, ids, '{"q1": "Dhaka"}', 'bKash', '01755000001', trx, '01711111111'); end $$;
create function t.in2(trx text) returns void language plpgsql as $$ begin
  perform public.hold_registration('d2', null, '{}', '{}', ''); perform public.register_held('d2', null, '{}', '{}', 'bKash', '01755000001', trx, '01711111111'); end $$;
grant execute on function t.days(int, int, int), t.eid(text), t.put(text, text), t.in1(text, text[], text), t.in2(text) to anon, authenticated;
select t.days(5, 0, 3);

-- who may see and set the hard deadline
set role anon;
select t.fails('select admin_final_day()', 'permission denied', 'a visitor cannot ask for the hard deadline');
select t.fails('select admin_set_final_day(''2027-01-20'')', 'permission denied', 'or set it');
select t.ok(not (public_info() -> 'settings') ?| array['final_day', 'answers_editable_until', 'registration_closes', 'discount'] and public_info() #>> '{settings,final_over}' = 'false', 'the public data has no hard deadline, only whether it is over');
select t.ok((select x ? 'closes' from jsonb_array_elements(public_info() -> 'contests') x where x ->> 'id' = 'd1'), 'and the deadline of each contest');
reset role; set role authenticated;
select t.as('p1@x.com');
select t.fails('select admin_final_day()', 'do not have access', 'a participant cannot ask for it');
select t.fails('select admin_set_final_day(''2027-01-20'')', 'do not have access', 'or set it');
select t.as('admin@x.com');
select t.ok(admin_final_day() = (now() at time zone 'Asia/Dhaka')::date + 5, 'the admin sees it');
select t.fails('select admin_set_final_day((now() at time zone ''Asia/Dhaka'')::date + 2)', 'Dead Two has a later deadline', 'it cannot be before a contest''s deadline');
select t.fails('select admin_set_final_day(null)', 'Choose a date', 'or empty');
select admin_set_final_day((now() at time zone 'Asia/Dhaka')::date + 6);

-- on the last day everything still works
select t.as('p1@x.com');
select t.in1('DEADTRX001', array['CEL-70002', 'CEL-70003'], 'Alpha');
select t.as('p2@x.com'); select respond_invite(t.eid('DEADTRX001'), true);
select t.put('DEADTRX001', 'verified');
select leave_team(t.eid('DEADTRX001'));
select t.ok(jsonb_array_length(my_page() -> 'entries') = 0, 'a teammate can leave a confirmed team before the deadline');
select t.as('p1@x.com');
select t.fails('select leave_team(t.eid(''DEADTRX001''))', 'leader cannot leave', 'the leader cannot');
select invite(t.eid('DEADTRX001'), 'CEL-70002');
select update_answers(t.eid('DEADTRX001'), '{"q1": "Uttara"}');
select t.as('p2@x.com'); select respond_invite(t.eid('DEADTRX001'), true);
select t.as('p4@x.com'); select t.in1('DEADTRX004', '{}', 'Delta');
select t.as('p5@x.com'); select hold_registration('d1', 'Echo', '{}', '{"q1": "x"}', '');
select t.as('p6@x.com'); select t.in2('DEADTRX006');
select t.ok(position('final_day": "' in my_page()::text) = 0, 'a participant is not told the hard deadline');
select t.put('DEADTRX006', 'rejected');
select t.ok((my_page() #>> '{entries,0,payment,final_day}')::date = (now() at time zone 'Asia/Dhaka')::date + 6, 'unless a payment has to be sent again');


-- the day after d1's deadline
select t.days(5, -1, 3);
select t.as('p1@x.com');
select t.fails('select invite(t.eid(''DEADTRX001''), ''CEL-70007'')', 'deadline for this contest is over', 'after it: no inviting');
select t.fails('select withdraw_invite(t.eid(''DEADTRX001''), ''CEL-70003'')', 'deadline for this contest is over', 'no withdrawing');
select t.fails('select update_answers(t.eid(''DEADTRX001''), ''{"q1": "z"}'')', 'deadline for this contest is over', 'no new answers');
select t.as('p2@x.com'); select t.fails('select leave_team(t.eid(''DEADTRX001''))', 'deadline for this contest is over', 'no leaving');
select t.as('p3@x.com'); select t.fails('select respond_invite(t.eid(''DEADTRX001''), true)', 'deadline for this contest is over', 'no joining');
select respond_invite(t.eid('DEADTRX001'), false);
select t.as('p4@x.com'); select t.fails('select file_ticket(''d1'', ''q2'', ''a.pdf'', 10)', 'deadline for this contest is over', 'no new file, although the payment is not confirmed');
select t.as('p7@x.com'); select t.fails('select t.in1(''DEADTRX007'', ''{}'', ''Golf'')', 'Registration for this contest is closed.', 'nobody new');
select t.fails('select file_ticket(''d1'', ''q2'', ''a.pdf'', 10)', 'Registration for this contest is closed.', 'and no file from someone new');
select t.in2('DEADTRX077'); select t.ok(t.eid('DEADTRX077') > 0, 'other contests go on');
select t.as('admin@x.com');
select admin_unlock_files(t.eid('DEADTRX004'), true);
select admin_add_member(t.eid('DEADTRX001'), 'CEL-70008');
select t.as('p4@x.com'); select t.ok(file_ticket('d1', 'q2', 'a.pdf', 10) ? 't', 'the admin can unlock a file and add a member');

-- the hour after the deadline, for someone who was paying (p5). The time of day varies, so the end is moved instead.
reset role;
create or replace function app.closes_at(contest text) returns timestamptz language sql stable set search_path = '' as $$ select case when contest = 'd1' then now() - interval '20 minutes' else now() + interval '1 day' end $$;
set role authenticated;
select t.as('p5@x.com'); select register_held('d1', 'Echo', '{}', '{"q1": "x"}', 'bKash', '01755000001', 'DEADTRX005', '01711111111');
select t.ok(t.eid('DEADTRX005') > 0, 'who was paying at the deadline can still send the details');
select t.as('p8@x.com'); select t.fails('select hold_registration(''d1'', ''Hotel'', ''{}'', ''{}'', '''')', 'closed', 'nobody starts in that hour');
reset role; insert into app.holds (profile, contest_id, code, fee, discount, until) values (70009, 'd1', '', 200, 0, now());
create or replace function app.closes_at(contest text) returns timestamptz language sql stable set search_path = '' as $$ select case when contest = 'd1' then now() - interval '61 minutes' else now() + interval '1 day' end $$;
set role authenticated;
select t.as('p9@x.com'); select t.fails('select register_held(''d1'', ''India'', ''{}'', ''{"q1": "x"}'', ''bKash'', ''01755000001'', ''DEADTRX009'', ''01711111111'')', 'already sent the money', 'after that hour they are told to contact the organisers');
reset role;
\ir ../24-deadlines.sql
set role authenticated;

-- opening and editing
select t.as('admin@x.com');
select t.fails('select admin_set_contest_open(''d1'', true)', 'is over. Choose a later one', 'a contest past its deadline does not open');
select admin_set_contest_open('d1', false);
create function pg_temp.det(more jsonb) returns jsonb language sql as $$ select '{"name": "Dead Three", "type": "team", "max_members": 3, "fee": 300, "fields": []}'::jsonb || more $$;
select t.fails($q$select admin_save_contest('d3', pg_temp.det('{"closes": null}'), true)$q$, 'Choose the last day', 'a contest needs a deadline to lose its TBA');
select t.fails($q$select admin_save_contest('d3', pg_temp.det('{"closes": "soon"}'), true)$q$, 'Choose a date', 'a real one');
select t.fails($q$select admin_save_contest('d3', pg_temp.det('{"closes": "2199-01-01"}'), true)$q$, 'after the hard deadline', 'not after the hard deadline');
select admin_save_contest('d3', pg_temp.det('{"closes": null}'), false);
select t.fails('select admin_set_contest_open(''d3'', true)', 'TBA', 'still TBA');
select admin_save_contest('d3', pg_temp.det(jsonb_build_object('closes', (now() at time zone 'Asia/Dhaka')::date + 2)), true);
select admin_set_number('d3', 'bKash', '01711111111', true); select admin_set_contest_open('d3', true);
select admin_save_contest('d3', pg_temp.det('{"fee": 350}'), false);
reset role; select t.ok(open and not tba and fee = 350 and closes = (now() at time zone 'Asia/Dhaka')::date + 2, 'then it opens, and a page that does not know deadlines leaves it alone') from app.contests where id = 'd3';

-- after the hard deadline
select t.days(-1, -3, -2); set role authenticated;
select t.ok(public_info() #>> '{settings,final_over}' = 'true', 'the site knows that it is over');
select t.as('p6@x.com');
select t.fails('select resubmit_payment(t.eid(''DEADTRX006''), ''bKash'', ''01755000001'', ''DEADTRX066'', ''01711111111'')', 'Changes are closed', 'a rejected payment cannot be sent again');
select t.as('p1@x.com'); select t.fails('select update_answers(t.eid(''DEADTRX001''), ''{"q1": "z"}'')', 'Changes are closed', 'nothing else changes');
select t.as('admin@x.com');
select admin_fix_entry(t.eid('DEADTRX001'), 'Alpha 2', '{"q1": "Mirpur"}', 'bKash', '01755000001', 'DEADTRX001', '01711111111', 200, 0);
select t.ok((select x ->> 'team_name' from jsonb_array_elements(admin_data() -> 'entries') x where x ->> 'pay_trx' = 'DEADTRX001') = 'Alpha 2', 'the admin still can');
reset role; select t.days(1, -3, -2); set role authenticated;
select t.as('p6@x.com'); select resubmit_payment(t.eid('DEADTRX006'), 'bKash', '01755000001', 'DEADTRX066', '01711111111');
select t.ok(my_page() #>> '{entries,0,payment,status}' = 'pending', 'between the two it can');
select t.as('admin@x.com');
select t.ok(admin_backup() ->> 'schema' = '24' and admin_backup() #> '{tables,settings,0}' ? 'final_day' and admin_backup() #> '{tables,contests,0}' ? 'closes', 'the backup has the dates');
reset role;
select t.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^admin_|^(invite|leave_team|respond_invite|withdraw_invite|update_answers)$' and has_function_privilege('anon', p.oid, 'execute')), 'visitors can call none of it');
select t.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'or the inner functions');
select t.ok(not exists (select 1 from pg_proc p, regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '((?:\mupdate\s+app\.|\mdelete\s+from\s+app\.)[^;]*)', 'gi') m
  where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and m[1] !~* '\mwhere\M'), 'every update and delete in a function has a where, here too');
\o
