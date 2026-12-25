-- The ambassador application with proper questions instead of a CV:
--   * what people answer is kept in applications.answers (department, links, club role, experience, reach);
--   * the text of the page (what you get, what you will do, contacts) is typed by the admin, in call_setup.page;
--   * the Google Form is now for a photo, and only selected people get it, after the results are published.
-- Run in the Supabase SQL editor after 18-ambassador-call.sql, before pushing the code that goes with it.
-- It can be run again without harm. If 18 is ever run again, run this one after it.

do $$
begin
  if to_regclass('app.applications') is null then raise exception 'Run 18-ambassador-call.sql first.'; end if;
  if not exists (select 1 from information_schema.columns c where c.table_schema = 'app' and c.table_name = 'call_setup' and c.column_name = 'page') then
    alter table app.call_setup add column page jsonb not null default '{}';
    update app.call_setup set page = jsonb_build_object('todo', E'Tell your campus about CELENCIA\nShare our posts and updates\nHelp your friends register');
  end if;
end $$;
alter table app.applications add column if not exists answers jsonb not null default '{}';

---------------------------------------------------------------- cleaning what is typed

-- "facebook.com/x" becomes "https://facebook.com/x". Null when it is not a link to that site, so nothing else can become a button.
create or replace function app.social_link(url text, site text) returns text language sql immutable set search_path = '' as $$
  select 'https://' || (regexp_match(btrim(coalesce(url, '')),
    '^(?:https?://)?((?:[a-z0-9-]+\.)*' || case site when 'facebook' then '(?:facebook\.com|fb\.com|fb\.me)' else 'linkedin\.com' end || '/[^\s"<>]+)$', 'i'))[1]
  where length(url) <= 300 $$;

create or replace function app.check_page(p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare k text; v text; r jsonb := '{}';
begin
  foreach k in array array['get', 'todo', 'email', 'fb', 'phones'] loop
    v := btrim(regexp_replace(coalesce(p ->> k, ''), E'\r', '', 'g'), E' \n\t');
    if length(v) > 1000 then perform app.fail('Keep it under 1000 characters.', 'page_' || k); end if;
    if v <> '' and k = 'email' and v !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then perform app.fail('Enter a valid email address.', 'page_email'); end if;
    if v <> '' and k = 'fb' then
      v := app.social_link(v, 'facebook');
      if v is null then perform app.fail('Paste the link to the Facebook page.', 'page_fb'); end if;
    end if;
    if v <> '' then r := r || jsonb_build_object(k, v); end if;
  end loop;
  return r;
end $$;

---------------------------------------------------------------- participants

-- The one in 18, with the page's text.
create or replace function public.public_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'only_row' from app.settings s),
    'universities', (select coalesce(jsonb_agg(name order by name), '[]') from app.universities where approved),
    'contests', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('seats_taken',
                   case when c.seat_limit is not null then (select count(*) from app.entries e
                     where e.contest_id = c.id and e.pay_status <> 'rejected') end,
                   'tool', case when c.id = (select t.contest from app.truss_setup t) then 'queue' end) order by c.sort, c.name), '[]') from app.contests c),
    'call', (select jsonb_build_object('opens', s.opens_at, 'closes', s.closes_at, 'published', s.published_at is not null, 'page', s.page)
             from app.call_setup s where s.opens_at is not null),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'text', n.heading, 'heading', n.heading, 'body', n.body,
                  'important', n.important, 'made_at', n.made_at) order by n.id desc), '[]')
                from (select * from app.notices order by id desc limit 30) n))
$$;

-- The caller's own application. The result is here only once published, and the photo form only for a selected person.
create or replace function public.my_call() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text := app.email(); n int; s app.call_setup; a app.applications; yes boolean;
begin
  select p.number into n from app.profiles p where p.email = v_email;
  if n is null then return null; end if;
  select * into a from app.applications x where x.profile = n;
  if a.profile is null then return null; end if;
  select * into s from app.call_setup;
  yes := s.published_at is not null
    and (coalesce(a.choice, '') = 'yes' or exists (select 1 from app.ambassadors b where b.profile = n and b.kind = 'amb'));
  return jsonb_build_object('year', a.year, 'why', a.why, 'answers', a.answers,
    'form_url', case when yes then s.form_url end,
    'result', case when s.published_at is null then null when yes then 'yes' else 'no' end);
end $$;

