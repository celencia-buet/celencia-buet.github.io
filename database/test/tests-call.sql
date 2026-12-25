-- Tests for 18-ambassador-call.sql. Runs after tests.sql and uses its helpers.
\o /dev/null
reset role; select t.as(null);
insert into app.entries (contest_id, leader, pay_method, pay_sender, pay_trx, pay_amount)
  select 'cad', min(number), 'bKash', '+8801711000001', 'STILLHERE1', 200 from app.profiles;
update app.settings set registration_closes = '2027-01-31 23:59:59+06', answers_editable_until = '2027-02-05 23:59:59+06';
\ir ../18-ambassador-call.sql
-- tests.sql made its own contest called truss, and this file must not touch it
select t.ok((select count(*) from app.contests where tba and not open and id <> 'truss') = 7 and not (select tba from app.contests where id = 'truss'),
  'the real contests are in, as TBA, and an existing one is left as it was');
select t.ok(exists (select 1 from app.contests c where c.id = 'cad') and not exists (select 1 from app.contests c where c.about like '%Placeholder%'
  and not exists (select 1 from app.entries e where e.contest_id = c.id)), 'a made-up contest goes only when nobody is in it');
select t.ok((select registration_closes is null and answers_editable_until is null from app.settings), 'the made-up dates are cleared');
update app.contests set about = 'Edited' where id = 'tower';
\ir ../18-ambassador-call.sql
select t.ok((select about from app.contests where id = 'tower') = 'Edited', 'running it again keeps what was edited');
select t.fails('update app.contests set open = true where id = ''draft''', 'contests_tba_closed', 'a TBA contest can never be open');

create function t.window(opens interval, closes interval) returns void language sql as
  $$ update app.call_setup set opens_at = now() + opens, closes_at = now() + closes, published_at = null, form_url = null $$;
set role anon;
select t.ok(public_info() -> 'call' = 'null', 'without dates there is no call');
reset role; select t.window('-1 day', '1 day'); set role anon;
select t.ok(public_info() -> 'call' ->> 'published' = 'false' and public_info() -> 'call' ? 'opens' and not public_info() -> 'call' ? 'form_url',
  'visitors see the dates of the call, not its form');
select t.fails('select apply_ambassador(''1st'', ''I want to help'')', 'permission denied', 'a visitor cannot apply');
select t.fails('select my_call()', 'permission denied', 'or read an application');

reset role;
insert into app.profiles (number, email, name, phone, university, student_id, tshirt) values
  (90001, 'call1@x.com', 'Nusrat Jahan', '+8801799000001', 'Rajshahi University of Engineering & Technology (RUET)', 'C1', 'M'),
  (90002, 'call2@x.com', 'Nusrat Alam', '+8801799000002', 'Rajshahi University of Engineering & Technology (RUET)', 'C2', 'M'),
  (90003, 'call3@x.com', 'রাফিদ খান', '+8801799000003', 'Rajshahi University of Engineering & Technology (RUET)', 'C3', 'M'),
  (90004, 'call4@x.com', 'Imran Khan', '+8801799000004', 'Rajshahi University of Engineering & Technology (RUET)', 'C4', 'M');
