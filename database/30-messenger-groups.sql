-- The group of a volunteer event can be a Messenger group: the invite link, like https://m.me/j/AbC123/. A Facebook group still works.
-- Run in the Supabase SQL editor after 29-volunteer-managers.sql. It can be run again without harm. If 25 or 29 is ever run again, run this one after it.

do $$ begin
  if to_regprocedure('app.need_event(integer)') is null then raise exception 'Run 29-volunteer-managers.sql first.'; end if;
end $$;

create or replace function app.group_link(url text) returns text language sql immutable set search_path = '' as $$
  select coalesce(app.social_link(url, 'facebook'), 'https://' || (regexp_match(btrim(url),
    '^(?:https?://)?((?:m\.me/j/|(?:www\.)?messenger\.com/)[^\s"<>]+)$', 'i'))[1])
  where length(url) <= 300 $$;

-- Same as 29-volunteer-managers.sql, except which links it takes.
create or replace function public.admin_set_group(event int, link text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event int := event; v_link text := btrim(coalesce(link, ''));
begin
  perform app.need_event(v_event);
  if v_link <> '' then
    v_link := app.group_link(v_link);
    if v_link is null then perform app.fail('Paste the invite link of the Messenger group, like https://m.me/j/...', 'link'); end if;
  end if;
  update app.vol_events e set link = v_link where e.id = v_event;
  if not found then perform app.fail('This event is not on the list.'); end if;
  return app.volunteer_lists();
end $$;

revoke all on all functions in schema app from public, anon, authenticated;

select 'Done. Messenger links can be saved now.' as result;