-- Applying again while the call is open changes the answers.
-- answers: year, department, facebook, linkedin, whatsapp (empty: the number on the profile), role, club, before (Yes or No), before_text, reach, why
drop function if exists public.apply_ambassador(text, text);
create or replace function public.apply_ambassador(answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me int := app.me(); s app.call_setup; r jsonb;
  v_year text := answers ->> 'year';
  v_dept text := app.plain(answers ->> 'department');
  v_fb text := app.social_link(answers ->> 'facebook', 'facebook');
  v_li text := btrim(coalesce(answers ->> 'linkedin', ''));
  v_wa text := btrim(coalesce(answers ->> 'whatsapp', ''));
  v_role text := answers ->> 'role';
  v_club text := app.plain(answers ->> 'club');
  v_before text := answers ->> 'before';
  v_text text := btrim(regexp_replace(coalesce(answers ->> 'before_text', ''), E'\r', '', 'g'));
  v_reach text := answers ->> 'reach';
  w text := btrim(regexp_replace(coalesce(answers ->> 'why', ''), E'\r', '', 'g'));
begin
  select * into s from app.call_setup;
  if s.opens_at is null or now() < s.opens_at then perform app.fail('Applications have not opened yet.'); end if;
  if s.published_at is not null or now() > s.closes_at then perform app.fail('Applications are closed.'); end if;
  if length(v_dept) not between 2 and 80 then perform app.fail('Choose your department.', 'department'); end if;
  if v_year is null or v_year not in ('1st', '2nd', '3rd', '4th', '5th', 'Masters') then perform app.fail('Choose your year.', 'year'); end if;
  if v_fb is null then perform app.fail('Paste the link to your Facebook profile, like facebook.com/your.name', 'facebook'); end if;
  if v_li <> '' then
    v_li := app.social_link(v_li, 'linkedin');
    if v_li is null then perform app.fail('Paste the link to your LinkedIn profile, or leave it empty.', 'linkedin'); end if;
  end if;
  if v_wa <> '' then
    v_wa := app.phone(v_wa);
    if v_wa is null then perform app.fail('Enter an 11 digit Bangladeshi mobile number.', 'whatsapp'); end if;
  end if;
  if v_role is null or v_role not in ('None', 'Member', 'Executive', 'Top post') then perform app.fail('Choose your role.', 'role'); end if;
  if v_role = 'None' then v_club := '';
  elsif length(v_club) not between 2 and 100 then perform app.fail('Write the name of your club or chapter.', 'club'); end if;
  if v_reach is null or v_reach not in ('Under 50', '50 to 150', 'More than 150') then perform app.fail('Choose how many.', 'reach'); end if;
  if v_before is null or v_before not in ('Yes', 'No') then perform app.fail('Choose yes or no.', 'before'); end if;
  if v_before = 'No' then v_text := '';
  elsif length(v_text) not between 3 and 300 then perform app.fail('Write where, in under 300 characters.', 'before_text'); end if;
  if length(w) < 10 then perform app.fail('Write a sentence or two.', 'why'); end if;
  if length(w) > 600 then perform app.fail('Keep it under 600 characters.', 'why'); end if;
  r := jsonb_build_object('department', v_dept, 'facebook', v_fb, 'linkedin', v_li, 'whatsapp', v_wa, 'role', v_role, 'club', v_club,
    'before', v_before, 'before_text', v_text, 'reach', v_reach);
  insert into app.applications as a (profile, year, why, answers) values (me, v_year, w, r)
  on conflict (profile) do update set year = excluded.year, why = excluded.why, answers = excluded.answers;
end $$;

---------------------------------------------------------------- admin

create or replace function public.admin_applications() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role('admin');
  return jsonb_build_object(
    'setup', (select to_jsonb(s) - 'only_row' from app.call_setup s),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', app.code(p.number), 'name', p.name, 'university', p.university,
        'phone', p.phone, 'email', p.email, 'year', a.year, 'why', a.why, 'answers', a.answers, 'choice', a.choice, 'at', a.applied_at)
        order by a.applied_at, p.number), '[]')
      from app.applications a join app.profiles p on p.number = a.profile));
end $$;

-- changes may hold any of: opens, closes, form_url (the photo form), page
create or replace function public.admin_set_call(changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s app.call_setup;
begin
  perform app.require_role('admin');
  select * into s from app.call_setup for update;
  if changes ? 'opens' then s.opens_at := nullif(changes ->> 'opens', '')::timestamptz; end if;
  if changes ? 'closes' then s.closes_at := nullif(changes ->> 'closes', '')::timestamptz; end if;
  if changes ? 'form_url' then s.form_url := app.check_form(changes ->> 'form_url'); end if;
  if changes ? 'page' then s.page := app.check_page(changes -> 'page'); end if;
  if (changes ? 'opens' or changes ? 'closes') then
    if s.published_at is not null then perform app.fail('The results are published, so the dates cannot change.'); end if;
    if s.opens_at is null or s.closes_at is null then perform app.fail('Choose both dates.', 'closes'); end if;
    if s.closes_at <= s.opens_at then perform app.fail('The last day must be after the first.', 'closes'); end if;
  end if;
  update app.call_setup set opens_at = s.opens_at, closes_at = s.closes_at, form_url = s.form_url, page = s.page where only_row;
end $$;

-- Supabase refuses an update without "where" when it comes from the website. An earlier copy of file 18 had one here.
do $$
declare d text := pg_get_functiondef('public.admin_publish_call(int)'::regprocedure);
begin
  if position('published_at = now();' in d) > 0 then execute replace(d, 'published_at = now();', 'published_at = now() where only_row;'); end if;
end $$;

-- The full backup already copies whole rows, so only its version changes (the restore tool reads it).
do $$
declare d text := pg_get_functiondef('public.admin_backup()'::regprocedure);
begin
  if position('''schema'', 19' in d) = 0 then
    if position('''schema'', 18' in d) = 0 then raise exception 'admin_backup was not as expected.'; end if;
    execute replace(d, '''schema'', 18', '''schema'', 19');
  end if;
end $$;

---------------------------------------------------------------- permissions

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.apply_ambassador(jsonb) from public, anon, authenticated;
grant execute on function public.apply_ambassador(jsonb) to authenticated;

select 'Done. The ambassador questions are in.' as result;
