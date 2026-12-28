-- Tests for 30-messenger-groups.sql. Runs after tests-vol-managers.sql.
\o /dev/null
reset role; select t.as(null);
\ir ../30-messenger-groups.sql
\ir ../30-messenger-groups.sql
set role authenticated;
select t.as('admin@x.com');
select t.ok(admin_set_group(4, x.typed) #>> '{events,3,link}' = x.kept, 'taken: ' || x.typed) from (values
  (' https://m.me/j/fTZ-y5xmo/?send_source=gc%3Acopy_invite_link_c ', 'https://m.me/j/fTZ-y5xmo/?send_source=gc%3Acopy_invite_link_c'),
  ('m.me/j/AbC123', 'https://m.me/j/AbC123'), ('https://www.messenger.com/j/AbC123/', 'https://www.messenger.com/j/AbC123/'),
  ('https://www.facebook.com/groups/x', 'https://www.facebook.com/groups/x'), ('', '')) x(typed, kept);
select t.fails(format('select admin_set_group(4, %L)', x), 'invite link', 'refused: ' || x) from unnest(array['https://m.me/some.person', 'https://evil.com/m.me/j/x', 'https://m.me.evil.com/j/x', 'javascript:alert(1)', 'https://m.me/j/a b']) x;
select admin_set_group(4, 'https://m.me/j/AbC123'), admin_select_volunteers(4, array['CEL-64001'], true);
select t.as('v1@x.com');
select t.ok(my_volunteer() #>> '{mine,link}' = 'https://m.me/j/AbC123', 'the selected volunteer gets the Messenger link');
select t.fails('select admin_set_group(4, '''')', 'do not have access', 'and cannot change it');
reset role;
\o
