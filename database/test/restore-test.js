// Takes a backup of the tested database, restores it into a second, empty one and compares every table.
// Run by run.sh, after tests.sql. Uses psql with the same PGHOST / PGPORT / PGUSER.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const restore = require("../../tools/restore.js");

const from = "celenica_test", to = "celenica_restore";
const psql = (db, sql) => execFileSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db],
  { input: sql, encoding: "utf8", maxBuffer: 1 << 27, stdio: ["pipe", "pipe", "pipe"] }).trim();
const ok = (cond, what) => { if (!cond) throw new Error("FAIL " + what); console.log("NOTICE:  ok   " + what); };
const refuses = (db, sql, expect, what) => {
  try { psql(db, sql); } catch (e) { return ok(String(e.stderr).includes(expect), what); }
  throw new Error("FAIL " + what + " (it was allowed)");
};
// Text that would break a careless restore script.
const nasty = "O'Brien $bk$ $bk1 ; drop table app.profiles; -- \\ রাফিদ";

psql(from, "insert into app.kits (profile, station, given_by, given_at) select number, 3, 'v1@x.com', now() from app.profiles order by number limit 2 on conflict do nothing;");
psql(from, "update app.trusses set place = nextval('app.truss_place') where station is not null;");
psql(from, `insert into app.universities (name, approved) values ('${nasty.replace(/'/g, "''")}', false);`);

const tables = psql(from, "select string_agg(tablename, ',' order by tablename) from pg_tables where schemaname = 'app' and tablename not in ('backups', 'errors', 'error_hits', 'holds', 'drive');").split(",");
ok(tables.join() === restore.tables.slice().sort().join(), "the restore tool knows every table: " + tables.join(", "));

const backup = JSON.parse(psql(from, "select t.as('admin@x.com');\nset role authenticated;\nselect admin_backup();").split("\n").pop());
tables.forEach((t) => ok(Number(psql(from, `select count(*) from app.${t};`)) === backup.tables[t].length, "the backup holds every row of " + t));
ok(psql(from, "select t.as('admin@x.com');\nset role authenticated;\nselect admin_last_backup() is not null;").endsWith("t"), "the last backup time is remembered");

const setup = ["fake-supabase.sql", "../1-setup.sql", "../2-placeholder-data.sql", "../4-random-ids.sql", "../5-reference-codes.sql",
  "../6-submissions.sql", "../7-universities.sql", "../8-ambassadors.sql", "../9-clubs.sql", "../10-backup.sql", "../12-notices.sql", "../13-notice-details.sql",
  "../14-receiving.sql", "../15-truss.sql", "../16-registration-checks.sql", "../17-history-errors.sql", "../18-ambassador-call.sql", "../19-ambassador-questions.sql", "../20-payments.sql", "../21-cancel-payment.sql", "../22-contest-editor.sql", "../23-files.sql", "../24-deadlines.sql", "../25-volunteers.sql", "../26-volunteer-kits.sql", "../27-student-id.sql", "../28-edit-profile.sql", "../29-volunteer-managers.sql", "../30-messenger-groups.sql", "../31-manage-volunteers.sql", "../32-volunteer-details.sql"];
function emptyDatabase() {
  execFileSync("dropdb", ["--if-exists", to], { stdio: "ignore" });
  execFileSync("createdb", [to]);
  setup.forEach((f) => psql(to, fs.readFileSync(path.join(__dirname, f), "utf8")));
}
const rows = (db, t) => psql(db, `select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from app.${t} x;`);

