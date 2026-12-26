-- Tests for 23-files.sql. Runs after tests-edit.sql, on the database it leaves behind (people 70001 to 70012, contests p1 to p3 and e1).
\o /dev/null
\ir ../23-files.sql
\ir ../23-files.sql
reset role; select t.as(null);
delete from app.entries; delete from app.holds; delete from app.ambassadors; delete from app.applications;
update app.settings set registration_opens = null, registration_closes = null, answers_editable_until = now() + interval '1 day', code_mode = 'now';
insert into app.contests (id, name, type, max_members, fee, open, tba, sort, fields) values ('f1', 'File One', 'solo', 1, 200, false, false, 96,
  '[{"id": "q1", "label": "Title", "required": true}, {"id": "q2", "label": "Poster file", "required": true, "file": true}]');
insert into app.pay_numbers (contest_id, method, number) values ('f1', 'bKash', '+8801711111111');
-- plays the script in Google: signs what it was asked to save
create function t.proof(tick jsonb, drive text, size int) returns text language sql security definer as
  $$ select app.hmac(concat_ws('|', 'got', tick ->> 'id', drive, size, 'folder1'), (select key from app.drive)) $$;
create function t.send(place text, field text, drive text, thumb text default null) returns jsonb language plpgsql as $$
declare k jsonb := public.file_ticket(place, field, 'my file.pdf', 1000);
begin return public.file_received((k ->> 'id')::uuid, drive, 'folder1', 1000, t.proof(k, drive, 1000), thumb); end $$;
create function t.join(trx text) returns jsonb language plpgsql as $$
begin perform public.hold_registration('f1', null, '{}', '{"q1": "T"}', ''); return public.register_held('f1', null, '{}', '{"q1": "T", "q2": "made-up"}', 'bKash', '01755000001', trx, '01711111111'); end $$;
create function t.confirm(trx text) returns void language sql security definer as $$ update app.entries set pay_status = 'verified' where pay_trx = trx $$;
create function t.f(trx text) returns text language sql security definer as $$ select f.drive_id from app.entries e join app.files f on f.id::text = e.info ->> 'q2' where e.pay_trx = trx $$;
grant execute on function t.proof(jsonb, text, int), t.send(text, text, text, text), t.join(text), t.f(text) to anon, authenticated;

