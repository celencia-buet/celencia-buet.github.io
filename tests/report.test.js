// What js/core/report.js says about an error, and how js/views/history.js turns database rows into sentences.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { C, root } = require("./load.js");
require(path.join(root, "js/views/history.js"));

test("a page is named in words, without the ID in its address", () => {
  const config = { segments: [{ id: "team", name: "Team Challenge" }] };
  assert.equal(C.report.page("", config), "Home");
  assert.equal(C.report.page("#/pass", config), "My pass");
  assert.equal(C.report.page("#/contest/team", config), "Contest page, Team Challenge");
  assert.equal(C.report.page("#/organiser/pay", config), "Admin, Payments");
  assert.equal(C.report.page("#/organiser", config), "Admin, Home");
  assert.equal(C.report.page("#/manage/person/CEL-12345", config), "Admin, Manage person");
});
test("a device is a kind of browser and system", () => {
  assert.equal(C.report.device("Mozilla/5.0 (Linux; Android 14; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36"), "Samsung Internet, Android");
  assert.equal(C.report.device("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"), "Safari, iPhone");
  assert.equal(C.report.device("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/443.0;]"), "Facebook app, Android");
  assert.equal(C.report.device(""), "unknown browser, unknown system");
});
test("ordinary refusals are not errors", () => {
  ["P0001", "42501", "23505", "PGRST202"].forEach((code) => assert.ok(C.report.normal({ code }), code));
  ["57014", "22P02", ""].forEach((code) => assert.ok(!C.report.normal({ code }), code));
});

const people = { 1: { id: "CEL-1", name: "Arif", there: true }, 2: { id: "CEL-2", name: "Nadia", there: true } };
const entries = { 7: { contest: "team", team: "Null", trx: "AAAA0001", leader: 1, there: true } };
const actors = { "admin@x.com": { me: true, name: "Rafid", role: "admin" }, "arif@x.com": { name: "Arif" }, "nadia@x.com": { name: "Nadia" }, "pay@x.com": { role: "payments" } };
const say = (who, ...rows) => C.describeChange({ who, rows: rows.map(([what, action, old, now]) => ({ what, action, old: old || null, new: now || null })) },
  { people, entries, actors }, (id) => ({ team: "Team Challenge", solo: "Solo Challenge" })[id] || id);
const entry = (more) => Object.assign({ id: 7, contest_id: "team", leader: 1, team_name: "Null", info: { idea: "a" }, pay_method: "bKash",
  pay_sender: "+8801711000001", pay_trx: "AAAA0001", pay_amount: 500, pay_status: "pending", ref_code: "", has_token: false }, more);
const member = (profile, status) => ({ entry_id: 7, contest_id: "team", profile, status });

test("registering a team is one sentence, with who was invited", () => {
  const out = say("arif@x.com", ["entries", "insert", null, entry()], ["members", "insert", null, member(1, "accepted")], ["members", "insert", null, member(2, "invited")]);
  assert.equal(out.length, 1);
  assert.equal(out[0].what, "Registered team Null");
  assert.equal(out[0].about, "Team Challenge, TrxID AAAA0001, invited Nadia");
});
test("payments: confirmed, rejected, undone and sent again", () => {
  assert.equal(say("pay@x.com", ["entries", "update", entry(), entry({ pay_status: "verified" })])[0].what, "Payment confirmed");
  assert.equal(say("pay@x.com", ["entries", "update", entry(), entry({ pay_status: "rejected", has_token: true })])[0].what, "Payment rejected");
  assert.equal(say("admin@x.com", ["entries", "update", entry({ pay_status: "rejected" }), entry()])[0].what, "Payment moved back to checking");
  const again = say("arif@x.com", ["entries", "update", entry({ pay_status: "rejected" }), entry({ pay_trx: "BBBB0002" })]);
  assert.equal(again.length, 1);
  assert.equal(again[0].what, "Sent payment details again");
  assert.deepEqual(again[0].diff, [["Transaction ID", "AAAA0001", "BBBB0002"]]);
});
test("answers, team name, contest and leader", () => {
  assert.deepEqual(say("arif@x.com", ["entries", "update", entry(), entry({ info: { idea: "b" } })])[0].diff, [["Answer: idea", "a", "b"]]);
  const moved = say("admin@x.com", ["entries", "update", entry(), entry({ contest_id: "solo", info: {} })], ["members", "update", member(1, "accepted"), Object.assign(member(1, "accepted"), { contest_id: "solo" })]);
  assert.deepEqual(moved.map((x) => x.what), ["Moved to another contest"]);
  assert.deepEqual(say("admin@x.com", ["entries", "update", entry(), entry({ leader: 2 })])[0].diff, [["Leader", "Arif", "Nadia"]]);
});
test("team members: joined, left, removed, withdrawn, declined", () => {
  const one = (who, action, old, now) => say(who, ["members", action, old, now])[0].what;
  assert.equal(one("nadia@x.com", "update", member(2, "invited"), member(2, "accepted")), "Nadia joined the team");
  assert.equal(one("nadia@x.com", "update", member(2, "invited"), member(2, "declined")), "Nadia declined the invite");
  assert.equal(one("nadia@x.com", "delete", member(2, "accepted")), "Nadia left the team");
  assert.equal(one("admin@x.com", "delete", member(2, "accepted")), "Nadia removed from the team");
  assert.equal(one("arif@x.com", "delete", member(2, "invited")), "Invite to Nadia withdrawn");
  assert.equal(one("admin@x.com", "insert", null, member(2, "accepted")), "Nadia was added to the team");
});
test("profiles, access, contests, settings and trusses", () => {
  const p = { number: 1, name: "Arif", phone: "+8801711000001", tshirt: "M" };
  assert.deepEqual(say("admin@x.com", ["profiles", "update", p, Object.assign({}, p, { tshirt: "L" })])[0].diff, [["T-shirt size", "M", "L"]]);
  assert.equal(say("admin@x.com", ["staff", "insert", null, { email: "a@x.com", role: "volunteer" }])[0].about, "a@x.com, station volunteer");
  assert.equal(say("admin@x.com", ["contests", "update", { id: "team", name: "T", open: true }, { id: "team", name: "T", open: false }])[0].what, "Closed a contest");
  assert.deepEqual(say("admin@x.com", ["settings", "update", { station_plan: [] }, { station_plan: [1] }])[0].diff, [["Station split"]]);
  assert.equal(say("d@x.com", ["trusses", "update", { entry: 7, number: 1, received_at: null, station: null }, { entry: 7, number: 1, received_at: "x", station: 2 }])[0].what, "Truss accepted");
});
test("a table this file does not know still shows", () => {
  assert.equal(say("admin@x.com", ["new_things", "insert", null, { a: 1 }])[0].what, "Changed new things");
});
