-- Tests for 27-student-id.sql. Runs after tests-vol-kits.sql.
\o /dev/null
reset role; select t.as(null);
\ir ../27-student-id.sql
\ir ../27-student-id.sql
create function t.civil(id text, uni text default 'Bangladesh University of Engineering & Technology (BUET)') returns boolean language sql as $$
  select app.buet_civil(jsonb_populate_record(null::app.profiles, jsonb_build_object('university', uni, 'student_id', id))) $$;
select t.ok(t.civil('2104109') and t.civil('202104109') and t.civil('2021 04 109') and t.civil('2021-04-109'), 'both ways to write a Civil ID count');
select t.ok(not t.civil('2105109') and not t.civil('202105109') and not t.civil('20210104109') and not t.civil('2021041') and not t.civil('abc'), 'other departments and broken IDs do not');
select t.ok(not t.civil('202104109', 'Rajshahi University of Engineering & Technology (RUET)'), 'nor another university');
update app.profiles set student_id = '202504911' where number = 64005; delete from app.volunteers where profile = 64005; update app.settings set volunteers_open = true;
set role authenticated;
select t.as('v5@x.com'); select apply_volunteer(t.vol('{"batch": "25"}'));
select t.ok(my_volunteer() #>> '{mine,batch}' = '25', 'someone with the long ID can apply');
reset role;
\o