select t.ok(app.hmac('what do ya want for nothing?', 'Jefe') = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', 'the signature is the usual one (RFC 4231)');
select t.ok(app.hmac('Test Using Larger Than Block-Size Key - Hash Key First', repeat(convert_from('\x61', 'UTF8'), 131)) = encode(sha256(
  (select string_agg(set_byte('\x00'::bytea, 0, get_byte(sha256(convert_to(repeat('a', 131), 'UTF8')) || decode(repeat('00', 32), 'hex'), n) # 92), ''::bytea order by n) from generate_series(0, 63) n)
  || sha256((select string_agg(set_byte('\x00'::bytea, 0, get_byte(sha256(convert_to(repeat('a', 131), 'UTF8')) || decode(repeat('00', 32), 'hex'), n) # 54), ''::bytea order by n) from generate_series(0, 63) n)
  || convert_to('Test Using Larger Than Block-Size Key - Hash Key First', 'UTF8'))), 'hex'), 'also with a long key');

-- connecting the Drive
set role anon;
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 10)', 'permission denied', 'a visitor gets no ticket');
select t.fails('select admin_files()', 'permission denied', 'and sees no files');
reset role; set role authenticated;
select t.as('p1@x.com');
select t.fails('select admin_set_drive(''x'', ''y'')', 'do not have access', 'a participant cannot connect a Drive');
select t.fails('select admin_files()', 'do not have access', 'or list the files');
select t.fails('select admin_unlock_files(1, true)', 'do not have access', 'or unlock one');
select t.fails('select admin_drive_ping()', 'do not have access', 'or ask for a test ticket');
select t.fails('select admin_drop_photos()', 'do not have access', 'or delete photos');
select t.fails('select key from app.drive', 'permission denied', 'or read the key');
select t.as('admin@x.com');
select t.fails('select admin_set_contest_open(''f1'', true)', 'Connect your Google Drive', 'a contest with a file cannot open without a Drive');
select t.fails('select admin_set_drive(''https://evil.example/macros/s/aaaaaaaaaaaaaaaaaaaaaaaa/exec'', repeat(''a'', 64))', 'Web app URL', 'only a script at Google');
select t.fails('select admin_set_drive(''https://script.google.com/macros/s/aaaaaaaaaaaaaaaaaaaaaaaa/exec'', '''')', 'KEY', 'the key is needed the first time');
select admin_set_drive(' https://script.google.com/macros/s/aaaaaaaaaaaaaaaaaaaaaaaa/exec ', repeat('ab12', 16));
select admin_set_drive('https://script.google.com/macros/s/bbbbbbbbbbbbbbbbbbbbbbbb/exec', '');
select t.ok(admin_files() ->> 'url' like '%/bbbb%' and position(repeat('ab12', 4) in admin_files()::text) = 0, 'the address can change alone, and the key is never shown');
select t.ok(admin_drive_pong((k ->> 'id')::uuid, 'nonsense') = false, 'a wrong answer from the Drive is noticed') from admin_drive_ping() k;
reset role;
select t.ok(k ->> 's' = app.hmac(k ->> 't', repeat('ab12', 16)) and (k ->> 't')::jsonb ->> 'ping' = 'true' and ((k ->> 't')::jsonb ->> 'until')::bigint > extract(epoch from now()), 'a ticket is signed and has a time limit')
  from (select app.ticket('{"ping": true}') k) x;
select t.ok(admin_drive_pong('00000000-0000-0000-0000-000000000001', app.hmac('ping|00000000-0000-0000-0000-000000000001', repeat('ab12', 16))), 'and a right one is accepted');
set role authenticated;
select admin_set_contest_open('f1', true);

-- sending while signing up
select t.as('p1@x.com');
select t.fails('select hold_registration(''f1'', null, ''{}'', ''{"q1": "T", "q2": "00000000-0000-0000-0000-000000000000"}'', '''')', 'Send this file first', 'nobody goes on to pay without the file, whatever the form says');
select t.fails('select file_ticket(''f1'', ''q1'', ''a.pdf'', 10)', 'does not ask', 'only for a file question');
select t.fails('select file_ticket(''nope'', ''q2'', ''a.pdf'', 10)', 'does not ask', 'and a real contest');
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 30000001)', 'too big', 'and up to 30 MB');
select t.ok((k ->> 't')::jsonb ->> 'folder' = 'File One' and (k ->> 't')::jsonb ->> 'name' = 'CEL-70001 Payer 1, Poster file', 'the ticket has the folder and a name with the ID') from file_ticket('f1', 'q2', 'a.pdf', 10) k;
select t.fails('select file_received((file_ticket(''f1'', ''q2'', ''a.pdf'', 10) ->> ''id'')::uuid, ''X1'', ''folder1'', 1000, ''0000'')', 'could not be confirmed', 'a made-up proof is refused');
select t.fails('select hold_registration(''f1'', null, ''{}'', ''{"q1": "T"}'', '''')', 'Send this file first', 'so it still counts as missing');
select t.ok(t.send('f1', 'q2', 'D1') is null, 'the first file replaces nothing');
select t.ok(((t.send('f1', 'q2', 'D2') ->> 't')::jsonb -> 'trash') = '["D1"]', 'the second one gives a ticket to put the first in the trash');
select t.ok(jsonb_array_length(my_page() -> 'files') = 1 and my_page() #>> '{files,0,name}' = 'my file.pdf' and position('D2' in my_page()::text) = 0, 'the person sees the one we have');
select t.as('p2@x.com');
select t.ok(my_page() -> 'files' = '[]', 'and nobody else''s');
create temp table k1 as select file_ticket('f1', 'q2', 'b.pdf', 1000) k;
select t.as('p3@x.com');
select t.fails('select file_received((k ->> ''id'')::uuid, ''D9'', ''folder1'', 1000, t.proof(k, ''D9'', 1000)) from k1', 'not known', 'a ticket belongs to one person');
select t.as('p2@x.com');
select t.fails('select file_received((k ->> ''id'')::uuid, ''D8'', ''folder1'', 1000, t.proof(k, ''D9'', 1000)) from k1', 'could not be confirmed', 'and a proof to one file');

-- registering, replacing, locking
select t.as('p1@x.com');
select t.join('FILETRX001');
select t.ok(t.f('FILETRX001') = 'D2', 'the entry has the file that arrived, not what the form said');
select t.send('f1', 'q2', 'D3');
select t.ok(t.f('FILETRX001') = 'D3', 'it can be replaced while the payment is checked');
select update_answers((my_page() #>> '{entries,0,id}')::int, '{"q1": "New title", "q2": "made-up"}');
select t.ok(t.f('FILETRX001') = 'D3' and my_page() #>> '{entries,0,info,q1}' = 'New title', 'other answers change without touching the file');
create temp table k2 as select file_ticket('f1', 'q2', 'late.pdf', 1000) k;
reset role; select t.confirm('FILETRX001'); set role authenticated;
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 10)', 'locked', 'a confirmed payment locks the file');
select file_received((k ->> 'id')::uuid, 'D4', 'folder1', 1000, t.proof(k, 'D4', 1000)) from k2;
select t.ok(t.f('FILETRX001') = 'D4', 'a file already on its way at that moment still counts');
select t.as('admin@x.com');
select admin_unlock_files((select (x ->> 'id')::int from jsonb_array_elements(admin_data() -> 'entries') x where x ->> 'pay_trx' = 'FILETRX001'), true);
select admin_fix_entry((select (x ->> 'id')::int from jsonb_array_elements(admin_data() -> 'entries') x where x ->> 'pay_trx' = 'FILETRX001'), null, '{"q1": "Fixed"}', 'bKash', '01755000001', 'FILETRX001', '01711111111', 200, 0);
select t.ok(t.f('FILETRX001') = 'D4', 'fixing an entry keeps its file');
reset role; update app.settings set answers_editable_until = now() - interval '1 day'; set role authenticated;
select t.as('p1@x.com');
select t.ok(my_page() #>> '{entries,0,payment,files_open}' = 'true', 'the person sees that it is unlocked');
select t.ok(((t.send('f1', 'q2', 'D5') ->> 't')::jsonb -> 'trash') = '["D4"]' and t.f('FILETRX001') = 'D5', 'unlocked, it can be replaced, also after the last day for answers');
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 10)', 'locked', 'once, and then it is locked again');
select t.as('p2@x.com'); select t.send('f1', 'q2', 'E1'); select t.join('FILETRX002');
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 10)', 'time to change', 'an unconfirmed one cannot be replaced after the last day');
select t.as('p3@x.com');
reset role; update app.contests set open = false where id = 'f1'; set role authenticated;
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 10)', 'not open', 'a closed contest takes no files');
select t.as('admin@x.com');
select t.ok((select count(*) from jsonb_array_elements(admin_files() -> 'files') f where f ->> 'place' = 'f1') = 2 and admin_files() #>> '{files,0,drive}' is not null, 'the admin sees one file for each person');
select t.fails('select admin_save_contest(''f1'', ''{"name": "File One", "type": "solo", "fee": 200, "fields": [{"id": "q1", "label": "Title"}, {"id": "q2", "label": "Poster file"}]}'', false)', 'cannot be removed', 'a file question with files does not become a text one');
select admin_save_contest('f1', '{"name": "File One", "type": "solo", "fee": 200, "fields": [{"id": "q1", "label": "Title"}, {"id": "q2", "label": "Poster file", "file": true, "required": true}, {"id": "q3", "label": "Extra", "file": true}]}', false);
reset role; select t.ok((select fields @> '[{"id": "q3", "file": true}]' from app.contests where id = 'f1'), 'the editor saves a file question'); set role authenticated;
-- too many
select t.as('p4@x.com');
reset role; update app.contests set open = true where id = 'f1'; set role authenticated;
select count(file_ticket('f1', 'q2', 'a.pdf', 10)) from generate_series(1, 20);
select t.fails('select file_ticket(''f1'', ''q2'', ''a.pdf'', 10)', 'many files', 'at most 20 tickets an hour');

-- the ambassador's photo
reset role; select t.window('-1 day', '1 day'); update app.call_setup set published_at = null; set role authenticated;
select t.as('p5@x.com');
select t.fails('select apply_ambassador(t.ans())', 'photo first', 'an application needs a photo');
select t.send('call', 'photo', 'P5', 'data:image/jpeg;base64,AAAA');
select apply_ambassador(t.ans());
select t.as('p6@x.com'); select t.send('call', 'photo', 'P6', 'javascript:alert(1)'); select apply_ambassador(t.ans());
select t.send('call', 'photo', 'P6b', 'data:image/jpeg;base64,BBBB');
select t.as('p7@x.com'); select t.send('call', 'photo', 'P7');
select t.as('admin@x.com');
select t.ok((select string_agg(f ->> 'drive' || coalesce(f ->> 'thumb', ''), ',' order by f ->> 'drive') from jsonb_array_elements(admin_files() -> 'files') f where f ->> 'place' = 'call')
  = 'P5data:image/jpeg;base64,AAAA,P6bdata:image/jpeg;base64,BBBB,P7', 'the newest photo of each, with a small picture only if it is one');
select admin_choose('CEL-70005', 'yes');
select t.fails('select admin_drop_photos()', 'Publish the results', 'photos stay until the results are out');
reset role; select t.window('-2 days', '-1 minute'); set role authenticated;
select t.as('p7@x.com'); select t.fails('select file_ticket(''call'', ''photo'', ''a.jpg'', 10)', 'closed', 'no photo after the last day');
select t.as('admin@x.com'); select admin_publish_call(5);
create temp table k3 as select admin_drop_photos() k;
select t.ok((k ->> 't')::jsonb -> 'trash' = '["P6b", "P7"]', 'then only those of people who were not selected go') from k3;
select t.fails('select admin_photos_dropped(k ->> ''t'', k ->> ''s'', ''no'') from k3', 'did not confirm', 'not before the Drive says so');
reset role;
select t.ok(admin_photos_dropped(k ->> 't', k ->> 's', app.hmac('trash|' || ((k ->> 't')::jsonb ->> 'id'), repeat('ab12', 16))) = 2, 'then they are forgotten here too') from k3;
set role authenticated;
select t.ok(admin_drop_photos() is null, 'and none are left');
select t.ok(admin_backup() ->> 'schema' = '23' and not admin_backup() -> 'tables' ? 'drive' and position(repeat('ab12', 4) in admin_backup()::text) = 0 and jsonb_array_length(admin_backup() #> '{tables,files}') > 3, 'the backup has the files list, never the key');
reset role;
select t.ok(not exists (select 1 from app.audit_log a where position(repeat('ab12', 4) in coalesce(a.new_row, '{}')::text) > 0), 'the key is not in the history either');
select t.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(file_|admin_)' and has_function_privilege('anon', p.oid, 'execute')), 'visitors can call none of it');
select t.ok(not exists (select 1 from pg_proc p, regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '((?:\mupdate\s+app\.|\mdelete\s+from\s+app\.)[^;]*)', 'gi') m
  where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and m[1] !~* '\mwhere\M'), 'every update and delete in a function has a where, here too');
\o
