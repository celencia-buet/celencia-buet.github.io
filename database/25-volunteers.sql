-- Volunteers. Only BUET Civil Engineering students can apply, read from their profile: the university, and 04 in the
-- student ID (2104018 is batch 21, Civil).
--   * They give their batch, section, Facebook link and the one event they are interested in.
--   * The admin selects people. Each event can have a Facebook group link, which only its selected volunteers can see.
--   * No kit or T-shirt comes from this yet.
-- Run in the Supabase SQL editor after 24-deadlines.sql, before pushing the code that goes with it.
-- It can be run again without harm. If any of 17 to 24 is ever run again, run this one after them.

do $$ begin
  if to_regprocedure('public.admin_set_final_day(date)') is null then raise exception 'Run 24-deadlines.sql first.'; end if;
  if to_regclass('app.vol_given') is not null then raise exception 'The parked volunteer draft is in this database. Nothing was changed. Send this message to Claude.'; end if;
end $$;

-- public_info already sends the settings to everyone, so the site knows when the form is open.
alter table app.settings add column if not exists volunteers_open boolean not null default false;

create table if not exists app.vol_events (
  id int primary key,
  name text not null check (length(name) between 2 and 80),
  link text not null default '' check (length(link) <= 320)    -- the Facebook group
);
create table if not exists app.volunteers (
  profile int primary key references app.profiles(number) on delete cascade,
  batch text not null check (batch in ('21', '22', '23', '24', '25')),
  section text not null check (section in ('A', 'B', 'C')),
  facebook text not null,
  event int not null references app.vol_events(id),
  selected boolean not null default false,
  applied_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['vol_events', 'volunteers'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('drop trigger if exists log on app.%I', t);
    execute format('create trigger log after insert or update or delete on app.%I for each row execute function app.log_change()', t);
  end loop;
end $$;

-- tools/restore.js has the same list, for backups made before this file.
insert into app.vol_events (id, name) values (1, 'Mechanics Mayhem'), (2, 'Poster Paradox'), (3, 'AI Datathon'), (4, 'House of Trusses'),
  (5, 'Paper Tower Challenge'), (6, 'Eco-Concrete'), (7, 'Draft It!'), (8, 'Brainy Blitz'), (9, 'Sports')
on conflict (id) do nothing;

---------------------------------------------------------------- participants

create or replace function app.buet_civil(p app.profiles) returns boolean language sql immutable set search_path = '' as $$
  select p.university like '%(BUET)' and p.student_id ~ '^[0-9]{2}04[0-9]{3}$' $$;

-- What the volunteer page and the card on My pass need. The group link is here only for someone who is selected.
create or replace function public.my_volunteer() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text := app.email(); p app.profiles; v app.volunteers;
begin
  select * into p from app.profiles x where x.email = v_email;
  if p.number is null then return null; end if;
  select * into v from app.volunteers x where x.profile = p.number;
  if v.profile is null and not app.buet_civil(p) then return null; end if;
  return jsonb_build_object(
    'events', (select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name) order by e.id) from app.vol_events e),
    'mine', case when v.profile is not null then jsonb_build_object('batch', v.batch, 'section', v.section, 'facebook', v.facebook, 'event', v.event, 'selected', v.selected,
      'link', case when v.selected then (select e.link from app.vol_events e where e.id = v.event) else '' end) end);
end $$;