// Small parts, to exercise splitting; then the real size.
for (const limit of [3000, undefined]) {
  const parts = restore.sql(backup, limit);
  const label = parts.length + " part" + (parts.length === 1 ? "" : "s");
  emptyDatabase();
  if (parts.length > 1) refuses(to, parts[1], "Run part 1 first", "a later part cannot run first");
  psql(to, parts[0]);
  if (parts.length > 2) refuses(to, parts[2], "in order", "parts cannot be skipped");
  parts.slice(1).forEach((p) => psql(to, p));
  tables.forEach((t) => ok(rows(to, t) === rows(from, t), `${t} is identical after restoring ${label}`));
  if (parts.length > 1) refuses(to, parts[parts.length - 1], "Run part 1 first", "a part cannot run twice");
}
refuses(from, restore.sql(backup)[0], "already has people", "restoring over a database with people is refused");
ok(rows(from, "profiles") !== "[]", "and it is left alone");

// The restored database carries on working: new rows get new numbers, and triggers are back on.
ok(psql(to, "select count(*) from pg_trigger where tgrelid::regclass::text like 'app.%' and not tgisinternal and tgenabled <> 'O';") === "0", "all triggers are on again");
const before = Number(psql(to, "select max(id) from app.audit_log;"));
psql(to, "update app.settings set pay_to = 'after restore';");
ok(Number(psql(to, "select max(id) from app.audit_log;")) === before + 1, "history continues from where it was");
ok(psql(to, "select nextval(pg_get_serial_sequence('app.entries', 'id')) > max(id) from app.entries;") === "t", "new registrations get unused numbers");

// queue places carry on after a restore, so a new arrival goes to the back
ok(psql(to, "select nextval('app.truss_place') > coalesce(max(place), 0) from app.trusses;") === "t", "new arrivals join the back of the queues");

// a backup taken before 25-volunteers.sql has no volunteers
const before25 = JSON.parse(JSON.stringify(backup));
before25.schema = 24;
delete before25.tables.vol_events;
delete before25.tables.volunteers;
before25.tables.settings.forEach((r) => delete r.volunteers_open);
emptyDatabase();
const seeded = rows(to, "vol_events");
restore.sql(before25).forEach((p) => psql(to, p));
ok(backup.tables.volunteers.length > 0 && psql(to, "select count(*) from app.volunteers;") === "0" && psql(to, "select volunteers_open from app.settings;") === "f"
  && rows(to, "vol_events") === seeded, "a backup from before the volunteers restores, with the same list of events");

// a backup taken before 24-deadlines.sql has no deadlines
const before24 = JSON.parse(JSON.stringify(before25));
before24.schema = 23;
before24.tables.settings.forEach((r) => delete r.final_day);
before24.tables.contests.forEach((r) => delete r.closes);
emptyDatabase();
restore.sql(before24).forEach((p) => psql(to, p));
ok(psql(to, "select count(*) from app.contests where closes is not null;") === "0" && psql(to, "select count(*) from app.entries;") === String(backup.tables.entries.length), "a backup from before the deadlines restores");

// a backup taken before 23-files.sql has no files
const before23 = JSON.parse(JSON.stringify(before24));
before23.schema = 22;
delete before23.tables.files;
before23.tables.entries.forEach((r) => delete r.files_open);
emptyDatabase();
restore.sql(before23).forEach((p) => psql(to, p));
ok(psql(to, "select count(*) from app.files;") === "0" && psql(to, "select count(*) from app.entries where files_open;") === "0" && backup.tables.files.length > 0 && !("drive" in backup.tables), "a backup from before the files restores, and the Drive's key is in no backup");

// a backup taken before 22-contest-editor.sql has no switch for codes, and keeps its payment numbers
const before22 = JSON.parse(JSON.stringify(before23));
before22.schema = 20;
before22.tables.settings.forEach((r) => { delete r.code_mode; delete r.later_text; });
before22.tables.entries.forEach((r) => delete r.later);
emptyDatabase();
restore.sql(before22).forEach((p) => psql(to, p));
ok(psql(to, "select code_mode from app.settings;") === "now" && psql(to, "select count(*) from app.pay_numbers;") === String(backup.tables.pay_numbers.length)
  && backup.tables.pay_numbers.length > 0 && psql(to, "select count(*) from app.entries where later;") === "0", "a backup from before the contest editor restores");

