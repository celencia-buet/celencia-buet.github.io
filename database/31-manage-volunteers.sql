-- Only the admin selects, adds, moves or removes volunteers. A volunteer manager can look at the list and the group link of their events.
--   * The admin can add anyone with a CEL ID as a volunteer, from their page, also when the form is closed and without an application.
--     Someone added this way has no section or Facebook link, so those may be empty now. The form still asks for them.
-- Run in the Supabase SQL editor after 30-messenger-groups.sql, before pushing the code that goes with it.
-- It changes nobody's data, and it can be run again without harm. If 25, 29 or 30 is ever run again, run this one after it.
-- No new table or column, so the backup stays version 25.

do $$ begin
  if to_regprocedure('app.group_link(text)') is null then raise exception 'Run 30-messenger-groups.sql first.'; end if;
end $$;

alter table app.volunteers drop constraint if exists volunteers_batch_check;
alter table app.volunteers add constraint volunteers_batch_check check (batch in ('', '21', '22', '23', '24', '25'));
alter table app.volunteers drop constraint if exists volunteers_section_check;
alter table app.volunteers add constraint volunteers_section_check check (section in ('', 'A', 'B', 'C'));

-- Puts a person in a team, or moves them to it. Without an event they are taken out: an application stays on the list, not selected.
create or replace function public.admin_set_volunteer(person text, event int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_event int := event; n int; v_batch text;
begin
  perform app.require_role('admin');
  n := app.number_of(person);
  if n is null then perform app.fail('This profile no longer exists.'); end if;
  if v_event is null then
    delete from app.volunteers v where v.profile = n and v.facebook = '';      -- added by the admin, never applied
    update app.volunteers v set selected = false where v.profile = n and v.selected;
    return app.volunteer_lists();
  end if;
  if not exists (select 1 from app.vol_events e where e.id = v_event) then perform app.fail('Choose a team.', 'event'); end if;
  select left(app.buet_id(p.student_id), 2) into v_batch from app.profiles p where p.number = n and app.buet_civil(p);
  if v_batch is null or v_batch not in ('21', '22', '23', '24', '25') then v_batch := ''; end if;
  insert into app.volunteers as v (profile, batch, section, facebook, event, selected) values (n, v_batch, '', '', v_event, true)
  on conflict (profile) do update set event = excluded.event, selected = true where v.event <> excluded.event or not v.selected;
  return app.volunteer_lists();
end $$;

-- Same as 29-volunteer-managers.sql, for the admin only. Taking back someone who never applied removes them from the list.
create or replace function public.admin_select_volunteers(event int, people text[], pick boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_event int := event;
begin
  perform app.require_role('admin');
  if pick is null then perform app.fail('Choose selected or not.'); end if;
  if not exists (select 1 from app.volunteers v where v.event = v_event and app.code(v.profile) = any(people)) then
    perform app.fail('They have changed their event. Press Refresh.');
  end if;
  if not pick then   -- added by the admin, never applied: nothing to keep
    delete from app.volunteers v where v.event = v_event and v.facebook = '' and app.code(v.profile) = any(people);
  end if;
  update app.volunteers v set selected = pick where v.event = v_event and v.selected <> pick and app.code(v.profile) = any(people);
  return app.volunteer_lists();
end $$;

-- Same as 30-messenger-groups.sql, for the admin only.
create or replace function public.admin_set_group(event int, link text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event int := event; v_link text := btrim(coalesce(link, ''));
begin
  perform app.require_role('admin');
  if v_link <> '' then
    v_link := app.group_link(v_link);
    if v_link is null then perform app.fail('Paste the invite link of the Messenger group, like https://m.me/j/...', 'link'); end if;
  end if;
  update app.vol_events e set link = v_link where e.id = v_event;
  if not found then perform app.fail('This event is not on the list.'); end if;
  return app.volunteer_lists();
end $$;

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.admin_set_volunteer(text, integer) from public, anon, authenticated;
grant execute on function public.admin_set_volunteer(text, integer) to authenticated;

select 'Done. Now push the code.' as result;
