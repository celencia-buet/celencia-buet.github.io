\set ON_ERROR_STOP on
\o /dev/null
create schema t;
grant usage on schema t to anon, authenticated;
create function t.as(email text, provider text default 'google') returns void language sql as
  $$ select set_config('request.jwt.claims', case when email is null then '' else
       json_build_object('email', email, 'app_metadata', json_build_object('providers', json_build_array(provider)))::text end, false) $$;
create function t.ok(cond boolean, what text) returns void language plpgsql as
  $$ begin if cond is not true then raise exception 'FAIL %', what; end if; raise notice 'ok   %', what; end $$;
create function t.fails(q text, expect text, what text) returns void language plpgsql as $$
declare msg text;
begin
  begin execute q; exception when others then msg := sqlerrm; end;
  if msg is null then raise exception 'FAIL % (it was allowed)', what; end if;
  if msg not ilike '%' || expect || '%' then raise exception 'FAIL % (got: %)', what, msg; end if;
  raise notice 'ok   %', what;
end $$;

insert into app.staff (email, role) values ('admin@x.com', 'admin');

-- IDs are random 5 digit numbers. The rest of this file swaps in counting numbers, so it can name them.
select t.ok((select bool_and(n between 10000 and 99999) and count(distinct n) > 150
  from (select app.new_number() as n from generate_series(1, 200)) x), 'new IDs are random 5 digit numbers');
create sequence t.ids;
create or replace function app.new_number() returns int language sql as $$ select nextval('t.ids')::int $$;

