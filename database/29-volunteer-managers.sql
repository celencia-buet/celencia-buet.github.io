-- A new role: the volunteer manager. They see who applied for the events you tick for them, select people, and set the group link.
--   * They cannot open or close the form, and see nothing else on the site: no payments, contests, other people or settings.
--   * They do not see email addresses. The history shows who selected whom.
-- Run in the Supabase SQL editor after 28-edit-profile.sql, before pushing the code that goes with it.
-- No new table or column (their events are in staff.contests), so the backup stays version 25.
-- It can be run again without harm. If 14, 15, 20 or 25 is ever run again, run this one after it.

do $$ begin
  if to_regprocedure('public.admin_select_volunteers(integer, text[], boolean)') is null then raise exception 'Run 25-volunteers.sql first.'; end if;
end $$;

alter table app.staff drop constraint if exists staff_role_check;
alter table app.staff add constraint staff_role_check
  check (role in ('admin', 'payments', 'volunteer', 'helpdesk', 'truss_desk', 'truss_station', 'vol_manager'));

-- Same as 20-payments.sql, with the new role. contests holds a checker's contests, or a volunteer manager's event numbers.
create or replace function public.add_staff(email text, role text, contests text[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := lower(app.plain(email)); list text[];
begin
  perform app.require_role('admin');
  if v !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then perform app.fail('Enter a valid email address.', 'email'); end if;
  if role is null or role not in ('admin', 'payments', 'volunteer', 'helpdesk', 'truss_desk', 'truss_station', 'vol_manager')
    then perform app.fail('Choose a role.', 'role'); end if;
  if v = app.email() and role <> 'admin' then perform app.fail('You cannot remove your own admin access.'); end if;
  if role = 'payments' then
    select array_agg(c.id order by c.sort, c.id) into list from app.contests c where c.id = any(add_staff.contests);
    if list is null then perform app.fail('Choose at least one contest.', 'contests'); end if;
  elsif role = 'vol_manager' then
    select array_agg(e.id::text order by e.id) into list from app.vol_events e where e.id::text = any(add_staff.contests);
    if list is null then perform app.fail('Choose at least one event.', 'contests'); end if;
  end if;
  insert into app.staff as s (email, role, contests) values (v, add_staff.role, list)
  on conflict on constraint staff_pkey do update set role = excluded.role, contests = excluded.contests;
end $$;

-- May the person signed in work with the volunteers of this event? The admin: all. A manager: the ticked ones.
create or replace function app.manages_event(n int) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from app.staff s where s.email = app.email()
    and (s.role = 'admin' or (s.role = 'vol_manager' and n::text = any(s.contests)))) $$;

create or replace function app.need_event(n int) returns void language plpgsql stable set search_path = '' as $$
begin
  perform app.require_role('admin', 'vol_manager');
  if not app.manages_event(n) then raise exception 'You do not have access to this event.' using errcode = '42501'; end if;
end $$;

-- Same as 25-volunteers.sql, with only the events the person may see. Emails are for the admin.
create or replace function app.volunteer_lists() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'open', (select s.volunteers_open from app.settings s),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'link', e.link) order by e.id), '[]') from app.vol_events e where app.manages_event(e.id)),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', app.code(p.number), 'name', p.name, 'student_id', p.student_id, 'phone', p.phone,
        'email', case when (select s.role from app.staff s where s.email = app.email()) = 'admin' then p.email else '' end,
        'batch', v.batch, 'section', v.section, 'facebook', v.facebook, 'event', v.event, 'selected', v.selected) order by v.applied_at, p.number), '[]')
      from app.volunteers v join app.profiles p on p.number = v.profile
      where v.event in (select e.id from app.vol_events e where app.manages_event(e.id)))) $$;

create or replace function public.admin_volunteers() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin', 'vol_manager');
  return app.volunteer_lists();
end $$;

create or replace function public.admin_select_volunteers(event int, people text[], pick boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_event int := event;
begin
  perform app.need_event(v_event);
  if pick is null then perform app.fail('Choose selected or not.'); end if;
  if not exists (select 1 from app.volunteers v where v.event = v_event and app.code(v.profile) = any(people)) then
    perform app.fail('They have changed their event. Press Refresh.');
  end if;
  update app.volunteers v set selected = pick where v.event = v_event and v.selected <> pick and app.code(v.profile) = any(people);
  return app.volunteer_lists();
end $$;

create or replace function public.admin_set_group(event int, link text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event int := event; v_link text := btrim(coalesce(link, ''));
begin
  perform app.need_event(v_event);
  if v_link <> '' then
    v_link := app.social_link(v_link, 'facebook');
    if v_link is null then perform app.fail('Paste the link to the Facebook group.', 'link'); end if;
  end if;
  update app.vol_events e set link = v_link where e.id = v_event;
  if not found then perform app.fail('This event is not on the list.'); end if;
  return app.volunteer_lists();
end $$;

revoke all on all functions in schema app from public, anon, authenticated;

select 'Done. Now push the code.' as result;
