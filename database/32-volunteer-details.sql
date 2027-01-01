-- A selected volunteer can give their own section and Facebook link on My pass. For people the admin added without an application.
--   * Only those two can be changed. The team, and being selected, stay with the admin.
--   * Both are optional: what is left empty stays as it was.
-- Run in the Supabase SQL editor after 31-manage-volunteers.sql, before pushing the code that goes with it.
-- No new table or column, so the backup stays version 25. It changes nobody's data, and it can be run again without harm.

do $$ begin
  if to_regprocedure('public.admin_set_volunteer(text, integer)') is null then raise exception 'Run 31-manage-volunteers.sql first.'; end if;
end $$;

-- answers: section (only BUET Civil has them) and facebook.
create or replace function public.my_volunteer_details(answers jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me int := app.me(); p app.profiles; v_section text := coalesce(answers ->> 'section', ''); v_fb text := btrim(coalesce(answers ->> 'facebook', ''));
begin
  if not exists (select 1 from app.volunteers v where v.profile = me and v.selected) then perform app.fail('You are not a selected volunteer. Reload the page.'); end if;
  select * into p from app.profiles x where x.number = me;
  if not app.buet_civil(p) then v_section := ''; end if;
  if v_section not in ('', 'A', 'B', 'C') then perform app.fail('Choose your section.', 'section'); end if;
  if v_fb <> '' then
    v_fb := app.social_link(v_fb, 'facebook');
    if v_fb is null then perform app.fail('Paste the link to your Facebook profile, like facebook.com/your.name', 'facebook'); end if;
  end if;
  if v_section = '' and v_fb = '' then perform app.fail('Nothing to save yet.'); end if;
  update app.volunteers v set section = coalesce(nullif(v_section, ''), v.section), facebook = coalesce(nullif(v_fb, ''), v.facebook) where v.profile = me and v.selected;
end $$;

revoke all on function public.my_volunteer_details(jsonb) from public, anon, authenticated;
grant execute on function public.my_volunteer_details(jsonb) to authenticated;

select 'Done. Now push the code.' as result;
