-- Tests for 32-volunteer-details.sql. Runs after tests-vol-admin.sql: v4 (RUET) was added for event 9, v1 applied and is not selected.
\o /dev/null
reset role; select t.as(null);
\ir ../32-volunteer-details.sql
\ir ../32-volunteer-details.sql
set role anon; select t.fails('select my_volunteer_details(''{}'')', 'permission denied', 'a visitor cannot send details');
set role authenticated;
select t.as('v1@x.com'); select t.fails('select my_volunteer_details(''{"section": "B"}'')', 'not a selected volunteer', 'nor someone who only applied');
select t.as('v4@x.com');
select t.fails('select my_volunteer_details(''{}'')', 'Nothing to save', 'an empty form is not saved');
select t.fails('select my_volunteer_details(''{"facebook": "https://evil.com/x"}'')', 'Facebook profile', 'only a Facebook link');
select my_volunteer_details('{"section": "A", "facebook": "facebook.com/v4", "event": 4, "selected": false}');
select t.ok(my_volunteer() #>> '{mine,facebook}' = 'https://facebook.com/v4' and my_volunteer() #>> '{mine,section}' = '', 'the link is saved, and another university has no section');
select t.ok(my_volunteer() #>> '{mine,event}' = '9' and my_volunteer() #>> '{mine,selected}' = 'true', 'the team cannot be changed this way');
select t.as('admin@x.com');
select t.ok(admin_volunteers()::text like '%facebook.com/v4%', 'the admin has it in the list');
select admin_set_volunteer('CEL-64001', 5);
select t.as('v1@x.com'); select t.fails('select my_volunteer_details(''{"section": "Z"}'')', 'Choose your section', 'only a real section');
select my_volunteer_details('{"section": "B"}');
select t.ok(my_volunteer() #>> '{mine,section}' = 'B' and my_volunteer() #>> '{mine,facebook}' = 'https://facebook.com/a', 'one alone can be changed, the other stays');
select t.as('admin@x.com'); select admin_set_volunteer('CEL-64004', null);
select t.ok(admin_volunteers()::text like '%CEL-64004%', 'removed after giving details, they stay on the list, not selected');
select admin_set_volunteer('CEL-64005', 9), admin_set_volunteer('CEL-64003', 4);   -- v3 stays without details, for the restore test
reset role;
\o
