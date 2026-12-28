-- Tests for 25-volunteers.sql. Runs after tests-deadlines.sql, on the database it leaves behind.
\o /dev/null
reset role; select t.as(null);
\ir ../25-volunteers.sql
update app.vol_events set link = 'https://facebook.com/groups/keep' where id = 9;
\ir ../25-volunteers.sql
select t.ok((select count(*) from app.vol_events) = 9 and (select link from app.vol_events where id = 9) like '%keep', 'the events are in once, and running the file twice keeps a link');
insert into app.profiles (number, email, name, phone, university, student_id, tshirt)
  select 64000 + i, 'v' || i || '@x.com', 'Volunteer ' || i, '+88016550000' || lpad(i::text, 2, '0'), u, s, 'M' from (values
    (1, 'Bangladesh University of Engineering & Technology (BUET)', '2104918'), (2, 'Bangladesh University of Engineering & Technology (BUET)', '2404977'),
    (3, 'Bangladesh University of Engineering & Technology (BUET)', '2105918'), (4, 'Rajshahi University of Engineering & Technology (RUET)', '2104918'),
    (5, 'Bangladesh University of Engineering & Technology (BUET)', '2504911')) x(i, u, s);
create function t.vol(changes jsonb default '{}') returns jsonb language sql as $$ select jsonb_build_object('batch', '21', 'section', 'B', 'facebook', 'facebook.com/v1', 'event', '4') || changes $$;
grant execute on function t.vol(jsonb) to anon, authenticated;

set role anon;
select t.ok(public_info() -> 'settings' ->> 'volunteers_open' = 'false', 'it starts closed, and visitors can see that');
select t.fails('select apply_volunteer(t.vol())', 'permission denied', 'a visitor cannot apply');
select t.fails('select my_volunteer()', 'permission denied', 'or see the events');
set role authenticated;
select t.as('v1@x.com');
select t.fails('select apply_volunteer(t.vol())', 'closed', 'nobody applies while it is closed');
select t.fails('select admin_volunteers()', 'do not have access', 'a participant cannot read the volunteers');
select t.fails('select admin_open_volunteers(true)', 'do not have access', 'or open the form');
select t.fails('select admin_select_volunteers(4, array[''CEL-64001''], true)', 'do not have access', 'or select themselves');
select t.fails('select admin_set_group(4, '''')', 'do not have access', 'or change a group link');
select t.as('admin@x.com');
select t.ok(admin_open_volunteers(true) ->> 'open' = 'true', 'the admin opens it');

select t.as('v3@x.com');
select t.ok(my_volunteer() is null, 'another department of BUET is not offered the form');
select t.fails('select apply_volunteer(t.vol())', 'Only BUET Civil', 'and is refused by the database too');
select t.as('v4@x.com');
select t.fails('select apply_volunteer(t.vol())', 'Only BUET Civil', 'so is another university with a similar ID');
select t.as('nobody@x.com');
select t.ok(my_volunteer() is null, 'no profile, no form');
select t.fails('select apply_volunteer(t.vol())', 'Make your profile first', 'and no application');
select t.as('v1@x.com');
select t.fails(format('select apply_volunteer(t.vol(%L))', x.a), x.says, x.what) from (values
  ('{"batch": "19"}', 'your batch', 'the batch must be on the list'), ('{"batch": null}', 'your batch', 'and is needed'),
  ('{"section": "D"}', 'your section', 'the section too'),
  ('{"facebook": "https://facebook.com.evil.com/x"}', 'Facebook profile', 'only a real Facebook link is taken'),
  ('{"event": null}', 'Choose one', 'an event is needed'), ('{"event": "99"}', 'Choose one', 'that exists'),
  ('{"event": [4, 5]}', 'Choose one', 'and only one')) x(a, says, what);
select apply_volunteer(t.vol());
select t.ok(my_volunteer() #>> '{mine,facebook}' = 'https://facebook.com/v1' and my_volunteer() #>> '{mine,event}' = '4', 'an application is saved');
select apply_volunteer(t.vol('{"section": "C", "event": 5}'));
select t.ok(my_volunteer() #>> '{mine,section}' = 'C' and my_volunteer() #>> '{mine,event}' = '5' and my_volunteer() #>> '{mine,selected}' = 'false', 'and can be changed');
select t.as('v2@x.com'); select apply_volunteer(t.vol('{"batch": "24", "event": 5}'));
select t.as('v5@x.com'); select apply_volunteer(t.vol('{"batch": "25"}'));

select t.as('admin@x.com');
select t.fails('select admin_set_group(5, ''https://evil.com/x'')', 'Facebook group', 'a group link must be Facebook');
select t.fails('select admin_set_group(99, '''')', 'not on the list', 'and for an event on the list');
select admin_set_group(5, ' facebook.com/groups/tower ');
select t.as('v1@x.com');
select t.ok(my_volunteer()::text not like '%groups%', 'an applicant does not see the group link');
select t.as('admin@x.com');
select t.fails('select admin_select_volunteers(4, array[''CEL-64001''], true)', 'changed their event', 'someone who moved to another event is not selected by an old list');
select admin_select_volunteers(5, array['CEL-64001', 'CEL-64002', 'CEL-64005'], true);
select t.ok((select string_agg(x ->> 'id', ',' order by x ->> 'id') from jsonb_array_elements(admin_volunteers() -> 'list') x where (x ->> 'selected')::boolean) = 'CEL-64001,CEL-64002', 'several are selected at once, only for their own event');
select t.ok(admin_history(kind => 'people')::text like '%"volunteers"%' and admin_history(person => 'CEL-64001')::text like '%"volunteers"%', 'history has the volunteers');
select t.ok(admin_backup() ->> 'schema' = '25' and jsonb_array_length(admin_backup() #> '{tables,volunteers}') = 3 and jsonb_array_length(admin_backup() #> '{tables,vol_events}') = 9, 'the backup has them too');
select t.as('v1@x.com');
select t.ok(my_volunteer() #>> '{mine,link}' = 'https://facebook.com/groups/tower', 'a selected volunteer sees the group of their event');
select t.fails('select apply_volunteer(t.vol())', 'already selected', 'and cannot move to another event by themselves');
select t.ok(my_kit() ->> 'paid' = 'no', 'no kit comes from it yet');
select t.as('admin@x.com'); select admin_select_volunteers(5, array['CEL-64001'], false); select admin_open_volunteers(false);
select t.as('v1@x.com');
select t.ok(my_volunteer()::text not like '%groups%', 'taken back, the link is gone');
select t.fails('select apply_volunteer(t.vol())', 'closed', 'after closing nothing changes');
select t.as('v2@x.com');
select t.ok(my_volunteer() #>> '{mine,link}' = 'https://facebook.com/groups/tower', 'but volunteers still see their group');
select t.fails('select * from app.volunteers', 'permission denied', 'the tables cannot be read directly');
reset role;
select t.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'the inner functions stay closed');
select t.ok(not exists (select 1 from pg_proc p, regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '((?:\mupdate\s+app\.|\mdelete\s+from\s+app\.)[^;]*)', 'gi') m
  where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and m[1] !~* '\mwhere\M'), 'every update and delete has a where, with the volunteers too');
\o
