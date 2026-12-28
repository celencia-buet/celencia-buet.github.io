-- A BUET student ID is written in two ways: 2104109 and 202104109. Both now count for the volunteer form,
-- also with spaces or dashes in between. The ID on the profile stays as it was typed.
-- Run in the Supabase SQL editor after 25-volunteers.sql. It can be run again without harm.
-- If 25 is ever run again, run this one after it.

create or replace function app.buet_civil(p app.profiles) returns boolean language sql immutable set search_path = '' as $$
  select p.university like '%(BUET)' and regexp_replace(p.student_id, '[^0-9]', '', 'g') ~ '^(20)?[0-9]{2}04[0-9]{3}$' $$;
revoke all on function app.buet_civil(app.profiles) from public, anon, authenticated;

-- BUET people who still cannot apply: another department, or a mistyped ID. Look for Civil students in here.
select app.code(p.number) as cel_id, p.name, p.student_id, p.phone, p.email
from app.profiles p where p.university like '%BUET%' and not app.buet_civil(p) order by p.student_id;