// a backup taken before 20-payments.sql has no payment numbers, discounts or second payments
const before20 = JSON.parse(JSON.stringify(before23));
before20.schema = 19;
before20.tables.settings.forEach((r) => { delete r.code_mode; delete r.later_text; });
before20.tables.entries.forEach((r) => delete r.later);
delete before20.tables.pay_numbers;
before20.tables.settings.concat(before20.tables.ambassadors).forEach((r) => delete r.discount);
before20.tables.staff.forEach((r) => delete r.contests);
before20.tables.entries.forEach((r) => ["pay_to", "discount", "owed", "pay2"].forEach((k) => delete r[k]));
emptyDatabase();
restore.sql(before20).forEach((p) => psql(to, p));
ok(psql(to, "select count(*) from app.entries where pay_to = '' and discount = 0 and owed = 0 and pay2 is null;") === String(backup.tables.entries.length) && backup.tables.entries.length > 0
  && psql(to, "select discount from app.settings;") === "0", "a backup from before the payment numbers restores");

// a backup taken before 19-ambassador-questions.sql has no answers and no page text
const before19 = JSON.parse(JSON.stringify(before20));
before19.schema = 18;
before19.tables.call_setup.forEach((r) => delete r.page);
before19.tables.applications.forEach((r) => delete r.answers);
emptyDatabase();
restore.sql(before19).forEach((p) => psql(to, p));
ok(psql(to, "select count(*) from app.applications where answers = '{}';") === String(backup.tables.applications.length) && backup.tables.applications.length > 0
  && psql(to, "select page from app.call_setup;") === "{}", "a backup from before the ambassador questions restores");

// a backup taken before 18-ambassador-call.sql has no call and no contest marked TBA
const before18 = JSON.parse(JSON.stringify(before19));
before18.schema = 15;
delete before18.tables.call_setup;
delete before18.tables.applications;
before18.tables.contests.forEach((r) => delete r.tba);
emptyDatabase();
restore.sql(before18).forEach((p) => psql(to, p));
ok(psql(to, "select count(*) from app.call_setup where opens_at is null;") === "1" && psql(to, "select count(*) from app.applications;") === "0"
  && psql(to, "select count(*) from app.contests where tba;") === "0", "a backup from before the ambassador call restores");

// a backup taken before 15-truss.sql has no trusses
const before15 = JSON.parse(JSON.stringify(before18));
before15.schema = 14;
delete before15.tables.truss_setup;
delete before15.tables.trusses;
emptyDatabase();
restore.sql(before15).forEach((p) => psql(to, p));
ok(psql(to, "select stations || ' ' || coalesce(contest, 'none') from app.truss_setup;") === "6 none" && psql(to, "select count(*) from app.trusses;") === "0", "a backup from before the truss contest restores");

// and one taken before 14-receiving.sql has no kits and no receiving settings
const old = JSON.parse(JSON.stringify(before15));
old.schema = 13;
delete old.tables.kits;
old.tables.settings.forEach((r) => ["stations", "station_plan", "kit_qr", "sizes_locked", "stations_closed_at"].forEach((k) => delete r[k]));
emptyDatabase();
restore.sql(old).forEach((p) => psql(to, p));
ok(psql(to, "select stations || ' ' || kit_qr from app.settings;") === "10 false" && psql(to, "select count(*) from app.kits;") === "0", "an older backup still restores");

assertThrows({ format: "celenica-demo-backup" }, "not a backup from the live site", "a demo file is refused");
assertThrows(Object.assign({}, backup, { tables: {} }), "incomplete", "a cut-off file is refused");
function assertThrows(value, expect, what) {
  try { restore.sql(value); } catch (e) { return ok(e.message.includes(expect), what); }
  throw new Error("FAIL " + what);
}
execFileSync("dropdb", [to]);
