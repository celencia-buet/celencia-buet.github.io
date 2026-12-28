-- Tests for 26-volunteer-kits.sql. Runs after tests-vol.sql, on the database it leaves behind (v2 is selected, v1 and v5 only applied).
\o /dev/null
reset role; select t.as(null);
do $$ begin execute replace(pg_get_functiondef('public.kit_list()'::regprocedure), 'greatest(4,', 'greatest(5,'); end $$;   -- as the CEL-00001 command does
\ir ../26-volunteer-kits.sql
\ir ../26-volunteer-kits.sql
select t.ok(pg_get_functiondef('public.kit_list()'::regprocedure) like '%greatest(5,%', 'the change for CEL-00001 is kept');
update app.settings set stations_closed_at = null;
delete from app.kits where profile between 64001 and 64005;
create function t.kit(who text) returns text language sql as $$ select x ->> 'paid' from jsonb_array_elements(public.kit_list() -> 'people') x where x ->> 'id' = who $$;
grant execute on function t.kit(text) to authenticated;
select t.ok(not exists (select 1 from app.vol_events e where e.name not in ('Sports', 'House of Trusses') and not exists (select 1 from app.contests c where c.name = e.name)), 'every event has the name its contest has');
set role authenticated;
select t.as('v2@x.com'); select t.ok(my_kit() ->> 'paid' = 'yes', 'a selected volunteer gets a kit');
select t.as('v1@x.com'); select t.ok(my_kit() ->> 'paid' = 'no', 'someone who only applied does not');
select t.as('admin@x.com');
select t.ok(t.kit('CEL-64002') = 'yes' and t.kit('CEL-64001') = 'no' and t.kit('CEL-64003') = 'no', 'the list for the stations says the same');
select t.ok(give_kit('CEL-64001', 1) ->> 'result' <> 'given', 'an applicant cannot collect');
select t.ok(give_kit('CEL-64002', 1) ->> 'result' = 'given' and give_kit('CEL-64002', 2) ->> 'result' = 'again', 'a volunteer collects, once');
select admin_select_volunteers(5, array['CEL-64001'], true);
select t.ok(t.kit('CEL-64001') = 'yes', 'selecting is enough');
select admin_select_volunteers(5, array['CEL-64001'], false);
select t.ok(t.kit('CEL-64001') = 'no', 'and taking it back takes the kit back');
reset role;
\o
