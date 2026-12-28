-- Tests for 29-volunteer-managers.sql. Runs after tests-edit-profile.sql.
\o /dev/null
reset role; select t.as(null);
\ir ../29-volunteer-managers.sql
\ir ../29-volunteer-managers.sql
delete from app.volunteers;
insert into app.volunteers (profile, batch, section, facebook, event) values (64001, '21', 'A', 'https://facebook.com/a', 4), (64002, '24', 'A', 'https://facebook.com/b', 5), (64005, '25', 'A', 'https://facebook.com/c', 9);
set role authenticated;
select t.as('admin@x.com');
select t.fails('select add_staff(''lead@x.com'', ''vol_manager'')', 'at least one event', 'a volunteer manager needs an event');
select t.fails('select add_staff(''lead@x.com'', ''vol_manager'', ''{99,p1}'')', 'at least one event', 'that exists');
select add_staff('lead@x.com', 'vol_manager', '{4,5,99}');
select t.ok((select contests from list_staff() where email = 'lead@x.com') = '{4,5}', 'the ticked events are saved');
select t.ok(jsonb_array_length(admin_volunteers() -> 'list') = 3 and jsonb_array_length(admin_volunteers() -> 'events') = 9 and admin_volunteers()::text like '%v1@x.com%', 'the admin still sees everything');
select t.as('lead@x.com');
select t.ok(my_role() = 'vol_manager', 'the site knows the role');
select t.ok((select string_agg(x ->> 'id', ',') from jsonb_array_elements(admin_volunteers() -> 'events') x) = '4,5', 'a manager sees only their events');
select t.ok(jsonb_array_length(admin_volunteers() -> 'list') = 2 and admin_volunteers()::text not like '%CEL-64005%', 'and only the people of those');
select t.ok(admin_volunteers()::text not like '%@x.com%', 'without email addresses');
select t.ok(jsonb_array_length(admin_select_volunteers(4, array['CEL-64001', 'CEL-64002'], true) -> 'list') = 2, 'they can select');
select t.fails('select admin_select_volunteers(9, array[''CEL-64005''], true)', 'access to this event', 'not for another event');
select t.fails('select admin_select_volunteers(null, array[''CEL-64005''], true)', 'access to this event', 'or for no event');
select admin_set_group(4, 'facebook.com/groups/lead');
select t.fails('select admin_set_group(9, ''facebook.com/groups/x'')', 'access to this event', 'the group link too, only of their own');
select t.fails(x.q, 'do not have access', 'a manager cannot use: ' || x.q) from (values ('select admin_open_volunteers(false)'), ('select admin_data()'), ('select payment_queue()'),
  ('select list_staff()'), ('select add_staff(''lead@x.com'', ''admin'')'), ('select admin_history()'), ('select admin_backup()'), ('select kit_list()'), ('select admin_applications()'),
  ('select admin_add_notice(''Hello there'', '''', false)')) x(q);
select t.fails('select * from app.volunteers', 'permission denied', 'or read the table');
select t.as('v1@x.com');
select t.ok(my_volunteer() #>> '{mine,link}' = 'https://facebook.com/groups/lead', 'the volunteer gets the link the manager set');
select t.fails('select admin_volunteers()', 'do not have access', 'a participant still sees nothing');
select t.as('admin@x.com'); select add_staff('scan@x.com', 'volunteer'), add_staff('pay@x.com', 'payments', (select array[min(id)] from jsonb_to_recordset(public_info() -> 'contests') as c(id text)));
select t.as('scan@x.com'); select t.fails('select admin_volunteers()', 'do not have access', 'a station volunteer sees no volunteers');
select t.as('pay@x.com'); select t.fails('select admin_volunteers()', 'do not have access', 'nor a payment checker');
select t.as('admin@x.com');
select t.ok((select count(*) from jsonb_array_elements(admin_history(person => 'CEL-64001') -> 'changes') x where x::text like '%lead@x.com%' or x::text like '%vol_manager%') > 0, 'the history shows who selected them');
select add_staff('lead@x.com', 'vol_manager', '{9}');
select t.as('lead@x.com');
select t.ok(admin_volunteers() #>> '{list,0,id}' = 'CEL-64005' and jsonb_array_length(admin_volunteers() -> 'list') = 1, 'adding them again changes their events');
select t.as('admin@x.com'); select remove_staff('lead@x.com');
select t.as('lead@x.com'); select t.fails('select admin_volunteers()', 'do not have access', 'removed, they see nothing');
reset role;
\o
