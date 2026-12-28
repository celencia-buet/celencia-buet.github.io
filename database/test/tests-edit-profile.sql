-- Tests for 28-edit-profile.sql. Runs after tests-student-id.sql (v2 is a selected volunteer, v5 only applied, v3 is from another department).
\o /dev/null
reset role; select t.as(null);
\ir ../28-edit-profile.sql
\ir ../28-edit-profile.sql
create function t.edit(who int, id text default null, uni text default null) returns void language sql as $$
  select public.update_profile(p.name, p.phone, p.tshirt, uni, id) from (select 'Volunteer ' || who as name, '+88016550000' || lpad(who::text, 2, '0') as phone, 'M' as tshirt) p $$;
grant execute on function t.edit(int, text, text) to authenticated;
create function t.sid(n int) returns text language sql security definer as $$ select student_id from app.profiles where number = n $$;
grant execute on function t.sid(int) to authenticated;
set role anon;
select t.fails('select t.edit(3, ''2104333'')', 'permission denied', 'a visitor cannot edit a profile');
set role authenticated;
select t.as('v3@x.com');
select t.edit(3, '2021-04-333');
select t.ok(t.sid(64003) = '202104333', 'someone can correct their own student ID');
select t.ok(my_volunteer() is not null, 'and the volunteer form then lets them in');
select update_profile('Volunteer 3', '+8801655000003', 'M');
select t.ok(t.sid(64003) = '202104333', 'an older page, which sends no ID, changes nothing else');
select t.fails('select t.edit(3, ''2104918'')', 'already registered', 'nobody can take the ID of another person');
select t.fails('select t.edit(3, ''202104918'')', 'already registered', 'also written the other way');
select t.fails('select t.edit(3, '''')', 'Enter your student ID', 'it cannot be empty');
select t.edit(3, '2104918', 'Khulna University of Engineering & Technology (KUET)');
select t.ok((my_page() -> 'profile' ->> 'university') like '%(KUET)' and t.sid(64003) = '2104918', 'the university can be corrected, and each has its own IDs');
select t.as('v5@x.com');
select t.fails('select t.edit(5, ''2505911'')', 'applied as a volunteer', 'an applicant cannot leave Civil');
select t.edit(5, '2504912');
select t.ok(t.sid(64005) = '2504912', 'but can fix a digit');
select t.as('v2@x.com');
select t.fails('select t.edit(2, ''2404978'')', 'selected volunteer', 'a selected volunteer cannot change it');
select t.ok(t.sid(64002) = '2404977', 'and nothing was saved');
select t.edit(2, '2404977');
select update_profile('Volunteer Two', '+8801655000002', 'L');
select t.ok(my_page() -> 'profile' ->> 'name' = 'Volunteer Two' and my_page() -> 'profile' ->> 'tshirt' = 'L', 'but can still change the rest');
select t.as('admin@x.com');
select admin_save_profile('CEL-64002', 'v2@x.com', 'Volunteer Two', '01655000002', 'Bangladesh University of Engineering & Technology (BUET)', '2404978', 'L');
select t.ok(t.sid(64002) = '2404978', 'the admin still can');
reset role;
-- a second account from before this file: the same student, written both ways
insert into app.profiles (number, email, name, phone, university, student_id, tshirt) values
  (64006, 'v6@x.com', 'Twin A', '+8801655000006', 'Bangladesh University of Engineering & Technology (BUET)', '2204555', 'M'),
  (64007, 'v7@x.com', 'Twin B', '+8801655000007', 'Bangladesh University of Engineering & Technology (BUET)', '202204555', 'M');
insert into app.members (entry_id, contest_id, profile, status) select e.id, e.contest_id, 64006, 'accepted' from app.entries e where e.pay_status = 'verified' limit 1;
set role authenticated;
select t.as('v7@x.com'); select update_profile('Twin Bee', '01655000007', 'M');
select t.ok(my_page() -> 'profile' ->> 'name' = 'Twin Bee', 'two accounts from before can still change their names');
select t.as('v6@x.com');
select t.fails('select t.edit(6, ''2204556'')', 'payment is confirmed', 'a confirmed payment locks it too');
select t.as('v8@x.com');
select t.fails('select create_profile(''Volunteer 8'', ''01655000008'', ''Bangladesh University of Engineering & Technology (BUET)'', ''202504912'', ''M'')', 'already registered', 'a new account cannot reuse an ID written the other way');
reset role;
\o
