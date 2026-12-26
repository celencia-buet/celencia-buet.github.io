-- Tests for 22-contest-editor.sql. Runs after tests-pay.sql, on the database it leaves behind (people 70001 to 70012, contests p1 to p3).
\o /dev/null
\ir ../22-contest-editor.sql
\ir ../22-contest-editor.sql
reset role; select t.as(null);
delete from app.entries; delete from app.holds; delete from app.ambassadors;
update app.contests set seat_limit = null where id in ('p1', 'p2', 'p3');
update app.settings set registration_opens = null, registration_closes = null, answers_editable_until = now() + interval '1 day';
insert into app.contests (id, name, type, max_members, fee, open, tba, sort) values ('e1', 'Edit One', 'team', 3, 0, false, true, 95);
create function t.det(more jsonb default '{}') returns jsonb language sql as
  $$ select '{"name": "Edit One", "date": "29 January", "venue": "CE", "about": "x", "rules": ["One", " ", "Two"], "type": "team", "max_members": 3, "fee": 300, "seats": null,
     "fields": [{"id": "q1", "label": " Poster  title ", "required": true}, {"id": "q2", "label": "Socket?", "required": false, "options": ["Yes", "No", " Yes "]}]}'::jsonb || more $$;
create function t.reg(contest text, trx text, info jsonb, code text default '', team text default null) returns jsonb language plpgsql as $$
begin perform public.hold_registration(contest, team, '{}', info, code); return public.register_held(contest, team, '{}', info, 'bKash', '01755000001', trx, '01711111111'); end $$;
grant execute on function t.det(jsonb), t.reg(text, text, jsonb, text, text) to anon, authenticated;

set role anon;
select t.fails('select admin_save_contest(''e1'', t.det(), false)', 'permission denied', 'a visitor cannot edit a contest');
reset role; set role authenticated;
select t.as('p1@x.com');
select t.fails('select admin_save_contest(''e1'', t.det(), false)', 'do not have access', 'nor can a participant');
select t.fails('select admin_set_code_mode(''later'', null, ''Some words here'')', 'do not have access', 'or change what codes do');

-- a TBA contest
select t.as('admin@x.com');
select admin_save_contest('e1', t.det('{"fee": null, "fields": []}'), false);
reset role;
select t.ok((select tba and not open and fee = 0 and rules = '["One", "Two"]' from app.contests where id = 'e1'), 'a draft is saved and stays TBA');
set role authenticated;
select t.fails('select admin_save_contest(''e1'', t.det(''{"fee": null}''), true)', '10 or more', 'it needs a fee to come off TBA');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fee": 5}''), true)', '10 or more', 'and not a tiny one');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fee": "x"}''), true)', 'whole numbers', 'a fee is a number');
select t.fails('select admin_save_contest(''e1'', t.det(''{"name": "pay one"}''), true)', 'has this name', 'names differ');
select t.fails('select admin_save_contest(''e1'', t.det(''{"max_members": 1}''), true)', '2 to 20', 'a team has 2 or more');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fields": [{"id": "q1", "label": ""}]}''), true)', 'Write the question', 'a question has words');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fields": [{"id": "q1", "label": "A", "options": ["x", "x"]}]}''), true)', '2 to 40 choices', 'a list has two choices');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fields": [{"id": "q1", "label": "A"}, {"id": "q1", "label": "B"}]}''), true)', 'not understood', 'question ids are not used twice');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fields": [{"id": "Q 1", "label": "A"}]}''), true)', 'not understood', 'and are plain');
select t.fails('select admin_save_contest(''nope'', t.det(), true)', 'Unknown contest', 'only a real contest');
select admin_save_contest('e1', t.det(), true);
reset role;
select t.ok((select not tba and not open and fee = 300 and fields = '[{"id": "q1", "label": "Poster title", "required": true}, {"id": "q2", "label": "Socket?", "options": ["Yes", "No"], "required": false}]'
  from app.contests where id = 'e1'), 'saved, no longer TBA, not open yet');
set role authenticated;
select t.fails('select admin_set_contest_open(''e1'', true)', 'payment number', 'opening still needs a number');
select admin_set_number('e1', 'bKash', '01711111111', true), admin_set_contest_open('e1', true);

