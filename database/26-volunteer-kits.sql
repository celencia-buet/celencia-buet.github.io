-- A selected volunteer gets a kit and a T-shirt, like someone with a confirmed payment.
-- Run in the Supabase SQL editor after 25-volunteers.sql. No new table, so the backup stays version 25.
-- It can be run again without harm. If 14, 16 or 25 is ever run again, run this one after it.

do $$ begin
  if to_regprocedure('public.admin_select_volunteers(integer, text[], boolean)') is null then raise exception 'Run 25-volunteers.sql first.'; end if;
end $$;

-- Same as 14-receiving.sql, with volunteers.
create or replace function app.paid(n int) returns text language sql stable set search_path = '' as $$
  select case when bool_or(e.pay_status = 'verified') or exists (select 1 from app.volunteers v where v.profile = n and v.selected) then 'yes'
    when count(*) > 0 then 'pending' else 'no' end
  from app.members m join app.entries e on e.id = m.entry_id
  where m.profile = n and m.status = 'accepted' $$;

-- One change inside the list for the stations. The rest stays, because CEL-00001 has its own change in there.
do $$
declare d text := pg_get_functiondef('public.kit_list()'::regprocedure);
begin
  if position('app.volunteers' in d) = 0 then
    if position('coalesce(paid.v, ''no'')' in d) = 0 then raise exception 'kit_list was not as expected. Run 16-registration-checks.sql again, then this file.'; end if;
    execute replace(d, 'coalesce(paid.v, ''no'')',
      'case when exists (select 1 from app.volunteers vol where vol.profile = p.number and vol.selected) then ''yes'' else coalesce(paid.v, ''no'') end');
  end if;
end $$;

-- The name this contest has on the rest of the site.
update app.vol_events set name = 'ResilAIence: The AI Datathon' where id = 3 and name = 'AI Datathon';

revoke all on all functions in schema app from public, anon, authenticated;

select 'Done. Selected volunteers now get a kit and a T-shirt.' as result;
