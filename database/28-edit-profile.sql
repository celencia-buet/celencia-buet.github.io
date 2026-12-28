-- People can correct their own student ID and university on My pass, instead of making a second account.
--   * Locked once they are a selected volunteer or in a contest with a confirmed payment. The admin can always change it.
--   * 2104109 and 202104109 are the same BUET student, so only one of them can have a profile.
-- Run in the Supabase SQL editor after 27-student-id.sql, before pushing the code that goes with it.
-- It changes nobody's data, and it can be run again without harm. If 7 or 25 is ever run again, run 27 and this one after it.

do $$ begin
  if to_regprocedure('app.buet_civil(app.profiles)') is null then raise exception 'Run 25-volunteers.sql and 27-student-id.sql first.'; end if;
end $$;

-- The ID without the century, for comparing only. What people typed stays on their profile.
create or replace function app.buet_id(id text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(id, '^20([0-9]{7})$', '\1') $$;

-- Same as 7-universities.sql, except the check for a student ID that is already registered.
create or replace function app.save_profile(own int, p_email text, p_name text, p_phone text, p_university text,
                                 p_student_id text, p_tshirt text) returns int
language plpgsql set search_path = '' as $$
declare
  v_email text := lower(app.plain(p_email));
  v_name text := app.plain(p_name);
  v_phone text := app.phone(p_phone);
  v_student text := upper(regexp_replace(app.plain(p_student_id), '[^[:alnum:]]', '', 'g'));
  v_uni text := app.plain(p_university);
  n int;
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then perform app.fail('Enter a valid email address.', 'email'); end if;
  if exists (select 1 from app.profiles where email = v_email and number is distinct from own)
    then perform app.fail('This email already has a profile.', 'email'); end if;
  if length(v_name) not between 3 and 100 then perform app.fail('Enter your full name.', 'name'); end if;
  if v_phone is null then perform app.fail('Enter an 11 digit Bangladeshi mobile number.', 'phone'); end if;
  if exists (select 1 from app.profiles where phone = v_phone and number is distinct from own)
    then perform app.fail('This phone number is already used by another ID.', 'phone'); end if;
  v_uni := coalesce(app.uni_find(v_uni), v_uni);
  if v_uni = '' then perform app.fail('Choose your university.', 'university'); end if;
  if not exists (select 1 from app.universities where name = v_uni) and length(v_uni) not between 6 and 150
    then perform app.fail('Type the full name of your university.', 'university'); end if;
  if length(v_student) not between 1 and 30 then perform app.fail('Enter your student ID.', 'studentId'); end if;
  -- someone whose ID and university stay as they were can still change the rest, even if a second account already exists
  if not exists (select 1 from app.profiles where number = own and university = v_uni and student_id = v_student)
     and exists (select 1 from app.profiles where university = v_uni and number is distinct from own
       and (student_id = v_student or (v_uni like '%(BUET)' and app.buet_id(student_id) = app.buet_id(v_student))))
    then perform app.fail('This student ID from your university is already registered.', 'studentId'); end if;
  if p_tshirt is null or p_tshirt not in ('S', 'M', 'L', 'XL', 'XXL')
    then perform app.fail('Choose a T-shirt size.', 'tshirt'); end if;

  -- a name that is not in the list joins the organiser's queue
  insert into app.universities (name, approved) values (v_uni, false) on conflict (name) do nothing;

  if own is null then
    insert into app.profiles (email, name, phone, university, student_id, tshirt)
    values (v_email, v_name, v_phone, v_uni, v_student, p_tshirt) returning number into n;
  else
    update app.profiles set email = v_email, name = v_name, phone = v_phone, university = v_uni,
      student_id = v_student, tshirt = p_tshirt where number = own returning number into n;
  end if;
  return n;
end $$;

-- The two new values are optional, so a page that was open before the change still works.
drop function if exists public.update_profile(text, text, text);
create or replace function public.update_profile(name text, phone text, tshirt text, university text default null, student_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare p app.profiles; q app.profiles;
begin
  select * into p from app.profiles x where x.number = app.me() for update;
  perform app.save_profile(p.number, p.email, name, phone, coalesce(university, p.university), coalesce(student_id, p.student_id), tshirt);
  select * into q from app.profiles x where x.number = p.number;
  if q.university <> p.university or q.student_id <> p.student_id then
    if exists (select 1 from app.volunteers v where v.profile = p.number and v.selected) then
      perform app.fail('Your student ID and university are locked because you are a selected volunteer. Contact the organisers.'); end if;
    if exists (select 1 from app.members m join app.entries e on e.id = m.entry_id
        where m.profile = p.number and m.status = 'accepted' and e.pay_status = 'verified') then
      perform app.fail('Your student ID and university are locked because your payment is confirmed. Contact the organisers.'); end if;
    if exists (select 1 from app.volunteers v where v.profile = p.number) and not app.buet_civil(q) then
      perform app.fail('You applied as a volunteer, which needs a BUET Civil Engineering ID like 2104018 or 202104018.', 'studentId'); end if;
  end if;
end $$;

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.update_profile(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_profile(text, text, text, text, text) to authenticated;

select 'Done. Now push the code.' as result;