-- with people in it
select t.as('p1@x.com');
select t.reg('e1', 'EDITTRX001', '{"q1": "Bridges", "q2": "Yes"}', '', 'Team E');
select t.as('admin@x.com');
select t.fails('select admin_save_contest(''e1'', t.det(''{"type": "solo"}''), false)', 'People have registered', 'solo or team is locked');
select t.fails('select admin_save_contest(''e1'', t.det(''{"fields": []}''), false)', 'cannot be removed', 'an answered question cannot be removed');
reset role; insert into app.members select id, 'e1', 70002, 'accepted' from app.entries where contest_id = 'e1'; insert into app.members select id, 'e1', 70003, 'invited' from app.entries where contest_id = 'e1'; set role authenticated;
select t.fails('select admin_save_contest(''e1'', t.det(''{"max_members": 2}''), false)', 'already has 3', 'the largest team still fits');
select admin_save_contest('e1', t.det('{"fee": 400, "seats": 1, "fields": [{"id": "q1", "label": "Poster title", "required": true, "off": true}, {"id": "q2", "label": "Socket?", "options": ["Yes", "No"]}, {"id": "q3", "label": "Topic", "required": true}]}'), false);
reset role;
select t.ok((select c.open and not c.tba and c.fee = 400 and e.pay_amount = 300 and e.info ->> 'q1' = 'Bridges' from app.contests c join app.entries e on e.contest_id = c.id where c.id = 'e1'), 'a change leaves it open, and people already in keep their fee and answers');
set role authenticated;
select t.as('p1@x.com');
select t.fails(format('select update_answers(%s, ''{"q2": "No"}'')', (my_page() #>> '{entries,0,id}')), 'needed', 'a new question is asked when they edit');
select update_answers((my_page() #>> '{entries,0,id}')::int, '{"q1": "Changed", "q2": "No", "q3": "Water"}');
select t.ok(my_page() #> '{entries,0,info}' = '{"q1": "Bridges", "q2": "No", "q3": "Water"}', 'the answer to a question that is off is kept, and cannot be changed');
select t.as('p4@x.com');
select t.fails('select hold_registration(''e1'', ''Team F'', ''{}'', ''{"q3": "x"}'', '''')', 'seats', 'the seat limit counts at once');
select t.as('admin@x.com');
select admin_fix_entry((select (x ->> 'id')::int from jsonb_array_elements(admin_data() -> 'entries') x where x ->> 'pay_trx' = 'EDITTRX001'), 'Team E', '{"q2": "Yes", "q3": "Air"}', 'bKash', '01755000001', 'EDITTRX001', '01711111111', 300, 0);
select t.ok((select x -> 'info' from jsonb_array_elements(admin_data() -> 'entries') x where x ->> 'pay_trx' = 'EDITTRX001') = '{"q1": "Bridges", "q2": "Yes", "q3": "Air"}', 'and when the admin fixes the entry');
reset role; update app.truss_setup set contest = 'p2' where only_row; set role authenticated;
select t.fails('select admin_save_contest(''p2'', t.det(''{"name": "Pay Two", "type": "solo", "fields": []}''), false)', 'test queue is for teams', 'the truss contest stays a team contest');

-- codes: money back later
select admin_add_ambassador('CEL-70001', 1, 'AMB1');
select t.fails('select admin_set_code_mode(''now'', 0, null)', 'have not decided', 'money off now needs an amount');
select t.fails('select admin_set_code_mode(''later'', null, ''short'')', '10 to 200', 'money back later needs words');
select t.fails('select admin_set_code_mode(''x'', 5, ''Some words here'')', 'Choose', 'only the two ways');
select admin_set_code_mode('now', 100, null);
select t.as('p5@x.com'); select hold_registration('p1', null, '{}', '{}', 'AMB1');   -- told 100 off
select t.as('admin@x.com'); select admin_set_code_mode('later', null, 'We will  announce any money back.');
select t.ok(public_info() #>> '{settings,code_mode}' = 'later' and public_info() #>> '{settings,later_text}' = 'We will announce any money back.' and not public_info() -> 'settings' ? 'discount', 'the site knows the switch, not the amount');
select t.as('p5@x.com');
select t.ok(x ->> 'discount' = '100' and x ->> 'later' = '', 'someone in the middle of paying keeps the discount they were told') from check_code('p1', 'AMB1') x;
select t.ok(x ->> 'discount' = '100' and x ->> 'free' = 'false' and (x ->> 'seconds')::int <= 600, 'also when they go back and continue') from hold_registration('p1', null, '{}', '{}', 'AMB1') x;
select register_held('p1', null, '{}', '{}', 'bKash', '01755000001', 'EDITTRX002', '01711111111');
select t.ok(my_page() #>> '{entries,0,payment,amount}' = '400' and my_page() #>> '{entries,0,payment,later}' = 'false', 'and pay the lower fee');
select t.as('p6@x.com');
select t.ok(x ->> 'discount' = '0' and x -> 'left' = 'null' and x ->> 'later' like 'We will%', 'a new person is told, though the code''s one place is gone') from check_code('p1', 'amb1') x;
select t.ok(x ->> 'discount' = '0' and x ->> 'free' = 'true' and (x ->> 'seconds')::int > 80000 and x ->> 'later' like 'We will%', 'and has no time limit') from hold_registration('p1', null, '{}', '{}', 'AMB1') x;
select hold_registration('p3', null, '{}', '{}', 'AMB1');
select register_held('p1', null, '{}', '{}', 'bKash', '01755000001', 'EDITTRX003', '01711111111');
select t.ok(p ->> 'amount' = '500' and p ->> 'later' = 'true' and p ->> 'owed' = '0', 'they pay in full and are marked for later') from (select my_page() #> '{entries,0,payment}' p) x;
select register_held('p3', null, '{}', '{}', 'bKash', '01755000001', 'EDITTRX004', '01711111111');
select t.ok((select count(*) from jsonb_array_elements(my_page() -> 'entries') x where (x ->> 'has_token')::boolean) = 1, 'one code for each person, even with two registrations open at once');
select t.fails('select check_code(''e1'', ''AMB1'')', 'already used a code', 'and they are told so');
-- with a seat limit the time limit stays
reset role; update app.contests set seat_limit = 3 where id = 'p3'; set role authenticated;
select t.as('p7@x.com');
select t.ok(x ->> 'free' = 'false' and (x ->> 'seconds')::int <= 600 and x ->> 'later' like 'We will%', 'a contest with a seat limit keeps the 10 minutes') from hold_registration('p3', null, '{}', '{}', 'AMB1') x;
-- an unlimited hold keeps no seat, and a limit added meanwhile is checked at the end
select t.as('p8@x.com'); select hold_registration('p1', null, '{}', '{}', '');
reset role; update app.contests set seat_limit = 3 where id = 'p1'; set role authenticated;
select t.ok((select x ->> 'seats_taken' from jsonb_array_elements(public_info() -> 'contests') x where x ->> 'id' = 'p1') = '2', 'a hold without a time limit is not counted as a seat');
reset role; update app.contests set seat_limit = 2 where id = 'p1'; set role authenticated;
select t.fails('select register_held(''p1'', null, ''{}'', ''{}'', ''bKash'', ''01755000001'', ''EDITTRX005'', ''01711111111'')', 'last seat was taken', 'so a full contest is refused at the end');
reset role; update app.contests set seat_limit = null where id = 'p1'; set role authenticated;
-- switching back
select t.as('p9@x.com'); select hold_registration('p1', null, '{}', '{}', 'AMB1');
select t.as('admin@x.com'); select admin_set_code_mode('now', 50, null);
select t.ok(admin_numbers() ->> 'discount' = '50', 'back to money off now');
select t.as('p9@x.com');
reset role; select t.ok(app.discount_for('AMB1', 500) = 50, 'a code takes money off again'); set role authenticated;
select register_held('p1', null, '{}', '{}', 'bKash', '01755000001', 'EDITTRX006', '01711111111');
select t.ok(p ->> 'later' = 'true' and p ->> 'amount' = '500' and p ->> 'owed' = '0', 'someone told "later" stays that way') from (select my_page() #> '{entries,0,payment}' p) x;
select t.as('p10@x.com');
select t.fails('select check_code(''p1'', ''AMB1'')', 'All places', 'and places count again');
-- a rejected one that comes back keeps being marked
select t.as('admin@x.com');
select t.ok(admin_backup() ->> 'schema' = '22' and admin_backup() #>> '{tables,settings,0,code_mode}' = 'now', 'the backup has the switch');
select t.ok(admin_history(kind => 'site') -> 'changes' @> '[{"rows": [{"what": "contests"}]}]', 'edited contests are in the history');
reset role;
select t.ok(not has_function_privilege('anon', 'public.admin_save_contest(text, jsonb, boolean)', 'execute') and not has_function_privilege('anon', 'public.register_held(text, text, text[], jsonb, text, text, text, text)', 'execute'), 'visitors can call none of it');
select t.ok(not exists (select 1 from pg_proc p, regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '((?:\mupdate\s+app\.|\mdelete\s+from\s+app\.)[^;]*)', 'gi') m
  where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and m[1] !~* '\mwhere\M'), 'every update and delete in a function has a where, here too');
\o