-- answers: batch, section, facebook, event (its number). Applying again changes them, until the person is selected.
create or replace function public.apply_volunteer(answers jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  me int := app.me(); p app.profiles; v_fb text := app.social_link(answers ->> 'facebook', 'facebook'); v_event int;
begin
  if not (select s.volunteers_open from app.settings s) then perform app.fail('Volunteer applications are closed.'); end if;
  select * into p from app.profiles x where x.number = me;
  if not app.buet_civil(p) then perform app.fail('Only BUET Civil Engineering students can volunteer.'); end if;
  if coalesce(answers ->> 'batch', '') not in ('21', '22', '23', '24', '25') then perform app.fail('Choose your batch.', 'batch'); end if;
  if coalesce(answers ->> 'section', '') not in ('A', 'B', 'C') then perform app.fail('Choose your section.', 'section'); end if;
  if v_fb is null then perform app.fail('Paste the link to your Facebook profile, like facebook.com/your.name', 'facebook'); end if;
  select e.id into v_event from app.vol_events e where e.id::text = answers ->> 'event';
  if v_event is null then perform app.fail('Choose one event.', 'event'); end if;
  insert into app.volunteers as v (profile, batch, section, facebook, event) values (me, answers ->> 'batch', answers ->> 'section', v_fb, v_event)
  on conflict (profile) do update set batch = excluded.batch, section = excluded.section, facebook = excluded.facebook, event = excluded.event where not v.selected;
  if not found then perform app.fail('You are already selected. To change something, contact the organisers.'); end if;
end $$;

---------------------------------------------------------------- admin. Every change answers with the fresh lists.

create or replace function app.volunteer_lists() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'open', (select s.volunteers_open from app.settings s),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'link', e.link) order by e.id), '[]') from app.vol_events e),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', app.code(p.number), 'name', p.name, 'student_id', p.student_id, 'phone', p.phone, 'email', p.email,
        'batch', v.batch, 'section', v.section, 'facebook', v.facebook, 'event', v.event, 'selected', v.selected) order by v.applied_at, p.number), '[]')
      from app.volunteers v join app.profiles p on p.number = v.profile)) $$;

create or replace function public.admin_volunteers() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return app.volunteer_lists();
end $$;

create or replace function public.admin_open_volunteers(is_open boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  update app.settings set volunteers_open = coalesce(is_open, false) where only_row;
  return app.volunteer_lists();
end $$;

-- Selects these people for this event, or takes it back. Someone who has moved to another event since the list was loaded is left alone.
create or replace function public.admin_select_volunteers(event int, people text[], pick boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_event int := event;
begin
  perform app.require_role('admin');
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
  perform app.require_role('admin');
  if v_link <> '' then
    v_link := app.social_link(v_link, 'facebook');
    if v_link is null then perform app.fail('Paste the link to the Facebook group.', 'link'); end if;
  end if;
  update app.vol_events e set link = v_link where e.id = v_event;
  if not found then perform app.fail('This event is not on the list.'); end if;
  return app.volunteer_lists();
end $$;

---------------------------------------------------------------- history and backup: small changes inside older functions

do $$
declare d text; x record; t text;
begin
  for x in select * from (values
    ('app.history_kinds(text, text, jsonb, jsonb)', '''applications''', '''applications'', ''volunteers''', 20),
    ('public.admin_history(text, int, text, text, bigint)', '''ambassadors'', ''applications''', '''ambassadors'', ''applications'', ''volunteers''', 18)
  ) v(fn, old, new, made_in) loop
    d := pg_get_functiondef(x.fn::regprocedure);
    continue when position('''volunteers''' in d) > 0;
    if position(x.old in d) = 0 then raise exception '% was not as expected. Run % again, then the files after it.', x.fn, x.made_in; end if;
    execute replace(d, x.old, x.new);
  end loop;

  d := pg_get_functiondef('public.admin_backup()'::regprocedure);
  if position('''schema'', 25' in d) = 0 then
    if position('''schema'', 24' in d) = 0 then raise exception 'admin_backup was not as expected. Run 24-deadlines.sql again, then this file.'; end if;
    d := replace(d, '''schema'', 24', '''schema'', 25');
    foreach t in array array['vol_events', 'volunteers'] loop
      if position('app.' || t || ' x' in d) = 0 then
        d := replace(d, '''audit_log'',', format('%L, (select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from app.%I x),
      ''audit_log'',', t, t));
      end if;
    end loop;
    execute d;
  end if;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('my_volunteer', 'apply_volunteer', 'admin_volunteers', 'admin_open_volunteers', 'admin_select_volunteers', 'admin_set_group')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select 'Done. Push the code, then open the form under Admin, People, Volunteers.' as result;
