-- Tests for 31-manage-volunteers.sql. Runs after tests-messenger.sql: v1 is selected for event 4, v2 and v5 applied for 5 and 9.
\o /dev/null
reset role; select t.as(null);
\ir ../31-manage-volunteers.sql
\ir ../31-manage-volunteers.sql
set role authenticated;
select t.as('admin@x.com');
select add_staff('lead@x.com', 'vol_manager', '{4,5}');
select admin_set_group(5, 'https://m.me/j/tower');
select t.as('lead@x.com');
select t.ok(jsonb_array_length(admin_volunteers() -> 'events') = 2 and jsonb_array_length(admin_volunteers() -> 'list') = 2 and admin_volunteers()::text like '%m.me/j/tower%', 'a manager still sees the list and the link of their events');
select t.ok(admin_volunteers()::text not like '%@x.com%', 'without email addresses');
select t.fails(x.q, 'do not have access', 'a manager cannot use: ' || x.q) from (values ('select admin_select_volunteers(4, array[''CEL-64001''], false)'),
  ('select admin_set_group(4, '''')'), ('select admin_set_volunteer(''CEL-64001'', 5)'), ('select admin_set_volunteer(''CEL-64001'')')) x(q);
select t.as('v1@x.com'); select t.fails('select admin_set_volunteer(''CEL-64001'', 5)', 'do not have access', 'nor can a volunteer');
select t.as(null); set role anon; select t.fails('select admin_set_volunteer(''CEL-64001'', 5)', 'permission denied', 'or a visitor');
set role authenticated;

select t.as('admin@x.com');
select t.ok(admin_open_volunteers(false) ->> 'open' = 'false', 'all of this works with the form closed');
select t.fails('select admin_set_volunteer(''CEL-64001'', 99)', 'Choose a team', 'only a team that exists');
select t.fails('select admin_set_volunteer(''CEL-99999'', 4)', 'no longer exists', 'only a person who exists');
select admin_set_volunteer('CEL-64001', 5);
select t.as('v1@x.com');
select t.ok(my_volunteer() #>> '{mine,event}' = '5' and my_volunteer() #>> '{mine,selected}' = 'true' and my_volunteer() #>> '{mine,link}' = 'https://m.me/j/tower' and my_volunteer() #>> '{mine,section}' = 'A', 'moved: the new team and its link, the rest stays');
select t.as('admin@x.com'); select admin_set_volunteer('CEL-64001');
select t.as('v1@x.com');
select t.ok(my_volunteer() #>> '{mine,selected}' = 'false' and my_volunteer() #>> '{mine,link}' = '', 'removed: the application stays, the link is gone');
select t.ok(my_kit() ->> 'paid' <> 'yes', 'and the kit');

-- v4 is from another university and never applied
select t.as('v4@x.com'); select t.ok(my_volunteer() is null and my_kit() ->> 'paid' <> 'yes', 'someone who never applied');
select t.as('admin@x.com'); select admin_set_volunteer('CEL-64004', 4), admin_set_volunteer('CEL-64004', 4);
select t.as('v4@x.com');
select t.ok(my_volunteer() #>> '{mine,event}' = '4' and my_volunteer() #>> '{mine,link}' = 'https://m.me/j/AbC123' and my_kit() ->> 'paid' = 'yes', 'can be added by the admin, with the link and a kit');
select t.ok(my_volunteer() #>> '{mine,batch}' = '', 'without a batch');
select t.as('admin@x.com');
select t.ok(jsonb_array_length(admin_backup() #> '{tables,volunteers}') = 4, 'and is in the backup');
select admin_set_volunteer('CEL-64004');
select t.ok(not admin_volunteers()::text like '%CEL-64004%', 'removed again, nothing is left of it');
select admin_set_volunteer('CEL-64004', 4);
select t.ok(not admin_select_volunteers(4, array['CEL-64004'], false)::text like '%CEL-64004%', 'the same when it is taken back in the list');
select admin_set_volunteer('CEL-64004', 9), remove_staff('lead@x.com');   -- stays, so the restore test has an empty batch
reset role;
select t.ok((select batch from app.volunteers where profile = 64002) = '24', 'nobody else is touched');
\o
