-- For the tests only. 18-ambassador-call.sql swaps the made-up contests for the real ones. The older tests use the
-- made-up ones, so this puts them back. tests-call.sql runs 18 again to test what it does.
alter table app.contests disable trigger user;
alter table app.settings disable trigger user;
alter table app.truss_setup disable trigger user;
alter table app.call_setup disable trigger user;
delete from app.contests;
update app.call_setup set opens_at = null, closes_at = null;
update app.settings set registration_closes = '2027-01-31 23:59:59+06', answers_editable_until = '2027-02-05 23:59:59+06';
insert into app.contests (id, name, type, max_members, fee, sort, date_text, venue, about, rules, fields) values
  ('solo', 'Solo Challenge', 'solo', 1, 200, 1, '19 February 2027, 10:00 AM', 'Demo room 101',
   'An individual problem solving round. Placeholder description for the demo.',
   '["90 minutes", "No phones or outside help", "Bring your student ID card"]',
   '[{"id": "year", "label": "Year of study", "required": true, "options": ["1st", "2nd", "3rd", "4th"]}]'),
  ('team', 'Team Challenge', 'team', 3, 500, 2, '19 February 2027, 2:00 PM', 'Demo hall',
   'Teams solve an open design problem and present it. Placeholder description for the demo.',
   '["1 to 3 members", "Members may be from different universities", "5 minute presentation"]',
   '[{"id": "idea", "label": "Your idea in one line", "placeholder": "Can be changed later", "required": false}]'),
  ('quiz', 'Engineering Quiz', 'solo', 1, 100, 3, '19 February 2027, 11:30 AM', 'Demo room 102',
   'A written round followed by a stage round. Placeholder description for the demo.',
   '["Top 8 reach the stage round", "No phones"]',
   '[]'),
  ('cad', 'CAD Modelling', 'solo', 1, 200, 4, '19 February 2027, 9:30 AM', 'Demo computer lab',
   'Model a given part against the clock. Placeholder description for the demo.',
   '["2 hours", "Bring your own laptop with the software installed"]',
   '[{"id": "software", "label": "Software you will use", "required": true, "options": ["SolidWorks", "Fusion 360", "AutoCAD", "Other"]}]'),
  ('poster', 'Poster Presentation', 'team', 2, 300, 5, '19 February 2027, 12:00 PM', 'Demo corridor',
   'Present your research or idea on one poster. Placeholder description for the demo.',
   '["1 or 2 members", "A1 size poster, printed by the team"]',
   '[{"id": "title", "label": "Poster title", "required": true}]'),
  ('showcase', 'Project Showcase', 'team', 4, 500, 6, '19 February 2027, 10:00 AM', 'Demo ground floor',
   'Show a working project to the judges. Placeholder description for the demo.',
   '["1 to 4 members", "Bring your own equipment"]',
   '[{"id": "title", "label": "Project title", "required": true}, {"id": "power", "label": "Do you need a power socket?", "required": true, "options": ["Yes", "No"]}]');
alter table app.contests enable trigger user;
alter table app.settings enable trigger user;
alter table app.truss_setup enable trigger user;
alter table app.call_setup enable trigger user;