select t.window('1 day', '2 days');
set role authenticated;
select t.as('nobody@x.com');
select t.ok(my_call() is null, 'someone without a profile has no application');
select t.fails('select apply_ambassador(''1st'', ''I want to help'')', 'Make your profile first', 'and needs a profile to apply');
select t.as('call1@x.com');
select t.fails('select apply_ambassador(''1st'', ''I want to help'')', 'not opened', 'nobody applies before the first day');
reset role; select t.window('-1 day', '1 day'); update app.call_setup set form_url = 'https://docs.google.com/forms/d/e/x/viewform?entry.1=CELID'; set role authenticated;
select t.fails('select apply_ambassador(''9th'', ''I want to help'')', 'Choose your year', 'the year must be on the list');
select t.fails('select apply_ambassador(''1st'', ''Hi'')', 'sentence', 'a reason is needed');
select t.fails('select apply_ambassador(''1st'', repeat(''a'', 601))', '600', 'but not a long one');
select apply_ambassador('1st', 'I want to help');
select apply_ambassador('2nd', 'I want to help more');
select t.ok(my_call() ->> 'year' = '2nd' and my_call() ->> 'form_url' like '%CELID', 'applying again changes the application, and the form link shows');
select t.as('call2@x.com'); select apply_ambassador('3rd', 'I know every batch');
select t.as('call3@x.com'); select apply_ambassador('Masters', 'I know every batch');
select t.as('call4@x.com'); select apply_ambassador('4th', 'I know every batch');
select t.fails('select admin_applications()', 'do not have access', 'an applicant cannot read the others');
select t.fails('select admin_choose(''CEL-90004'', ''yes'')', 'do not have access', 'or choose');
select t.fails('select admin_publish_call(5)', 'do not have access', 'or publish');
select t.fails('select admin_set_call(''{}'')', 'do not have access', 'or change the call');
select t.fails('select admin_set_form(''draft'', '''')', 'do not have access', 'or a form');
select t.fails('select admin_forms()', 'do not have access', 'or read the form links');

select t.as('admin@x.com');
select t.ok(jsonb_array_length(admin_applications() -> 'list') = 4, 'the admin sees everyone who applied');
select admin_choose('CEL-90001', 'yes'), admin_choose('CEL-90002', 'yes'), admin_choose('CEL-90003', 'yes'), admin_choose('CEL-90004', 'no');
select t.fails('select admin_choose(''CEL-90001'', ''maybe'')', 'Choose selected', 'a choice is yes, no or empty');
select t.fails('select admin_publish_call(50)', 'still open', 'results wait until the call closes');
select t.as('call1@x.com');
select t.ok(my_call() -> 'result' = 'null', 'an applicant does not see the choice before that');
reset role; update app.call_setup set closes_at = now() - interval '1 minute'; set role authenticated;
select t.ok(my_call() -> 'form_url' = 'null', 'the form link goes away when the call closes');
select t.fails('select apply_ambassador(''1st'', ''I want to help'')', 'closed', 'and so does applying');
select t.as('admin@x.com');
select t.fails('select admin_publish_call(0)', 'how many places', 'each code needs places');
select t.ok(admin_publish_call(50) = 3, 'publishing says how many were selected');
select t.fails('select admin_publish_call(50)', 'already published', 'and happens once');
select t.fails('select admin_choose(''CEL-90004'', ''yes'')', 'are published', 'choices are fixed after that');
select t.fails('select admin_set_call(''{"closes": "2027-03-01"}'')', 'are published', 'and so are the dates');
reset role;
select t.ok((select array_agg(code order by profile) from app.ambassadors where profile in (90001, 90002)) = '{NUSRAT-RUET,NUSRAT-RUET2}', 'codes are made from name and university, never twice the same');
select t.ok((select length(code) = 5 and token_limit = 50 from app.ambassadors where profile = 90003), 'a name in Bangla gets a random code');
set role authenticated;
select t.as('call1@x.com'); select t.ok(my_call() ->> 'result' = 'yes', 'a selected person sees it');
select t.as('call4@x.com'); select t.ok(my_call() ->> 'result' = 'no', 'and so does someone who was not');
select t.as('admin@x.com'); select admin_add_ambassador('CEL-90004', 20, '');
select t.as('call4@x.com'); select t.ok(my_call() ->> 'result' = 'yes', 'someone given a code later is an ambassador too');

select t.as('admin@x.com');
select t.fails('select admin_set_contest_open(''draft'', true)', 'still TBA', 'the admin cannot open a TBA contest');
select t.fails('select admin_set_form(''draft'', ''https://example.com/CELID'')', 'not a Google Forms', 'only a Google Form link is taken');
select t.fails('select admin_set_form(''draft'', ''https://docs.google.com/forms/d/e/x/viewform'')', 'CELID is missing', 'and it must have CELID');
select admin_set_form('draft', ' https://docs.google.com/forms/d/e/x/viewform?entry.1=CELID ');
select t.ok(admin_forms() ->> 'draft' = 'https://docs.google.com/forms/d/e/x/viewform?entry.1=CELID', 'a good link is saved');
select admin_set_form('draft', '');
select t.ok(not admin_forms() ? 'draft', 'an empty one takes it away');
select t.ok(admin_history('CEL-90001') -> 'changes' @> '[{"rows": [{"what": "applications"}]}]', 'a person''s history has the application');
select t.ok(admin_history(kind => 'people') -> 'people' ? '90001', 'with the name behind it');
reset role;
\o
