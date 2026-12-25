-- The Cancel button on the payment step: gives the held seat and the place on the code back at once.
-- Run in the Supabase SQL editor after 20-payments.sql, before pushing the code that goes with it. It can be run again without harm.

do $$ begin
  if to_regclass('app.holds') is null then raise exception 'Run 20-payments.sql first.'; end if;
end $$;

-- Only the caller's own hold. A registration that is already saved is not touched.
create or replace function public.cancel_hold(contest text) returns void language plpgsql security definer set search_path = '' as $$
declare me int := app.me();
begin
  delete from app.holds h where h.profile = me and h.contest_id = cancel_hold.contest;
end $$;

revoke all on function public.cancel_hold(text) from public, anon, authenticated;
grant execute on function public.cancel_hold(text) to authenticated;

select 'Done. People can cancel while they pay.' as result;