-- only the intended functions are open to the website
select t.ok((select string_agg(proname, ',' order by proname) from pg_proc
  where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute')) = 'public_info,report_error,truss_board',
  'visitors can run public_info and the big screen, report an error, and nothing else');
select t.ok((select count(*) from pg_proc where pronamespace = 'public'::regnamespace
  and has_function_privilege('authenticated', oid, 'execute')) = 69, 'signed-in people get exactly the 69 website functions');

-- not signed in
set role anon; select t.as(null);
select t.ok(jsonb_array_length(public_info() -> 'contests') = 6, 'visitor sees the contest list');
select t.fails('select my_page()', 'permission denied', 'visitor cannot call participant functions');
select t.fails('select admin_data()', 'permission denied', 'visitor cannot call admin functions');
select t.fails('select * from app.profiles', 'permission denied', 'visitor cannot read tables');
reset role; set role authenticated;

-- profiles and duplicates
select t.as('a@x.com');
select t.ok(create_profile('Arif  Hasan', '01711-000001', 'BUET', '21 00-001', 'M') = 'CEL-0001', 'first profile gets CEL-0001');
select t.ok(my_page() -> 'profile' ->> 'phone' = '+8801711000001' and my_page() -> 'profile' ->> 'student_id' = '2100001', 'values are cleaned');
select t.fails($q$select create_profile('Arif Two','01711000002','BUET','2100002','M')$q$, 'already has a profile', 'one profile per email');
select t.as('b@x.com');
select t.fails($q$select create_profile('Nadia','+8801711000001','BUET','2100002','S')$q$, 'phone number is already', 'one profile per phone');
select t.fails($q$select create_profile('Nadia','০১৭১১০০০০০১','BUET','2100002','S')$q$, 'phone number is already', 'Bangla digits are the same number');
select t.fails($q$select create_profile('Nadia','01711000002','BUET','2100001','S')$q$, 'student ID', 'one profile per student ID');
select t.fails($q$select create_profile('Nadia','01711000002','XYZ','1','S')$q$, 'full name of your university', 'a new university needs its full name');
select create_profile('Nadia Karim', '01711000002', 'BUET', '2100002', 'S');
select t.as('c@x.com'); select create_profile('Sakib Rahman', '01711000003', 'RUET', '3', 'L');
select t.as('d@x.com'); select create_profile('Mitu Das', '01711000004', 'SUST', '4', 'XL');
select t.as('e@x.com', 'email');
select t.fails($q$select create_profile('No Google','01711000009','SUST','9','L')$q$, 'Sign in with Google', 'only Google sign-in is accepted');

-- registering
select t.as('a@x.com');
select t.fails($q$select register('solo',null,null,'{}','bKash','01711000001','TRX00000001')$q$, 'needed for this contest', 'required answer is enforced');
select register('solo', null, null, '{"year":"2nd","junk":"x"}', 'bKash', '01711000001', 'trx0000 0001');
select t.ok(my_page() #>> '{entries,0,payment,trx_id}' = 'TRX00000001' and not (my_page() #> '{entries,0,info}') ? 'junk', 'solo entry saved, unknown answers dropped');
select t.fails($q$select register('solo',null,null,'{"year":"2nd"}','bKash','01711000001','TRX00000002')$q$, 'already registered', 'one entry per contest');
select t.fails($q$select register('quiz',null,null,'{}','bKash','01711000001','TRX00000001')$q$, 'already been submitted', 'transaction ID used once');
select register('team', 'Null Pointers', array['cel-0002', '3'], '{}', 'Nagad', '01711000001', 'TRX00000003');
select t.ok(my_page() #>> '{entries,1,members,1,name}' is null, 'name is hidden until the invite is accepted');
select t.fails($q$select invite(2,'4')$q$, 'full', 'team size limit');
select t.as('b@x.com');
select t.ok(my_page() #>> '{entries,0,my_status}' = 'invited' and my_page() #> '{entries,0,payment,trx_id}' is null, 'teammate sees the invite, not the payment details');
select respond_invite(2, true);
select t.fails($q$select invite(2,'4')$q$, 'Only the person who registered', 'teammate cannot invite');
select t.fails($q$select update_answers(2,'{}')$q$, 'Only the person who registered', 'teammate cannot edit answers');
select t.as('d@x.com');
select t.fails($q$select respond_invite(2,true)$q$, 'no longer open', 'uninvited person cannot join');
select t.fails($q$select register('team','null pointers',null,'{}','bKash','01711000004','TRX00000004')$q$, 'already has this name', 'team names are unique');
select t.as('a@x.com');
select update_answers(1, '{"year":"3rd"}');
select t.ok(my_page() #>> '{entries,0,info,year}' = '3rd', 'answers can be edited before the cutoff');

-- participants have no organiser rights
select t.ok(my_role() is null, 'participant has no role');
select t.fails('select payment_queue()', 'do not have access', 'participant cannot see payments');
select t.fails($q$select set_payment_status(1,'verified')$q$, 'do not have access', 'participant cannot confirm a payment');
select t.fails('select admin_data()', 'do not have access', 'participant cannot export');
select t.fails($q$select add_staff('a@x.com','admin')$q$, 'do not have access', 'participant cannot make themselves admin');
select t.fails($q$select app.save_profile(null,'z@x.com','Zed','01711000008','BUET','8','M')$q$, 'permission denied', 'internal functions are closed');
select t.fails($q$update app.entries set pay_status = 'verified'$q$, 'permission denied', 'tables cannot be written directly');

-- payment checker
select t.as('admin@x.com'); select add_staff(' Money@X.com ', 'payments');
select t.as('money@x.com');
select t.ok(jsonb_array_length(payment_queue()) = 2, 'checker sees the payments');
select set_payment_status(1, 'verified');
select set_payment_status(2, 'rejected');
select t.fails($q$select set_payment_status(1,'rejected')$q$, 'already checked', 'checker cannot change a decision');
select t.fails($q$select set_payment_status(2,'pending')$q$, 'already checked', 'checker cannot undo');
select t.fails('select admin_data()', 'do not have access', 'checker cannot see participants');
select t.fails('select * from audit_list()', 'do not have access', 'checker cannot read history');
select t.fails($q$select admin_delete_entry(1)$q$, 'do not have access', 'checker cannot delete');
select t.fails($q$select add_staff('friend@x.com','payments')$q$, 'do not have access', 'checker cannot add people');

-- rejected payment
select t.as('a@x.com');
select t.fails($q$select cancel_rejected(1)$q$, 'only after a rejected', 'confirmed entry cannot be cancelled');
select resubmit_payment(2, 'bKash', '01711000001', 'TRX00000009');
select t.ok(my_page() #>> '{entries,1,payment,status}' = 'pending', 'rejected payment can be resubmitted');

-- admin
select t.as('admin@x.com');
select t.ok(jsonb_array_length(admin_data() -> 'profiles') = 4 and jsonb_array_length(admin_data() -> 'entries') = 2, 'admin gets everything');
select set_payment_status(1, 'pending');
select t.fails($q$select remove_staff('admin@x.com')$q$, 'your own admin access', 'admin cannot lock themselves out');
select t.fails($q$select add_staff('admin@x.com','payments')$q$, 'your own admin access', 'admin cannot demote themselves');
select t.fails($q$select admin_save_profile('2','a@x.com','Nadia Karim','01711000002','BUET','2100002','S')$q$, 'already has a profile', 'admin edits keep duplicate rules');
select admin_save_profile('2', 'b@x.com', 'Nadia Karim', '01711000002', 'BUET', '2100022', 'S');
select t.fails($q$select admin_remove_member(2,'1')$q$, 'leader', 'leader cannot be removed');
select admin_add_member(2, '3');
select t.fails($q$select admin_add_member(2,'4')$q$, 'full', 'admin cannot overfill a team');
select admin_set_leader(2, '2');
select admin_remove_member(2, '1');
select t.fails($q$select admin_delete_profile('2')$q$, 'in an entry', 'profile in an entry cannot be deleted');
select admin_move_entry(2, 'showcase');
select t.ok((select x ->> 'contest' from jsonb_array_elements(payment_queue()) x where x ->> 'entry' = '2') = 'Project Showcase', 'entry moves with its members');
select admin_update_entry(2, 'New Name', '{}', 'bKash', '01711000001', 'TRX00000009');
select admin_delete_entry(2);
select admin_delete_profile('4');
select t.ok((select count(*) from audit_list() where who = 'money@x.com' and what = 'entries') = 2, 'history shows who checked payments');
select remove_staff('money@x.com');
select t.as('money@x.com');
select t.fails('select payment_queue()', 'do not have access', 'removed checker loses access at once');

-- limits (changed by the owner, as in the table editor)
reset role;
update app.contests set seat_limit = 1 where id = 'quiz';
update app.contests set min_members = 2 where id = 'poster';
set role authenticated;
select t.as('a@x.com'); select register('quiz', null, null, '{}', 'bKash', '01711000001', 'TRX00000010');
select t.fails($q$select register('poster','Solo Team',null,'{"title":"T"}','bKash','01711000001','TRX00000011')$q$, 'at least 2', 'minimum team size');
select t.as('b@x.com');
select t.fails($q$select register('quiz',null,null,'{}','bKash','01711000002','TRX00000012')$q$, 'seats', 'seat limit');
reset role; update app.settings set registration_closes = now() - interval '1 day', answers_editable_until = now() - interval '1 day'; set role authenticated;
select t.fails($q$select register('cad',null,null,'{"software":"Other"}','bKash','01711000002','TRX00000013')$q$, 'closed', 'registration closes');
select t.as('a@x.com');
select t.fails($q$select update_answers(1,'{"year":"1st"}')$q$, 'time to change', 'answer editing closes');

-- reference codes
reset role; update app.contests set seat_limit = null, open = true where id = 'quiz';
update app.settings set registration_opens = null, registration_closes = null;
set role authenticated;
select t.as('z@x.com'); select create_profile('Zara Code', '01711000099', 'SUST', 'Z99', 'M');
reset role; insert into app.ambassadors (code, profile, token_limit) select 'AMB07', number, 5 from app.profiles where email = 'a@x.com';
set role authenticated;
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01711000099','TRXREF00001','bad code!')$q$, '20 letters', 'a bad reference code is refused');
select t.ok(jsonb_array_length(my_page() -> 'entries') = 0, 'and nothing is registered');
select register_with_code('quiz', null, null, '{}', 'bKash', '01711000099', 'TRXREF00001', ' amb 07 ');
select t.ok(my_page() #>> '{entries,0,ref_code}' = 'AMB07', 'reference code is cleaned and saved');
select t.fails($q$select admin_update_entry_with_code(1,null,'{}','bKash','01711000099','TRXREF00002','X')$q$, 'do not have access', 'participants cannot change codes afterwards');
select t.as('admin@x.com');
select t.ok((select e ->> 'ref_code' from jsonb_array_elements(admin_data() -> 'entries') e where e ->> 'pay_trx' = 'TRXREF00001') = 'AMB07', 'admin sees the code');

-- submission form links
reset role;
insert into app.submissions (contest_id, form_url) values ('quiz', 'https://forms.example/CELID');
set role anon; select t.as(null);
select t.ok(position('forms.example' in public_info()::text) = 0, 'visitors never see form links');
reset role; set role authenticated; select t.as('z@x.com');
select t.ok(my_page() #>> '{entries,0,submit_url}' is null, 'no form link before the payment is confirmed');
reset role; update app.entries set pay_status = 'verified' where pay_trx = 'TRXREF00001';
set role authenticated; select t.as('z@x.com');
select t.ok(my_page() #>> '{entries,0,submit_url}' = 'https://forms.example/CELID', 'confirmed leader gets the form link');
select t.fails('select * from app.submissions', 'permission denied', 'participants cannot read the link table');

-- universities: not listed, approval queue
reset role; set role anon; select t.as(null);
select t.ok(jsonb_array_length(public_info()->'universities') >= 170, 'the full list is there');
reset role; set role authenticated;
select t.as('n1@x.com'); select create_profile('New One','01811000001','  hill  tracts test university ','77','M');
select t.as('n2@x.com'); select create_profile('New Two','01811000002','Hill Tracts Test University','78','M');
select t.as('n3@x.com'); select create_profile('New Three','01811000003','buet','990001','M');
select t.ok(my_page() #>> '{profile,university}' = 'Bangladesh University of Engineering & Technology (BUET)', 'a short form finds the listed name');
select t.as('n4@x.com'); select create_profile('New Four','01811000004','North South University','990002','M');
select t.ok(my_page() #>> '{profile,university}' = 'North South University (NSU)', 'a name without its short form finds the listed one');
select t.ok(position('tracts' in lower(public_info()::text)) = 0, 'a new name is not shown to others');
select t.fails('select admin_new_universities()', 'do not have access', 'participants cannot see the queue');
reset role;
select t.ok((select count(*) from app.universities where not approved) = 1, 'two spellings of one new name make one queue item');
set role authenticated; select t.as('admin@x.com');
select t.ok(admin_new_universities() #>> '{0,people}' = '2', 'the queue counts people');
select t.fails($q$select admin_approve_university('hill tracts test university', 'north south university (nsu)')$q$, 'already exists', 'cannot approve a second copy');
select admin_approve_university('hill tracts test university', 'Hill Tracts Test University');
select t.ok(position('Hill Tracts Test University' in public_info()::text) > 0, 'an approved name is listed');
select t.fails($q$select admin_merge_university('Hill Tracts Test University', 'Khulna University (KU)')$q$, 'no longer waiting', 'only waiting names are merged');
select t.as('n5@x.com'); select create_profile('New Five','01811000005','Dhaka Tecnology Instutute','990001','M');
select t.as('admin@x.com');
select t.fails($q$select admin_merge_university('Dhaka Tecnology Instutute', 'Bangladesh University of Engineering & Technology (BUET)')$q$, 'same student ID', 'merge stops at a likely double');
select t.fails($q$select admin_merge_university('Dhaka Tecnology Instutute', '')$q$, 'Choose which', 'a used name cannot just be removed');
select admin_merge_university('Dhaka Tecnology Instutute', 'Khulna University (KU)');
reset role;
select t.ok((select university from app.profiles where email = 'n5@x.com') = 'Khulna University (KU)', 'merge moves the people');
select t.ok(not exists (select 1 from app.universities where name = 'Dhaka Tecnology Instutute'), 'and removes the wrong name');

-- campus ambassadors
reset role; update app.contests set seat_limit = null, open = true;
create temp table ids as select email, app.code(number) as code from app.profiles;
grant select on ids to authenticated;
set role authenticated;
select t.as('n1@x.com');
select t.fails('select admin_ambassadors()', 'do not have access', 'participants cannot see ambassadors');
select t.as('admin@x.com');
select t.ok(admin_add_ambassador((select code from ids where email = 'n1@x.com'), 2, 'duet50') = 'DUET50', 'a chosen code is cleaned');
select t.ok(admin_add_ambassador((select code from ids where email = 'n5@x.com'), 1, '') ~ '^[A-HJ-NP-Z2-9]{5}$', 'a code is made when none is chosen');
select t.fails(format('select admin_add_ambassador(%L, 2, %L)', (select code from ids where email = 'n1@x.com'), ''), 'already has a code', 'one code per person');
select t.as('n1@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXAMB00001','duet50')$q$, 'your own code', 'own code is refused');
select t.as('n2@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXAMB00002','nosuch')$q$, 'does not exist', 'an unknown code is refused');
select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXAMB00002','duet50');
select register_with_code('solo',null,null,'{"year":"1st"}','bKash','01811000002','TRXAMB00003','duet50');
select t.ok(my_page() ->> 'ambassador' is null and my_page() #>> '{entries,0,has_token}' = 'true', 'the participant sees the money back place');
select t.as('n3@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXAMB00004','duet50')$q$, 'All places', 'a full code is refused');
select t.ok(jsonb_array_length(my_page() -> 'entries') = 0, 'and nothing is registered');
select t.as('n1@x.com');
select t.ok(my_page() #>> '{ambassador,used}' = '2' and my_page() #>> '{ambassador,limit}' = '2', 'the ambassador sees the counter');
select t.ok(position('TRXAMB' in my_page()::text) = 0, 'and not who used it');
select t.as('admin@x.com');
select set_payment_status((select (e ->> 'id')::int from jsonb_array_elements(admin_data() -> 'entries') e where e ->> 'pay_trx' = 'TRXAMB00002'), 'rejected');
select t.as('n3@x.com'); select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXAMB00004','duet50');
reset role;
select t.ok(not (select has_token from app.entries where pay_trx = 'TRXAMB00002') and (select has_token from app.entries where pay_trx = 'TRXAMB00004'), 'a rejected payment frees its place');
set role authenticated; select t.as('admin@x.com');
select set_payment_status((select (e ->> 'id')::int from jsonb_array_elements(admin_data() -> 'entries') e where e ->> 'pay_trx' = 'TRXAMB00002'), 'pending');
reset role;
select t.ok(not (select has_token from app.entries where pay_trx = 'TRXAMB00002'), 'brought back after the places are gone: no place, no error');
update app.settings set token_per = 'person';
select t.ok(app.tokens_used('DUET50', null) = 2, 'per person counts people');
set role authenticated; select t.as('n2@x.com'); select register_with_code('cad',null,null,'{"software":"Other"}','bKash','01811000002','TRXAMB00005','duet50');
reset role;
select t.ok((select has_token from app.entries where pay_trx = 'TRXAMB00005') and app.tokens_used('DUET50', null) = 2, 'per person: the same person uses no extra place');
update app.settings set token_per = 'entry';
set role authenticated; select t.as('admin@x.com');
select t.ok((select a ->> 'used' from jsonb_array_elements(admin_ambassadors()) a where a ->> 'code' = 'DUET50') = '3', 'switching back recounts');
select admin_update_ambassador('DUET50', 10, false);
select t.as('n4@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXAMB00006','duet50')$q$, 'switched off', 'a switched off code is refused');
select t.as('admin@x.com');
select t.fails($q$select admin_remove_ambassador('DUET50')$q$, 'Switch it off', 'a used code cannot be removed');
select t.fails(format('select admin_delete_profile(%L)', (select code from ids where email = 'n5@x.com')), 'Remove the code first', 'an ambassador profile is not deleted by mistake');
select admin_remove_ambassador((select a ->> 'code' from jsonb_array_elements(admin_ambassadors()) a where a ->> 'code' <> 'DUET50' and a ->> 'code' <> 'AMB07'));
select t.ok(jsonb_array_length(admin_ambassadors()) = 2, 'an unused code can be removed');

-- club codes (9-clubs.sql)
reset role; delete from app.entries;
set role authenticated; select t.as('admin@x.com');
select t.fails(format('select admin_add_ambassador(%L, null, %L)', (select code from ids where email = 'n4@x.com'), ''), 'how many places', 'an ambassador code needs a limit');
select t.fails(format('select admin_add_ambassador(%L, null, %L, %L, %L)', (select code from ids where email = 'n5@x.com'), '', 'club', ' '), 'club and university', 'a club code needs the club name');
select t.fails(format('select admin_add_ambassador(%L, 5, %L, %L, %L)', (select code from ids where email = 'n1@x.com'), '', 'club', 'ACI, KUET'), 'already has a code', 'one code per person, ambassador or club');
select t.ok(admin_add_ambassador((select code from ids where email = 'n5@x.com'), null, 'asce-r', 'club', ' ASCE, RUET ') = 'ASCE-R', 'a club code with no limit');
select t.ok((select a ->> 'kind' = 'club' and a ->> 'club' = 'ASCE, RUET' and a ->> 'limit' is null from jsonb_array_elements(admin_ambassadors()) a where a ->> 'code' = 'ASCE-R'), 'the list says it is a club code');
select t.ok((select a ->> 'kind' = 'amb' from jsonb_array_elements(admin_ambassadors()) a where a ->> 'code' = 'AMB07'), 'old codes stay ambassador codes');
select t.as('n5@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0000','asce-r')$q$, 'your own code', 'a president cannot use the club code');
select t.as('n1@x.com'); select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0001','asce-r');
select t.as('n2@x.com'); select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0002','asce-r');
select t.as('n3@x.com'); select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0003','asce-r');
select t.as('n5@x.com');
select t.ok(my_page() #>> '{ambassador,kind}' = 'club' and my_page() #>> '{ambassador,used}' = '3' and my_page() #>> '{ambassador,limit}' is null, 'the president sees the counter');
select t.as('admin@x.com');
select admin_update_ambassador('ASCE-R', 3, true);
select t.as('n4@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0004','asce-r')$q$, 'All places', 'a club limit holds');
select t.as('admin@x.com');
select admin_update_ambassador('ASCE-R', null, true);
select t.fails($q$select admin_update_ambassador('AMB07', null, true)$q$, 'Enter a number', 'an ambassador limit cannot be removed');
select t.fails($q$select admin_remove_ambassador('ASCE-R')$q$, 'Switch it off', 'a used club code cannot be removed');

-- closing and reopening a contest
select t.as('n4@x.com');
select t.fails($q$select admin_set_contest_open('quiz', false)$q$, 'do not have access', 'participants cannot close contests');
select t.as('admin@x.com');
select admin_set_contest_open('quiz', false);
select t.fails($q$select admin_set_contest_open('nothing', false)$q$, 'Unknown contest', 'an unknown contest is refused');
select t.as('n4@x.com');
select t.fails($q$select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0004','asce-r')$q$, 'not open', 'a closed contest takes no registrations');
select t.as('admin@x.com');
select admin_set_contest_open('quiz', true);
select t.as('n4@x.com'); select register_with_code('quiz',null,null,'{}','bKash','01811000002','TRXCLUB0004','asce-r');
reset role;
select t.ok((select count(*) from app.entries where ref_code = 'ASCE-R' and has_token) = 4, 'a reopened contest takes them again');

-- only the admin can take a backup
set role authenticated;
select t.as('a@x.com');
select t.fails('select admin_backup()', 'do not have access', 'participants cannot take a backup');
select t.fails('select admin_last_backup()', 'do not have access', 'or see when one was taken');
select t.fails('select * from app.backups', 'permission denied', 'or read the backup times');
reset role; set role anon; select t.as(null);
select t.fails('select admin_backup()', 'permission denied', 'visitors cannot take a backup');
reset role;
select t.ok((select event_name from app.settings) = 'CELENCIA 2.0', 'the event name is spelled CELENCIA');

-- the notice board (database/test/old-notices.sql put two one-line notices in before 13-notice-details.sql ran)
reset role; set role anon; select t.as(null);
select t.ok(jsonb_array_length(public_info() -> 'notices') = 2, 'notices written before the heading existed are kept');
select t.ok((select count(*) from jsonb_array_elements(public_info() -> 'notices') n where n ->> 'heading' = 'Short one' and n ->> 'body' = '' and n ->> 'text' = 'Short one') = 1, 'a short old notice becomes a heading with no details');
select t.ok((select count(*) from jsonb_array_elements(public_info() -> 'notices') n where length(n ->> 'heading') = 80 and n ->> 'heading' like '%...' and length(n ->> 'body') = 150) = 1, 'a long old notice gets a cut heading and keeps its full text as details');
reset role;
alter table app.notices disable trigger user; delete from app.notices; alter table app.notices enable trigger user;
set role anon; select t.as(null);
select t.ok(jsonb_array_length(public_info() -> 'notices') = 0, 'a visitor sees an empty notice board once they are cleared');
select t.fails($q$select admin_add_notice('Hello', '', false)$q$, 'permission denied', 'visitors cannot post a notice');
reset role; set role authenticated; select t.as('a@x.com');
select t.fails($q$select admin_add_notice('Hello', '', false)$q$, 'do not have access', 'participants cannot post a notice');
select t.fails($q$select admin_remove_notice(1)$q$, 'do not have access', 'or remove one');
select t.as('admin@x.com');
select admin_add_notice('  Rulebooks are out  ', E'Read them at https://example.com/rules.  \r\n\r\n\r\n\r\nThanks  ', false);
select admin_add_notice('Registration closes tonight', null, true);
select t.fails($q$select admin_add_notice('   ', 'Details', false)$q$, 'Write a heading', 'a notice with no heading is refused');
select t.fails($q$select admin_add_notice(repeat('x', 81), '', false)$q$, 'Write a heading', 'a heading over 80 characters is refused');
select t.fails($q$select admin_add_notice('Hello', repeat('x', 601), false)$q$, 'Details can be up to 600', 'details over 600 characters are refused');
select admin_add_notice(repeat('x', 80), repeat('y', 600), false);
reset role; set role anon; select t.as(null);
select t.ok(jsonb_array_length(public_info() -> 'notices') = 3, 'a visitor sees all three notices');
select t.ok(public_info() -> 'notices' -> 0 ->> 'heading' = repeat('x', 80) and length(public_info() -> 'notices' -> 0 ->> 'body') = 600, 'the longest allowed heading and details are kept');
select t.ok(public_info() -> 'notices' -> 1 ->> 'heading' = 'Registration closes tonight' and (public_info() -> 'notices' -> 1 ->> 'important')::boolean and public_info() -> 'notices' -> 1 ->> 'body' = '', 'important keeps its flag, and no details is an empty string');
select t.ok(public_info() -> 'notices' -> 2 ->> 'heading' = 'Rulebooks are out' and public_info() -> 'notices' -> 2 ->> 'text' = 'Rulebooks are out', 'the heading is trimmed, and the older page still gets text');
select t.ok(public_info() -> 'notices' -> 2 ->> 'body' = E'Read them at https://example.com/rules.\n\nThanks', 'details keep line breaks, drop runs of blank lines and trailing spaces');
reset role; set role authenticated; select t.as('admin@x.com');
select admin_remove_notice((public_info() -> 'notices' -> 0 ->> 'id')::int);
select admin_remove_notice((public_info() -> 'notices' -> 0 ->> 'id')::int);
select t.fails($q$select admin_remove_notice(99999)$q$, 'already gone', 'removing a missing notice says so');
reset role;
select t.ok((select count(*) from app.notices) = 1, 'the admin can remove a notice');
select t.ok((select count(*) from app.audit_log where what = 'notices') = 7, 'history shows notices migrated, added and removed');

-- event day receiving (14-receiving.sql)
reset role; set role authenticated;
select t.as('admin@x.com');
select add_staff('v1@x.com', 'volunteer'); select add_staff('v2@x.com', 'volunteer'); select add_staff('desk@x.com', 'helpdesk');
reset role;
update app.entries set pay_status = 'verified';
set role authenticated; select t.as('late@x.com'); select create_profile('Late Comer', '01799000000', 'BUET', '999999', 'M');
reset role;
create table t.who as
  select (select app.code(number) from app.profiles p where app.paid(number) = 'yes' order by number limit 1) as a,
         (select app.code(number) from app.profiles p where app.paid(number) = 'yes' order by number offset 1 limit 1) as b,
         (select app.code(number) from app.profiles p where app.paid(number) = 'yes' order by number offset 2 limit 1) as c,
         (select app.code(number) from app.profiles p where app.paid(number) <> 'yes' order by number limit 1) as unpaid;
grant select on t.who to authenticated;
select t.ok((select a is not null and b is not null and c is not null and unpaid is not null from t.who), 'there are people to try receiving with');

set role anon; select t.as(null);
select t.fails('select kit_list()', 'permission denied', 'visitors cannot read the receiving list');
reset role; set role authenticated; select t.as('a@x.com');
select t.fails('select kit_list()', 'do not have access', 'participants cannot read the receiving list');
select t.fails($q$select give_kit((select a from t.who), 1)$q$, 'do not have access', 'or give a kit');
select t.fails($q$select admin_set_receiving('{"qr":true}')$q$, 'do not have access', 'or change the settings');
select t.as('money@x.com');
select t.fails('select kit_list()', 'do not have access', 'a payment checker cannot receive people');

select t.as('v1@x.com');
select t.ok(jsonb_array_length(kit_list() -> 'people') > 3 and kit_list() ->> 'role' = 'volunteer', 'a volunteer gets the list');
select t.ok((select bool_and(not p ?| array['phone', 'email', 'student_id']) from jsonb_array_elements(kit_list() -> 'people') p), 'the list has no phone, email or student ID');
select t.fails($q$select admin_data()$q$, 'do not have access', 'a volunteer cannot see the organiser data');
select t.fails($q$select payment_queue()$q$, 'do not have access', 'or the payments');
select t.fails($q$select admin_set_receiving('{"closed":true}')$q$, 'do not have access', 'or close the stations');
select t.ok(give_kit((select unpaid from t.who), 1) ->> 'why' = 'unpaid', 'nobody unpaid gets a kit');
select t.ok(give_kit('CEL-999999', 1) ->> 'why' = 'unknown', 'an unknown ID is refused');
select t.fails($q$select give_kit((select a from t.who), 99)$q$, 'Choose your station', 'a station that does not exist is refused');
select t.fails($q$select give_kit((select a from t.who), 0)$q$, 'Only the help desk', 'a volunteer cannot mark as the help desk');
select t.ok(give_kit((select lower(a) from t.who), 1) ->> 'result' = 'given', 'a volunteer gives a kit');
select t.ok(give_kit((select a from t.who), 1) ->> 'result' = 'given', 'the same mark sent twice is still one');
select t.as('v2@x.com');
select t.ok(give_kit((select a from t.who), 2) #>> '{person,station}' = '1' and give_kit((select a from t.who), 2) ->> 'result' = 'again', 'a second try shows where it was collected');
select t.fails($q$select undo_kit((select a from t.who))$q$, 'Only the organiser', 'another volunteer cannot undo it');
select t.as('v1@x.com');
select undo_kit((select a from t.who));
select t.ok(kit_check((select a from t.who)) #>> '{person,station}' is null, 'the volunteer can undo their own mark');
select give_kit((select a from t.who), 1, now() - interval '1 hour');
reset role;
update app.kits set saved_at = now() - interval '3 minutes';
set role authenticated; select t.as('v1@x.com');
select t.fails($q$select undo_kit((select a from t.who))$q$, 'Only the organiser', 'not after 2 minutes');
select t.as('admin@x.com');
select undo_kit((select a from t.who));
select t.ok(kit_check((select a from t.who)) #>> '{person,at}' is null, 'the organiser can undo at any time');

-- the split, the pass and the switches
select admin_set_receiving(jsonb_build_object('stations', 3, 'plan', jsonb_build_array(
  jsonb_build_object('university', kit_check((select a from t.who)) #>> '{person,university}', 'from', 0, 'station', 2),
  jsonb_build_object('university', 'Nowhere', 'station', 7))));
select t.ok(kit_check((select a from t.who)) #>> '{person,assigned}' = '2' and jsonb_array_length(kit_list() #> '{settings,plan}') = 1, 'the split gives a station, and stations past the last are dropped');
reset role;
select t.ok((select app.station_of(app.number_of(a)) from t.who) = 2, 'station_of follows the split');
select t.ok((select count(*) from app.settings where stations = 3 and not kit_qr and not sizes_locked and stations_closed_at is null) = 1, 'unsent switches stay as they were');
set role authenticated; select t.as('admin@x.com');
select admin_set_receiving('{"qr":true,"sizes_locked":true}');
select t.as('a@x.com');
select t.ok((my_kit() ->> 'qr')::boolean and (my_kit() ->> 'sizes_locked')::boolean and my_kit() ->> 'station' is null, 'a participant sees their own kit state');
select t.fails($q$select update_profile('Arif Hasan', '01711000001', 'XXL')$q$, 'sizes are locked', 'no size change after the lock');
select update_profile('Arif Hasan', '01711000001', my_page() -> 'profile' ->> 'tshirt');
select t.as('admin@x.com');
select admin_set_receiving('{"closed":true}');
select t.as('v1@x.com');
select t.ok(give_kit((select b from t.who), 1) ->> 'why' = 'closed', 'closed stations give nothing');
select t.ok(give_kit((select b from t.who), 1, now() - interval '1 minute') ->> 'result' = 'given', 'a mark tapped before closing still counts');
select t.as('desk@x.com');
select t.ok(give_kit((select c from t.who), 0) ->> 'result' = 'given', 'the help desk still gives after closing');
select t.as('admin@x.com');
select admin_set_receiving('{"closed":false,"sizes_locked":false,"qr":false}');
reset role;
select t.ok((select stations_closed_at is null from app.settings), 'stations can be reopened');
select t.ok((select count(*) from app.audit_log where what = 'kits' and who = 'v1@x.com') >= 3, 'history shows who gave and undid kits');
drop table t.who;

-- the truss contest (15-truss.sql). Six teams of one, five of them confirmed.
create table t.tr (i int primary key, email text, entry int);
grant select on t.tr to authenticated, anon;
insert into app.contests (id, name, type, min_members, max_members, fee, sort) values ('truss', 'Truss', 'team', 1, 3, 100, 90);
insert into app.universities (name) values ('BUET') on conflict do nothing;
with p as (insert into app.profiles (email, name, phone, university, student_id, tshirt)
    select 'tr' || i || '@x.com', 'Truss Person ' || i, '+880190000000' || i, 'BUET', 'TR' || i, 'M' from generate_series(1, 6) i
    returning number, email),
  e as (insert into app.entries (contest_id, leader, team_name, pay_method, pay_sender, pay_trx, pay_amount, pay_status)
    select 'truss', number, 'Span ' || substr(email, 3, 1), 'bKash', '01900000000', 'TRUSSTRX' || substr(email, 3, 1), 100,
      case when email = 'tr6@x.com' then 'pending' else 'verified' end from p
    returning id, leader, team_name),
  m as (insert into app.members select e.id, 'truss', e.leader, 'accepted' from e)
insert into t.tr select substr(team_name, 6)::int, 'tr' || substr(team_name, 6) || '@x.com', id from e;

set role authenticated; select t.as('admin@x.com');
select add_staff('td@x.com', 'truss_desk'); select add_staff('ts@x.com', 'truss_station'); select add_staff('ts2@x.com', 'truss_station');
select t.fails('select admin_truss_ids()', 'Choose the truss contest', 'no IDs before the contest is chosen');
select t.fails($q$select admin_truss_set('{"contest":"solo"}')$q$, 'team contest', 'the truss contest is a team contest');
select admin_truss_set('{"contest":"truss"}');
select t.ok(admin_truss() #>> '{without_id}' = '5' and (admin_truss() #>> '{setup,stations}') = '6', 'five confirmed teams wait for an ID');
select t.ok(admin_truss_ids() = 5, 'IDs are given to confirmed teams only');
select t.ok(admin_truss_ids() = 0, 'and not twice');
reset role;
update app.entries set pay_status = 'verified' where id = (select entry from t.tr where i = 6);
set role authenticated; select t.as('admin@x.com');
select t.ok(admin_truss_ids() = 1, 'a late confirmation gets an ID');
reset role;
select t.ok((select number = 6 from app.trusses where entry = (select entry from t.tr where i = 6)), 'and it is the next number');
-- name the trusses after the teams, to keep the rest readable
update app.trusses set number = number + 100;
update app.trusses x set number = r.i from t.tr r where r.entry = x.entry;
set role anon; select t.as(null);
select t.ok((truss_board() ->> 'waiting') = '0' and jsonb_array_length(truss_board() -> 'stations') = 6, 'anyone can see the big screen');
select t.fails('select truss_find(1)', 'permission denied', 'visitors cannot use the desk');
select t.fails('select admin_truss()', 'permission denied', 'or see the organiser view');
select t.fails('select * from app.trusses', 'permission denied', 'or read the table');
reset role; set role authenticated;
select t.as('tr1@x.com');
select t.ok(my_truss() ->> 'number' = '1' and my_truss() ->> 'station' is null, 'a team sees its ID before the day');
select t.fails('select truss_find(1)', 'do not have access', 'participants cannot use the desk');
select t.fails('select truss_accept(1, 200)', 'do not have access', 'or accept a truss');
select t.fails('select truss_station(1)', 'do not have access', 'or open a station');
select t.fails('select truss_result(1, 1, 50)', 'do not have access', 'or enter a result');
select t.fails('select admin_truss_move(1, 2, true)', 'do not have access', 'or move a truss');
select t.as('a@x.com');
select t.ok(my_truss() is null, 'someone with no truss sees nothing');
select t.as('v1@x.com');
select t.fails('select truss_find(1)', 'do not have access', 'a kit volunteer is not a truss desk');
select t.as('ts@x.com');
select t.fails('select truss_accept(1, 200)', 'do not have access', 'a station operator cannot accept');
select t.as('td@x.com');
select t.fails('select truss_station(1)', 'do not have access', 'the desk cannot run a station');
select t.fails('select admin_data()', 'do not have access', 'nor see the organiser data');
select t.ok(truss_find(2) #>> '{truss,team}' = 'Span 2' and truss_find(2) #>> '{members,0}' = 'Truss Person 2' and truss_find(2) ->> 'total' = '6', 'the desk finds a team by truss ID');
select t.ok(not (truss_find(2) -> 'truss') ?| array['phone', 'email', 'student_id'], 'with no phone, email or student ID');
select t.ok(truss_find(99) ->> 'truss' is null, 'an unknown ID finds nothing');
select t.fails('select truss_accept(99, 200)', 'No team has', 'and cannot be accepted');
select t.fails('select truss_accept(1, 0)', 'weight', 'a weight is needed');
select t.ok(truss_accept(1, 210) #>> '{truss,station}' = '1', 'the first truss goes to station 1');
select t.ok(truss_accept(1, 999) ->> 'result' = 'again', 'a second try changes nothing');
select t.ok(truss_accept(2, 200) #>> '{truss,station}' = '2' and truss_accept(3, 200) #>> '{truss,station}' = '3', 'then 2, then 3');
select truss_accept(4, 200); select truss_accept(5, 200);
select t.ok(truss_accept(6, 205) #>> '{truss,station}' = '6', 'and so on to station 6');
select truss_undo(6);
select t.ok(truss_find(6) #>> '{truss,station}' is null and truss_find(6) #>> '{truss,weight}' is null, 'the desk can undo its own accept');
select truss_accept(6, 205);
reset role; update app.trusses set received_at = now() - interval '3 minutes' where number = 6; set role authenticated;
select t.fails('select truss_undo(6)', 'Only the organiser', 'not after 2 minutes');
select t.as('admin@x.com'); select truss_undo(6); select t.as('td@x.com'); select truss_accept(6, 205);

-- testing
select t.as('ts@x.com');
select t.ok(truss_station(1) #>> '{queue,0,number}' = '1' and truss_station(1) ->> 'waiting' = '1', 'a station sees its queue');
select t.fails('select truss_result(1, 1, 30)', 'Call the team first', 'no result before the call');
select t.fails('select truss_call(1, 2)', 'queue changed', 'only the truss at the front can be called');
select truss_call(1, 1);
select t.as('tr1@x.com');
select t.ok((my_truss() ->> 'called')::boolean and my_truss() ->> 'ahead' = '0', 'the team is told it is being called');
select t.as('admin@x.com');
select t.fails('select admin_truss_move(1, 3, false)', 'being called', 'a truss being called cannot be moved');
select admin_truss_move(5, 1, true);
select t.as('ts@x.com');
select t.ok(truss_station(1) #>> '{queue,0,number}' = '1' and truss_station(1) #>> '{queue,1,number}' = '5', 'moved in as next, behind the one being tested');
select truss_away(1, 1);
select t.ok(truss_station(1) #>> '{queue,0,number}' = '5' and truss_station(1) #>> '{queue,1,number}' = '1' and truss_station(1) #>> '{queue,1,missed}' = '1', 'not here goes to the back of the same station');
select truss_call(1, 5);
select t.fails('select truss_result(1, 5, null)', 'failure load', 'a load is needed');
select truss_result(1, 5, 41.5, 6.2);
select t.ok(truss_station(1) #>> '{last,kg}' = '41.5' and (truss_station(1) ->> 'can_fix')::boolean, 'the result is saved');
select truss_fix(5, 42, null);
select t.ok(truss_station(1) #>> '{last,kg}' = '42' and truss_station(1) #>> '{last,mm}' is null, 'a slip can be fixed');
select t.as('ts2@x.com');
select t.fails('select truss_fix(5, 1)', 'Only the organiser', 'not by another operator');
select t.as('td@x.com');
select t.fails('select truss_undo(5)', 'being tested or is done', 'a tested truss cannot be taken out');

-- the organiser
select t.as('admin@x.com');
select admin_truss_move(4, 2, false);
select t.ok((select string_agg(s ->> 'waiting', ' ' order by (s ->> 'station')::int) from jsonb_array_elements(truss_board() -> 'stations') s) = '1 2 1 0 0 1', 'moved to the end of another queue');
select admin_truss_set('{"closed":[2]}');
select t.ok(jsonb_array_length(admin_truss_share(false)) >= 2, 'sharing out says what would move');
select t.ok((select count(*) from jsonb_array_elements(admin_truss() -> 'trusses') x where x ->> 'station' = '2' and x ->> 'tested_at' is null) = 2, 'and moves nothing yet');
select admin_truss_share(true);
select t.ok((select string_agg(s ->> 'waiting', ' ' order by (s ->> 'station')::int) from jsonb_array_elements(truss_board() -> 'stations') s) = '1 0 1 1 1 1', 'the closed station is shared out evenly');
select t.ok(jsonb_array_length(admin_truss_share(false)) = 0, 'even queues need no moves');
select t.fails('select admin_truss_move(1, 2, false)', 'closed', 'nothing moves to a closed station');
select t.fails($q$select admin_truss_set('{"closed":[1,2,3,4,5,6]}')$q$, 'stay open', 'one station stays open');
select t.fails($q$select admin_truss_set('{"stations":3}')$q$, 'still has trusses', 'a busy station cannot be removed');
select t.fails($q$select admin_truss_set('{"contest":"team"}')$q$, 'received already', 'the contest is fixed once trusses are in');
select admin_truss_set('{"closed":[]}');
select t.as('ts@x.com');
select t.fails('select admin_truss_set(''{}'')', 'do not have access', 'an operator cannot change the setup');
select t.ok(truss_station(1) ->> 'closed' = 'false', 'reopened stations work again');

-- pausing results
select t.as('admin@x.com');
select admin_truss_set('{"paused":true}');
reset role; update app.truss_setup set paused_at = now() - interval '1 second';
update app.trusses set tested_at = now() - interval '1 minute' where number = 5; set role authenticated;
select t.as('ts@x.com');
select truss_call(1, (truss_station(1) #>> '{queue,0,number}')::int);
select truss_result(1, (truss_station(1) #>> '{queue,0,number}')::int, 33);
select t.ok(jsonb_array_length(truss_board() -> 'results') = 1 and truss_board() ->> 'tested' = '2', 'paused results stay off the big screen');
select t.as('admin@x.com');
select admin_truss_set('{"paused":false}');
select t.ok(jsonb_array_length(truss_board() -> 'results') = 2, 'and come back');
select t.ok(not truss_board()::text like '%Truss Person%', 'the big screen shows no person''s name');
select t.ok(admin_backup() ->> 'schema' = '15' and jsonb_array_length(admin_backup() #> '{tables,trusses}') = 6, 'the backup holds the trusses');
reset role;
select t.ok((select count(*) from app.audit_log where what = 'trusses' and who = 'ts@x.com') >= 3, 'history shows who entered results');
drop table t.tr;

---------------------------------------------------------------- 16-registration-checks.sql

update app.settings set registration_opens = null, registration_closes = null;
create table t.n as select (select coalesce(max(id), 0) from app.entries) as last;
grant select on t.n to authenticated;
insert into app.profiles (number, email, name, phone, university, student_id, tshirt)
  select 700 + i, 'rc' || i || '@x.com', 'New Person ' || i, '+88019777000' || lpad(i::text, 2, '0'), (select min(name) from app.universities), 'NEW' || i, 'M'
  from generate_series(1, 5) i;
insert into app.contests (id, name, type, min_members, max_members, fee, seat_limit) values ('duo', 'Duo', 'team', 2, 3, 100, 2);
insert into app.ambassadors (code, profile, token_limit) values ('NEWCODE', 705, 1);
set role authenticated;

-- everything is checked before paying, and nothing is saved
select t.as('rc1@x.com');
select check_registration('duo', 'Beam Team', array['CEL-0702', ''], '{}', '');
select t.ok(jsonb_array_length(my_page() -> 'entries') = 0, 'checking saves nothing');
select t.fails($q$select check_registration('duo','Beam Team',array[]::text[],'{}','')$q$, 'at least 2', 'check: team size');
select t.fails($q$select check_registration('duo','Beam Team',array['99999'],'{}','')$q$, 'does not exist', 'check: teammate IDs');
select t.fails($q$select check_registration('duo','B',array['702'],'{}','')$q$, 'team name', 'check: team name');
select t.fails($q$select check_registration('solo',null,null,'{}','')$q$, 'needed for this contest', 'check: answers');
select t.fails($q$select check_registration('duo','Beam Team',array['702'],'{}','NOSUCH')$q$, 'does not exist', 'check: unknown code');
select check_registration('duo', 'Beam Team', array['702'], '{}', 'newcode');
select t.as('rc5@x.com');
select t.fails($q$select check_registration('duo','Own Code',array['702'],'{}','NEWCODE')$q$, 'your own code', 'check: own code');
select t.as('rc1@x.com');
select register_with_code('duo', 'Beam Team', array['702', '703'], '{}', 'bKash', '01711000001', 'NEWTRX0001', 'NEWCODE');
select t.as('rc4@x.com');
select t.fails($q$select check_registration('duo','beam team',array['702'],'{}','')$q$, 'already has this name', 'check: name taken');
select t.fails($q$select check_registration('duo','Other',array['702'],'{}','NEWCODE')$q$, 'All places on this code', 'check: code is full');
select t.ok((select c ->> 'seats_taken' from jsonb_array_elements(public_info() -> 'contests') c where c ->> 'id' = 'duo') = '1', 'visitors see seats taken');
select t.ok((select c -> 'seats_taken' from jsonb_array_elements(public_info() -> 'contests') c where c ->> 'id' = 'showcase') = 'null', 'but not for a contest without a limit');

-- withdrawing an invite
select t.fails($q$select withdraw_invite((select max((e ->> 'id')::int) from jsonb_array_elements(admin_data() -> 'entries') e), '702')$q$, 'do not have access', 'set up');
reset role; create table t.e as select max(id) as id from app.entries; grant select on t.e to authenticated; set role authenticated;
select t.fails($q$select withdraw_invite((select id from t.e), '702')$q$, 'Only the person who registered', 'only the leader withdraws');
select t.as('rc1@x.com');
select withdraw_invite((select id from t.e), 'CEL-0702');
select t.ok(jsonb_array_length(my_page() #> '{entries,0,members}') = 2, 'a withdrawn invite frees the place');
select t.as('rc2@x.com');
select t.fails($q$select respond_invite((select id from t.e), true)$q$, 'no longer open', 'and cannot be accepted');
select t.as('rc3@x.com'); select respond_invite((select id from t.e), true);
select t.as('rc1@x.com');
select t.fails($q$select withdraw_invite((select id from t.e), '703')$q$, 'already been answered', 'someone who joined cannot be withdrawn');
select invite((select id from t.e), '702');

-- after registration closes only the admin changes teams
reset role; update app.settings set registration_closes = now() - interval '1 minute'; set role authenticated;
select t.fails($q$select invite((select id from t.e), '704')$q$, 'teams cannot change', 'no invites after closing');
select t.fails($q$select withdraw_invite((select id from t.e), '702')$q$, 'teams cannot change', 'no withdrawing after closing');
select t.fails($q$select check_registration('cad',null,null,'{"software":"Other"}','')$q$, 'closed', 'check: closed');
select t.as('rc3@x.com');
select t.fails($q$select leave_team((select id from t.e))$q$, 'teams cannot change', 'no leaving after closing');
select t.as('rc2@x.com');
select t.fails($q$select respond_invite((select id from t.e), true)$q$, 'teams cannot change', 'no accepting after closing');
select respond_invite((select id from t.e), false);
select t.as('admin@x.com');
select admin_add_member((select id from t.e), '704');
select admin_remove_member((select id from t.e), '703');
select t.ok(true, 'the admin still can');

-- more than 1,000 payments come in one answer, and the fast receiving list agrees with the slow one
reset role;
insert into app.profiles (number, email, name, phone, university, student_id, tshirt)
  select 1000 + i, 'bulk' || i || '@x.com', 'Bulk ' || i, '+88015' || lpad(i::text, 8, '0'),
    (select name from app.universities order by name offset i % 9 limit 1), 'BULK' || i, 'L' from generate_series(1, 1200) i;
insert into app.entries (contest_id, leader, pay_method, pay_sender, pay_trx, pay_amount, pay_status)
  select 'cad', 1000 + i, 'bKash', '+8801711000001', 'BULK' || lpad(i::text, 6, '0'), 200, (array['pending', 'verified', 'rejected'])[1 + i % 3] from generate_series(1, 1200) i;
insert into app.members select id, contest_id, leader, 'accepted' from app.entries where pay_trx like 'BULK%';
update app.settings set station_plan = (select jsonb_agg(jsonb_build_object('university', name, 'from', f, 'station', 1 + n % 2))
  from (select name, row_number() over (order by name) n from app.universities order by name limit 9) u, (values (0), (1500)) v(f));
set role authenticated;
select t.ok(jsonb_array_length(payment_queue()) > 1200, 'a checker gets every payment');
reset role; select t.as('admin@x.com');
select t.ok(kit_list() -> 'people' = (select jsonb_agg(app.kit_person(p.number) order by p.name) from app.profiles p), 'the fast list is the same as the slow one');
drop table t.n, t.e;

---------------------------------------------------------------- history (17-history-errors.sql)

-- A fresh corner of the data: two people and a team, changed by each kind of person.
reset role; select t.as(null);
delete from app.audit_log;
insert into app.profiles (number, email, name, phone, university, student_id, tshirt)
  select 5000 + i, 'h' || i || '@x.com', 'Hist ' || i, '+88016' || lpad(i::text, 8, '0'), (select min(name) from app.universities), 'H' || i, 'L' from generate_series(1, 3) i;
update app.settings set registration_opens = null, registration_closes = null;
insert into app.contests (id, name, type, max_members, fee) values ('hist', 'Hist contest', 'team', 3, 100);
insert into app.staff values ('hpay@x.com', 'payments') on conflict do nothing;
delete from app.audit_log;
select t.as('h1@x.com');
set role authenticated;
select register('hist', 'Hist team', array['5002'], '{}', 'bKash', '01711000001', 'HISTTRX001') as entry \gset
select t.as('h2@x.com'); select respond_invite(:entry, true);
select t.as('hpay@x.com'); select set_payment_status(:entry, 'rejected');
select t.fails('select admin_history()', 'do not have access', 'a payment checker cannot read the history screen');
select t.fails('select admin_errors()', 'do not have access', 'or the errors');
select t.fails('select admin_new_errors()', 'do not have access', 'or their number');
select t.fails('select admin_fix_error(1, true)', 'do not have access', 'or mark one as fixed');
select t.as('admin@x.com');
select admin_save_profile('5001', 'h1@x.com', 'Hist One', '01600000001', (select university from (select payload ->> 'university' as university from (select x as payload from jsonb_array_elements(admin_data() -> 'profiles') x) y where payload ->> 'id' like '%5001') z), 'H1', 'M');
select t.ok(jsonb_array_length(admin_history() -> 'changes') = 4, 'history has one change for each thing done');
select t.ok(admin_history() #>> '{changes,3,count}' = '3', 'a registration and its members are one change');
select t.ok(admin_history() #>> '{changes,0,who}' = 'admin@x.com' and admin_history() #>> '{actors,admin@x.com,me}' = 'true', 'newest first, with who did it');
select t.ok(admin_history() #>> '{actors,hpay@x.com,role}' = 'payments' and admin_history() #>> '{actors,h2@x.com,name}' = 'Hist 2', 'helpers have their role, participants their name');
select t.ok(jsonb_array_length(admin_history(person => '5003') -> 'changes') = 0, 'a person who did nothing has no history');
select t.ok(jsonb_array_length(admin_history(person => '5002') -> 'changes') = 3, 'a teammate sees the team, their joining and the payment');
select t.ok(jsonb_array_length(admin_history(entry => :entry) -> 'changes') = 3, 'an entry has its own history');
select t.ok(jsonb_array_length(admin_history(kind => 'pay') -> 'changes') = 2 and jsonb_array_length(admin_history(kind => 'people') -> 'changes') = 1
  and jsonb_array_length(admin_history(kind => 'teams') -> 'changes') = 2, 'history can be filtered by kind');
select t.ok(jsonb_array_length(admin_history(by_who => 'me') -> 'changes') = 1 and jsonb_array_length(admin_history(by_who => 'staff') -> 'changes') = 1
  and jsonb_array_length(admin_history(by_who => 'participants') -> 'changes') = 2, 'and by who made the change');
select admin_save_profile('5001', 'h1@x.com', 'Hist One', '01600000001', (select x ->> 'university' from jsonb_array_elements(admin_data() -> 'profiles') x where x ->> 'id' like '%5001'), 'H1', 'M');
select t.ok(jsonb_array_length(admin_history() -> 'changes') = 4, 'saving without changing anything is not history');
select admin_delete_entry(:entry);
select admin_delete_profile('5002');
select t.ok(admin_history(entry => :entry) #>> array['entries', :'entry', 'trx'] = 'HISTTRX001' and admin_history(entry => :entry) #>> array['entries', :'entry', 'there'] = 'false', 'a deleted entry keeps its history');
select t.ok(admin_history() #>> '{people,5002,name}' = 'Hist 2' and admin_history() #>> '{people,5002,there}' = 'false', 'and a deleted person their name');
reset role; select t.as(null);
do $$ begin for i in 1..45 loop
  insert into app.audit_log (at, who, action, what, old_row, new_row) values (now() + i * interval '1 second', 'admin@x.com', 'insert', 'notices', null, jsonb_build_object('id', i, 'heading', 'N' || i));
end loop; end $$;
insert into app.audit_log (at, who, action, what, old_row, new_row)
  select now() + interval '1 hour', 'admin@x.com', 'update', 'profiles', jsonb_build_object('number', i, 'name', 'a'), jsonb_build_object('number', i, 'name', 'b') from generate_series(5001, 5100) i;
select t.as('admin@x.com'); set role authenticated;
select t.ok(admin_history() #>> '{changes,0,count}' = '100' and jsonb_array_length(admin_history() #> '{changes,0,rows}') = 12, 'a very big change is cut short, with its real size');
select t.ok(jsonb_array_length(admin_history(person => '5001') #> '{changes,0,rows}') = 1, 'on a person''s page only their part of it shows');
select t.ok(admin_history(person => '5001') #>> '{changes,4,count}' = '3', 'but with the rest of their own registration');
reset role;
insert into app.audit_log (at, who, action, what, old_row, new_row)
  select now() - interval '1 hour', 'admin@x.com', 'insert', 'trusses', null, jsonb_build_object('entry', x, 'number', x) from (values (:entry), (900001)) v(x);
set role authenticated;
select t.ok((select jsonb_agg(c -> 'count') from jsonb_array_elements(admin_history(entry => :entry) -> 'changes') c where c #>> '{rows,0,what}' = 'trusses') = '[1]', 'an entry does not show other teams handled at the same time');
reset role; delete from app.audit_log where what = 'trusses' and (new_row ->> 'entry')::int in (:entry, 900001); set role authenticated;
do $$ declare b bigint; h jsonb; seen int := 0; ids bigint[] := '{}'; pages int := 0; begin
  loop
    h := admin_history(before => b); pages := pages + 1;
    ids := ids || (select array_agg((x ->> 'id')::bigint) from jsonb_array_elements(h -> 'changes') x);
    b := (h ->> 'next')::bigint; exit when b is null or pages > 9;
  end loop;
  perform t.ok(pages = 3 and cardinality(ids) = 52 and (select count(distinct x) from unnest(ids) x) = 52, 'paging shows every change once');
end $$;

---------------------------------------------------------------- errors

reset role; select t.as('h1@x.com'); set role authenticated;
select report_error('{"title": "The pass section did not show", "page": "My pass", "saw": "Sorry", "detail": "x is null at 12", "message": "x is null at 12", "device": "Chrome, Android"}');
select report_error('{"title": "The pass section did not show", "page": "My pass", "saw": "Sorry", "detail": "x is null at 99", "message": "x is null at 99", "device": "Chrome, Android", "ago": 3600}');
select t.fails('select * from app.errors', 'permission denied', 'nobody reads the error table directly');
reset role; select t.as(null); set role anon;
select report_error('{"title": "Sign in with Google failed", "page": "Sign in", "message": "denied"}');
select report_error('"rubbish"'), report_error(null), report_error('{"title": ""}'), report_error('{"title": "x", "ago": "soon"}'), report_error('{"title": {"a": 1}, "ago": 1e300}');
reset role; select t.as('admin@x.com'); set role authenticated;
select t.ok((select x ->> 'times' = '2' and x #>> '{hits,0,name}' = 'Hist One' and x #>> '{hits,0,who}' = 'person' from jsonb_array_elements(admin_errors()) x where x ->> 'page' = 'My pass'), 'the same problem is one error, with who hit it');
select t.ok((select x #>> '{hits,0,who}' = 'signed out' and x #>> '{hits,0,id}' is null from jsonb_array_elements(admin_errors()) x where x ->> 'page' = 'Sign in'), 'a visitor''s error is saved without a name');
select t.ok(jsonb_array_length(admin_errors('5001')) = 1 and jsonb_array_length(admin_errors('5003')) = 0, 'a person''s page gets only their errors');
select x ->> 'id' as err from jsonb_array_elements(admin_errors()) x where x ->> 'page' = 'My pass' \gset
select admin_new_errors() as fresh \gset
select admin_fix_error(:err, true);
select t.ok(admin_new_errors() = :fresh - 1, 'marking as fixed takes it off the new ones');
reset role; select t.as('h1@x.com'); set role authenticated;
select report_error('{"title": "The pass section did not show", "page": "My pass", "message": "x is null at 5", "ago": 7200}');
reset role; select t.as('admin@x.com'); set role authenticated;
select t.ok(admin_new_errors() = :fresh - 1, 'an old one sent late does not bring it back');
reset role;
update app.errors set fixed_at = now() - interval '1 minute' where id = :err;
select t.as('h1@x.com'); set role authenticated;
select report_error('{"title": "The pass section did not show", "page": "My pass", "message": "x is null at 5"}');
reset role; select t.as('admin@x.com'); set role authenticated;
select t.ok(admin_new_errors() = :fresh, 'happening again does');
select t.fails('select admin_fix_error(999999, true)', 'no longer in the list', 'an error that is gone cannot be fixed');
reset role; select t.as('h1@x.com'); set role authenticated;
do $$ begin for i in 1..50 loop perform report_error(jsonb_build_object('title', 'Flood ' || chr(64 + i), 'message', i)); end loop; end $$;
reset role;
select t.ok((select count(*) from app.error_hits where profile = 5001) = 30, 'one person can send 30 an hour');
select t.as(null); set role anon;
do $$ begin for i in 1..90 loop perform report_error(jsonb_build_object('title', 'Anon flood')); end loop; end $$;
reset role;
select t.ok((select count(*) from app.error_hits where profile is null) between 50 and 60, 'and visitors 60 together');
select t.ok((select max(n) from (select count(*) n from app.error_hits group by error) x) <= 50, 'only the newest 50 times are kept for a problem');
update app.errors set last_at = now() - interval '31 days'; update app.error_hits set at = now() - interval '31 days', saved_at = at;
select t.as('h3@x.com'); set role authenticated;
select report_error('{"title": "New one"}');
reset role;
select t.ok((select count(*) from app.errors) = 1 and (select count(*) from app.error_hits) = 1, 'errors are deleted after 30 days');
select t.ok((select count(*) from app.audit_log where what like 'error%') = 0, 'errors do not fill the history');
select t.as('admin@x.com');
