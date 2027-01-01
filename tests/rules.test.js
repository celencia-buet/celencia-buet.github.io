// Run from the demo folder with: node --test
const test = require("node:test");
const assert = require("node:assert");
const { C, CONFIG } = require("./load.js");

const person = (n, extra) => Object.assign({
  name: "Person " + "ABCDEFG"[n], email: `p${n}@example.com`, phone: `0171000000${n}`,
  university: "BUET", studentId: `21000${n}`, tshirt: "M" }, extra);
const pay = (trx) => ({ method: "bKash", sender: "01710000000", trxId: trx });
const copy = () => structuredClone(CONFIG);
function setup(count, config = CONFIG) {
  const s = C.createStore(config);
  const ids = [];
  for (let i = 0; i < count; i++) ids.push(s.createProfile(person(i)).user.id);
  return { s, ids };
}

C.FAKE_SEND = 0;
let today = "2027-01-05";                                  // the tests' own calendar
C.now = () => new Date(today + "T10:00:00+06:00");
const on = (day, f) => { const was = today; today = day; try { return f(); } finally { today = was; } };
const sendPhoto = (s, who) => s.sendFile(who, "call", "photo", "Photo", { name: "me.jpg", size: 1000, type: "image/jpeg" });

test("phone formats collapse to one value", () => {
  for (const p of ["01712345678", "+880 1712-345678", "8801712345678", "০১৭১২৩৪৫৬৭৮"])
    assert.strictEqual(C.text.phone(p), "+8801712345678");
  assert.strictEqual(C.text.phone("12345"), null);
});

test("same email, phone or university + student ID is rejected", () => {
  const { s } = setup(1);
  assert.ok(s.createProfile(person(1, { email: " P0@Example.com " })).errors.email);
  assert.ok(s.createProfile(person(1, { phone: "+880 1710-000000" })).errors.phone);
  assert.ok(s.createProfile(person(1, { studentId: "21-000 0" })).errors.studentId);
  assert.ok(s.createProfile(person(1, { university: "RUET", studentId: "210000" })).ok);
});

test("team: invite, accept, one team per person, size limit", () => {
  const { s, ids: [a, b, c, d] } = setup(4);
  const r = s.registerTeam(a, "team", { teamName: "X", memberIds: [b], payment: pay("TRX000001") });
  assert.ok(r.errors.teamName);
  const team = s.registerTeam(a, "team", { teamName: "Alpha", memberIds: [b, "3"], payment: pay("TRX000001") }).reg;
  assert.strictEqual(team.members[2].userId, c);
  assert.ok(s.respondInvite(b, team.id, true).ok);
  assert.ok(!s.invite(a, team.id, d).ok, "team already full");
  assert.ok(s.registerTeam(d, "team", { teamName: "Beta", memberIds: [b], payment: pay("TRX000002") }).errors.members);
  assert.ok(s.registerTeam(d, "team", { teamName: "Beta", memberIds: ["CEL-0999"], payment: pay("TRX000002") }).errors.members);
});

test("a transaction ID cannot be reused", () => {
  const { s, ids: [a, b] } = setup(2);
  assert.ok(s.registerSolo(a, "solo", pay("abc12345"), { year: "1st" }).ok);
  assert.ok(s.registerSolo(b, "solo", pay("ABC12345"), { year: "1st" }).errors.trxId);
});

test("headcount counts a person once across segments", () => {
  const { s, ids: [a] } = setup(1);
  const solo = s.registerSolo(a, "solo", pay("TRX000001"), { year: "1st" }).reg;
  s.registerTeam(a, "team", { teamName: "Alpha", memberIds: [], payment: pay("TRX000002") });
  assert.strictEqual(s.stats().expected, 1);
  assert.strictEqual(s.stats().confirmed, 0);
  s.setPaymentStatus(solo.id, "verified");
  assert.strictEqual(s.stats().confirmed, 1);
});

test("rejected payment leaves the count and can be resubmitted", () => {
  const { s, ids: [a] } = setup(1);
  const r = s.registerSolo(a, "solo", pay("TRX000001"), { year: "1st" }).reg;
  s.setPaymentStatus(r.id, "rejected");
  assert.strictEqual(s.stats().expected, 0);
  assert.ok(s.resubmitPayment(a, r.id, sent("TRX000009")).ok);
  assert.strictEqual(s.stats().expected, 1);
});

test("sample data loads and flags the likely duplicate", () => {
  const s = C.createStore(CONFIG, C.sampleState(CONFIG));
  assert.strictEqual(s.stats().profiles, 6);
  assert.strictEqual(s.possibleDuplicates().length, 1);
  assert.ok(s.csv().includes('"01700-000001"'));
});

test("extra and renamed segments work without code changes", () => {
  const config = copy();
  config.segments = [
    { id: "quiz", name: "Quiz", type: "solo", fee: 100, maxMembers: 1 },
    { id: "poster", name: "Poster", type: "solo", fee: 150, maxMembers: 1 },
    { id: "robot", name: "Robotics", type: "team", fee: 900, maxMembers: 5 }
  ];
  const { s, ids: [a] } = setup(1, config);
  assert.ok(s.registerSolo(a, "poster", pay("TRX000001")).ok);
  assert.strictEqual(s.stats().segments.length, 3);
  assert.strictEqual(C.createStore(config, C.sampleState(config)).stats().profiles, 6);
});

test("saved entries for a removed segment do not crash the reports", () => {
  const state = C.sampleState(CONFIG);
  const config = copy();
  config.segments = [config.segments[1]];   // solo removed after people registered
  const s = C.createStore(config, state);
  assert.ok(s.csv().includes("Removed segment (solo)"));
  assert.doesNotThrow(() => s.stats());
});

test("profile edits: everything but the email, phone and student ID stay unique", () => {
  const { s, ids: [a] } = setup(2);
  assert.ok(s.updateProfile(a, { name: "New Name", phone: "01710000001", tshirt: "L" }).errors.phone);
  assert.ok(s.updateProfile(a, { name: "New Name", phone: "01710000000", tshirt: "L", studentId: "9", email: "other@x.com" }).ok);
  assert.strictEqual(s.user(a).name, "New Name");
  assert.strictEqual(s.user(a).studentId, "9");
  assert.notStrictEqual(s.user(a).email, "other@x.com");
});

test("required contest answers are checked and kept", () => {
  const { s, ids: [a] } = setup(1);
  assert.ok(s.registerSolo(a, "cad", pay("TRX000001"), {}).errors.info_software);
  assert.ok(s.registerSolo(a, "cad", pay("TRX000001"), { software: "Paint" }).errors.info_software);
  const r = s.registerSolo(a, "cad", pay("TRX000001"), { software: "AutoCAD" }).reg;
  assert.ok(s.csv().includes("Software you will use: AutoCAD"));
  assert.strictEqual(r.info.software, "AutoCAD");
});

test("status per contest", () => {
  const { s, ids: [a, b] } = setup(2);
  assert.strictEqual(s.statusFor(a, "quiz"), null);
  const t = s.registerTeam(a, "team", { teamName: "Alpha", memberIds: [b], payment: pay("TRX000001") }).reg;
  assert.strictEqual(s.statusFor(a, "team"), "pending");
  assert.strictEqual(s.statusFor(b, "team"), "invited");
  s.respondInvite(b, t.id, true);
  s.setPaymentStatus(t.id, "verified");
  assert.strictEqual(s.statusFor(b, "team"), "verified");
  assert.ok(s.registerTeam(b, "poster", { teamName: "Alpha", memberIds: [], info: { title: "T" }, payment: pay("TRX000002") }).ok,
    "same team name is fine in another contest");
});

test("answers: only the registrant, only until the contest's deadline", () => {
  const { s, ids: [a, b] } = setup(2);
  const r = s.registerSolo(a, "cad", pay("TRX000001"), { software: "AutoCAD" }).reg;
  assert.ok(!s.updateAnswers(b, r.id, { software: "Other" }).ok);
  assert.ok(s.updateAnswers(a, r.id, { software: "" }).errors.info_software);
  assert.ok(on("2027-01-22", () => s.updateAnswers(a, r.id, { software: "Other" })).ok);
  assert.ok(!on("2027-01-23", () => s.updateAnswers(a, r.id, { software: "AutoCAD" })).ok);
  assert.strictEqual(r.info.software, "Other");
});

test("organiser edits keep the duplicate rules", () => {
  const { s, ids: [a, b] } = setup(2);
  const u = s.user(b);
  assert.ok(s.adminUpdateProfile(b, { ...u, email: "p0@example.com" }).errors.email);
  assert.ok(s.adminUpdateProfile(b, { ...u, studentId: "210000" }).errors.studentId);
  assert.ok(s.adminUpdateProfile(b, { ...u, university: "RUET", studentId: "210000" }).ok);
  s.registerSolo(a, "quiz", pay("TRX000001"));
  const r = s.registerSolo(b, "quiz", pay("TRX000002")).reg;
  s.setPaymentStatus(r.id, "verified");
  const same = { info: {}, payment: pay("TRX000001") };
  assert.ok(s.adminUpdateEntry(r.id, same).errors.trxId);
  assert.ok(s.adminUpdateEntry(r.id, { info: {}, payment: { ...pay("TRX000003"), amount: 100, owed: 0 } }).ok);
  assert.strictEqual(r.payment.status, "verified");
  assert.strictEqual(r.payment.amount, 100);
});

test("organiser manages a confirmed team", () => {
  const { s, ids: [a, b, c, d] } = setup(4);
  const r = s.registerTeam(a, "team", { teamName: "Alpha", memberIds: [b], payment: pay("TRX000001") }).reg;
  s.respondInvite(b, r.id, true);
  s.setPaymentStatus(r.id, "verified");
  assert.ok(!s.adminRemoveMember(r.id, a).ok, "leader cannot be removed");
  assert.ok(s.adminAddMember(r.id, "3").ok);
  assert.ok(!s.adminAddMember(r.id, d).ok, "full");
  assert.ok(s.adminSetLeader(r.id, b).ok);
  assert.ok(s.adminRemoveMember(r.id, a).ok);
  assert.strictEqual(s.stats().confirmed, 2);
  assert.ok(!s.adminDeleteProfile(c).ok, "still in an entry");
  assert.ok(s.adminDeleteProfile(a).ok);
  assert.ok(!s.adminMoveEntry(r.id, "quiz").ok, "different type");
  assert.ok(s.adminMoveEntry(r.id, "showcase").ok);
  assert.strictEqual(s.statusFor(c, "showcase"), "verified");
  assert.ok(s.adminDeleteEntry(r.id).ok);
  assert.strictEqual(s.stats().confirmed, 0);
});

test("a contest list has only the chosen columns and the chosen payments", () => {
  const { s, ids } = setup(3);
  const team = s.registerTeam(ids[0], "team", { teamName: "=Beta", memberIds: [ids[1]], payment: pay("TRX000001") });
  assert.ok(team.ok);
  const entry = s.state.regs[0];
  s.respondInvite(ids[1], entry.id, true);
  const picked = ["id", "name", "team", "role"];
  assert.strictEqual(s.exportList("team", "confirmed", picked).length, 1);
  const rows = s.exportList("team", "expected", picked);
  assert.deepStrictEqual(rows[0], ["ID", "Name", "Team", "Leader or member"]);
  assert.deepStrictEqual(rows.slice(1), [[ids[0], "Person A", "=Beta", "Leader"], [ids[1], "Person B", "=Beta", "Member"]]);
  assert.ok(s.toCsv(rows).includes(`"'=Beta"`));
  s.setPaymentStatus(entry.id, "verified");
  assert.strictEqual(s.exportList("", "confirmed", ["id"]).length, 3);
  assert.strictEqual(s.exportList("", "all", ["id"]).length, 4);   // the third person joined nothing
});

test("an ambassador code is optional, cleaned, kept on resubmit and listed", () => {
  const { s, ids } = setup(3);
  assert.ok(s.addAmbassador(ids[2], 5, "amb 07").ok);
  assert.ok(s.registerSolo(ids[0], "solo", Object.assign(pay("TRX000001"), { refCode: "bad code!" }), { year: "1st" }).errors.refCode);
  assert.ok(s.registerSolo(ids[0], "solo", Object.assign(pay("TRX000001"), { refCode: " amb 07 " }), { year: "1st" }).ok);
  assert.ok(s.registerSolo(ids[1], "solo", pay("TRX000002"), { year: "1st" }).ok);
  const entry = s.state.regs[0];
  s.setPaymentStatus(entry.id, "rejected");
  assert.ok(s.resubmitPayment(ids[0], entry.id, sent("TRX000003")).ok);
  const rows = s.codeRows();
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual([rows[1][0], rows[1][8], rows[1][13], rows[1][14]],
    ["AMB07", ids[0], "Being checked", "Used the code"]);
});

test("the file form link is only for the confirmed registrant, until it closes", () => {
  const { s, ids } = setup(2);
  assert.ok(s.registerSolo(ids[0], "solo", pay("TRX000001"), { year: "1st" }).ok);
  const r = s.state.regs[0];
  const before = new Date("2027-01-10"), after = new Date("2027-02-07");
  assert.strictEqual(s.submissionFor(ids[0], r, before), null);
  s.setPaymentStatus(r.id, "verified");
  assert.strictEqual(s.submissionFor(ids[0], r, before).url, "https://example.com/upload?id=" + ids[0]);
  assert.strictEqual(s.submissionFor(ids[1], r, before), null);
  assert.strictEqual(s.submissionFor(ids[0], r, after), null);
});

test("a university that is not listed is used at once and queued for the organiser", () => {
  const { s, ids } = setup(0);
  const a = s.createProfile(person(1, { university: "  hill tracts test university " }));
  const b = s.createProfile(person(2, { university: "Hill Tracts Test University" }));
  assert.ok(a.ok && b.ok);
  assert.strictEqual(b.user.university, a.user.university);
  assert.deepStrictEqual(s.newUniversities(), [{ name: a.user.university, people: 2 }]);
  assert.ok(!s.universities().includes(a.user.university));
  assert.ok(s.approveUniversity(a.user.university, "Hill Tracts Test University").ok);
  assert.ok(s.universities().includes("Hill Tracts Test University"));
  assert.strictEqual(s.user(a.user.id).university, "Hill Tracts Test University");
  assert.strictEqual(s.newUniversities().length, 0);
});

test("a typed name finds the listed one, and a wrong name can be merged", () => {
  const { s } = setup(0);
  const a = s.createProfile(person(1, { university: "buet" }));
  assert.strictEqual(a.user.university, "Bangladesh University of Engineering & Technology (BUET)");
  assert.strictEqual(s.findUniversity("north south university"), "North South University (NSU)");
  assert.strictEqual(s.findUniversity("DIU"), null);   // two universities use it
  assert.strictEqual(s.createProfile(person(2, { university: "XY" })).ok, false);
  const b = s.createProfile(person(3, { university: "Dhaka Tecnology Instutute", studentId: a.user.studentId }));
  const buet = a.user.university;
  assert.ok(!s.mergeUniversity(b.user.university, buet).ok);   // same student ID
  assert.ok(s.mergeUniversity(b.user.university, "Khulna University (KU)").ok);
  assert.strictEqual(s.user(b.user.id).university, "Khulna University (KU)");
});

const code = (trx, refCode) => Object.assign(pay(trx), { refCode });
const solo = (s, id, trx, refCode) => s.registerSolo(id, "solo", code(trx, refCode), { year: "1st" });

test("a code has limited places, freed by a rejected payment", () => {
  const { s, ids } = setup(4);
  assert.ok(s.addAmbassador(ids[0], 1, "DUET50").ok);
  assert.ok(solo(s, ids[0], "TRX000001", "DUET50").errors.refCode, "own code");
  assert.ok(solo(s, ids[1], "TRX000001", "NOPE1").errors.refCode, "unknown code");
  assert.ok(solo(s, ids[1], "TRX000001", "duet50").ok);
  assert.match(solo(s, ids[2], "TRX000002", "DUET50").errors.refCode, /taken/);
  assert.ok(!s.joined(ids[2], "solo"));
  assert.deepStrictEqual(s.ambassadorFor(ids[0]), { code: "DUET50", kind: "amb", club: "", limit: 1, active: true, used: 1, discount: 50 });
  const first = s.state.regs[0];
  s.setPaymentStatus(first.id, "rejected");
  assert.strictEqual(s.ambassadorFor(ids[0]).used, 0);
  assert.ok(solo(s, ids[2], "TRX000002", "DUET50").ok);
  s.setPaymentStatus(first.id, "pending");
  assert.strictEqual(first.hasToken, false, "the place has gone to someone else");
  assert.deepStrictEqual([first.payment.owed, first.payment.discount, first.refCode], [50, 0, ""], "so the discount is owed");
  assert.strictEqual(s.ambassadorFor(ids[0]).used, 1);
});

test("each person can use one code, in every contest together", () => {
  const { s, ids } = setup(4);
  s.addAmbassador(ids[0], 5, "DUET50"); s.addAmbassador(ids[3], 5, "OTHER");
  assert.ok(solo(s, ids[1], "TRX000001", "DUET50").ok);
  const team = (c) => s.registerTeam(ids[1], "team", { teamName: "Alpha", memberIds: [ids[2]], info: {}, payment: code("TRX000002", c) });
  assert.match(team("DUET50").errors.refCode, /already used a code/);
  assert.match(team("OTHER").errors.refCode, /already used a code/);
  assert.ok(team("").ok);
  assert.strictEqual(s.ambassadorFor(ids[0]).used, 1);
});

const sent = (trxId, to) => ({ paidTo: to || "bKash|+8801XXXXXXX11", sender: "01755000001", trxId });
const answers = (refCode) => ({ memberIds: [], info: { year: "1st" }, refCode });
test("holding a place while paying: in time, late, and late with the place gone", () => {
  const { s, ids } = setup(6), at = (min) => new Date(Date.parse("2027-01-10T10:00:00+06:00") + min * 60000);
  s.addAmbassador(ids[0], 1, "ONE");
  assert.match(s.registerHeld(ids[1], "solo", answers(""), sent("TRX000001"), at(0)).errors.form, /Go back to the details/);
  const hold = s.holdRegistration(ids[1], "solo", answers("one"), at(0)).hold;
  assert.deepStrictEqual([hold.fee, hold.discount, hold.until, hold.numbers.length], [200, 50, at(10).getTime(), 2]);
  assert.strictEqual(s.holdRegistration(ids[1], "solo", answers("one"), at(4)).hold.until, at(10).getTime(), "coming back does not add time");
  assert.match(s.holdRegistration(ids[2], "solo", answers("ONE"), at(5)).errors.refCode, /All places/);
  assert.match(s.checkCode(ids[2], "solo", "one", at(5)).errors.refCode, /All places/);
  assert.ok(s.registerHeld(ids[1], "solo", answers("one"), { sender: "01755000001", trxId: "TRX000001" }, at(6)).errors.paidTo);
  assert.strictEqual(s.checkCode(ids[2], "solo", "one", at(11)).left, 1, "free again when the time ends");
  assert.ok(s.holdRegistration(ids[3], "solo", answers("one"), at(11)).ok && s.checkCode(ids[2], "solo", "one", at(11)).errors);
  assert.ok(s.cancelHold(ids[4], "solo").ok && s.checkCode(ids[2], "solo", "one", at(11)).errors, "cancelling frees only your own");
  assert.ok(s.cancelHold(ids[3], "solo").ok);
  assert.strictEqual(s.checkCode(ids[2], "solo", "one", at(11)).left, 1, "a cancelled place is free at once");
  assert.ok(s.holdRegistration(ids[2], "solo", answers("ONE"), at(11)).ok);
  const lost = s.registerHeld(ids[1], "solo", answers("one"), sent("TRX000001"), at(12));
  assert.deepStrictEqual([lost.owed, lost.reg.payment.amount, lost.reg.payment.discount, lost.reg.refCode], [50, 150, 0, ""]);
  assert.strictEqual(s.setPaymentStatus(lost.reg.id, "verified").ok, false, "not confirmed before the rest is paid");
  assert.ok(s.payRest(ids[1], lost.reg.id, sent("TRX000001")).errors.trxId, "the rest needs its own transaction");
  assert.ok(s.payRest(ids[1], lost.reg.id, sent("TRX000002", "Nagad|+8801XXXXXXX12")).ok);
  assert.strictEqual(s.payRest(ids[1], lost.reg.id, sent("TRX000003")).ok, false);
  assert.ok(solo(s, ids[3], "TRX000002", "").errors.trxId, "nobody else can use that transaction");
  assert.deepStrictEqual([lost.reg.payment.owed, lost.reg.payment.second.amount, s.sent(lost.reg)], [0, 50, 200]);
  const late = s.registerHeld(ids[2], "solo", answers("ONE"), sent("TRX000004"), at(40));
  assert.deepStrictEqual([late.owed, late.reg.payment.discount], [0, 50], "late, but the place was still free");
  s.setPaymentStatus(lost.reg.id, "rejected");
  assert.ok(s.resubmitPayment(ids[1], lost.reg.id, sent("TRX000005")).ok);
  assert.deepStrictEqual([lost.reg.payment.owed, lost.reg.payment.second], [50, undefined], "both payments are sent again");
});
test("the discount: a usual amount, a code's own, and never the whole fee", () => {
  const { s, ids } = setup(2);
  s.addAmbassador(ids[0], 5, "DUET50");
  assert.strictEqual(s.discountFor("DUET50", 200), 50);
  assert.ok(s.setDiscount("100").ok && !s.setDiscount("").ok && !s.setDiscount("-1").ok);
  assert.strictEqual(s.discountFor("DUET50", 200), 100);
  assert.ok(s.updateAmbassador("DUET50", 5, true, "0").ok);
  assert.strictEqual(s.discountFor("DUET50", 200), 0);
  assert.ok(s.updateAmbassador("DUET50", 5, true, "5000").ok);
  assert.strictEqual(s.discountFor("DUET50", 200), 190);
  assert.ok(s.updateAmbassador("DUET50", 5, true, "").ok);
  assert.strictEqual(s.discountFor("DUET50", 200), 100);
});
test("payment numbers belong to a contest, and an open one keeps at least one", () => {
  const { s, ids } = setup(1);
  assert.ok(s.setNumber("solo", "bKash", "123").errors.number);
  assert.ok(s.setNumber("solo", "bKash", "01712-345678").ok);
  assert.deepStrictEqual([s.shownNumbers("solo").length, s.shownNumbers("team").length], [3, 2]);
  assert.ok(solo(s, ids[0], "TRX000001", "").ok);
  s.state.regs[0].payment.to = "+8801712345678";
  assert.match(s.removeNumber("solo", "bKash", "+8801712345678").errors.form, /Hide it/);
  s.numbers("solo").slice().forEach((n) => s.setNumber("solo", n.method, n.number, false));
  assert.strictEqual(s.shownNumbers("solo").length, 1);
  assert.ok(s.setContestOpen("solo", false).ok);
  s.numbers("solo").slice().forEach((n) => s.setNumber("solo", n.method, n.number, false));
  assert.match(s.setContestOpen("solo", true).errors.form, /payment number/);
});

test("switching off, removing and deleting an ambassador", () => {
  const { s, ids } = setup(3);
  assert.ok(/^[A-HJ-NP-Z2-9]{5}$/.test(s.addAmbassador(ids[0], 2, "").code));
  assert.ok(s.addAmbassador(ids[0], 2, "").errors.memberId);
  const made = s.ambassadorFor(ids[0]).code;
  assert.strictEqual(s.adminDeleteProfile(ids[0]).ok, false);
  s.updateAmbassador(made, 2, false);
  assert.match(solo(s, ids[1], "TRX000001", made).errors.refCode, /switched off/);
  s.updateAmbassador(made, 2, true);
  assert.ok(solo(s, ids[1], "TRX000001", made).ok);
  assert.strictEqual(s.removeAmbassador(made).ok, false);
});

test("the ambassador's own registration is on the code list without using a place", () => {
  const { s, ids } = setup(2);
  s.addAmbassador(ids[0], 5, "DUET50");
  assert.ok(solo(s, ids[0], "TRX000001", "").ok);
  s.setPaymentStatus(s.state.regs[0].id, "verified");
  assert.strictEqual(s.codeRows()[1][14], "Ambassador's own registration");
  assert.strictEqual(s.ambassadorFor(ids[0]).used, 0);
});

test("a club code may have no limit, and its president's own registration is not listed", () => {
  const { s, ids } = setup(5);
  assert.ok(s.addAmbassador(ids[0], "", "ASCE-R", "club", " ").errors.club);
  assert.ok(s.addAmbassador(ids[0], "", "", "amb").errors.uses, "an ambassador needs a number of places");
  assert.ok(s.addAmbassador(ids[0], "", "ASCE-R", "club", " ASCE,  RUET ").ok);
  assert.ok(s.addAmbassador(ids[1], 5, "DUET50").ok);
  assert.ok(solo(s, ids[0], "TRX000001", "ASCE-R").errors.refCode, "own code");
  assert.ok(solo(s, ids[0], "TRX000001", "").ok);
  [2, 3, 4].forEach((i) => assert.ok(solo(s, ids[i], "TRX00000" + i, "ASCE-R").ok));
  assert.deepStrictEqual(s.ambassadorFor(ids[0]), { code: "ASCE-R", kind: "club", club: "ASCE, RUET", limit: null, active: true, used: 3, discount: 50 });
  const lines = s.codeLines("ASCE-R");
  assert.strictEqual(lines.length, 3, "the president's own registration is not listed");
  assert.strictEqual(s.codeRows("DUET50").length, 1, "one code only");
  assert.strictEqual(s.codeRows()[1][1], "Club");
  assert.ok(s.updateAmbassador("ASCE-R", "3", true).ok);
  assert.match(solo(s, ids[1], "TRX000009", "ASCE-R").errors.refCode, /taken/);
  assert.ok(s.updateAmbassador("ASCE-R", "", true).ok);
  assert.strictEqual(s.updateAmbassador("DUET50", "", true).ok, false);
});

test("a closed contest takes no new registrations", () => {
  const { s, ids } = setup(3);
  assert.ok(solo(s, ids[0], "TRX000001", "").ok);
  assert.ok(s.setContestOpen("solo", false).ok);
  assert.strictEqual(s.isOpen("solo"), false);
  assert.strictEqual(solo(s, ids[1], "TRX000002", "").ok, false);
  assert.strictEqual(s.state.regs.length, 1);
  assert.ok(s.setContestOpen("solo", true).ok);
  assert.ok(solo(s, ids[1], "TRX000002", "").ok);
});

test("a notice has a heading of up to 80 characters and details of up to 600", () => {
  const s = C.createStore(copy());
  assert.ok(s.addNotice("  Rulebooks   are out ", "Line one  \r\n\r\n\r\n\r\nLine two  ", false).ok);
  assert.ok(s.addNotice("Only a heading", "", true).ok);
  const [newest, older] = s.notices();
  assert.strictEqual(newest.heading, "Only a heading");
  assert.strictEqual(newest.body, "");
  assert.strictEqual(newest.important, true);
  assert.strictEqual(older.heading, "Rulebooks are out", "spaces in the heading collapse");
  assert.strictEqual(older.body, "Line one\n\nLine two", "details keep line breaks, lose trailing spaces and long gaps");
  assert.ok(s.addNotice("x".repeat(80), "y".repeat(600), false).ok);
  assert.match(s.addNotice("   ", "Details", false).errors.heading, /heading/);
  assert.match(s.addNotice("x".repeat(81), "", false).errors.heading, /80/);
  assert.match(s.addNotice("Hello", "y".repeat(601), false).errors.body, /600/);
  assert.strictEqual(s.notices().length, 3, "a refused notice is not kept");
  assert.ok(s.removeNotice(older.id).ok);
  assert.strictEqual(s.removeNotice(older.id).ok, false);
});

test("an older demo notice with only text still shows as a heading", () => {
  const state = C.emptyState();
  state.notices = [{ id: 1, text: "Old one-line notice", important: false, madeAt: new Date().toISOString() }];
  const s = C.createStore(copy(), state);
  assert.strictEqual(s.notices()[0].heading, "Old one-line notice");
  assert.strictEqual(s.notices()[0].body, "");
});

test("web addresses in notice details become links, and nothing else does", () => {
  const links = (t) => C.text.links(t).filter((p) => p.href).map((p) => [p.text, p.href]);
  assert.deepStrictEqual(links("Read https://example.com/rules, then email us."), [["https://example.com/rules", "https://example.com/rules"]],
    "a full stop or comma after an address is not part of it");
  assert.deepStrictEqual(links("See (https://example.com/a) now"), [["https://example.com/a", "https://example.com/a"]]);
  assert.deepStrictEqual(links("[Register here](https://example.com/reg?x=1&y=2) today"), [["Register here", "https://example.com/reg?x=1&y=2"]]);
  assert.deepStrictEqual(links("http://example.com and [two](https://b.com)"), [["http://example.com", "http://example.com"], ["two", "https://b.com"]]);
  assert.deepStrictEqual(links("[click](javascript:alert(1)) and javascript:alert(1) and ftp://x.com and www.example.com"), [],
    "only http and https addresses are links");
  assert.strictEqual(C.text.links("a [b](https://c.com) d https://e.com f").map((p) => p.text).join(""), "a b d https://e.com f", "the text around a link is kept");
  assert.strictEqual(C.text.oneLine("Open [the form](https://c.com)\n\nbefore Friday, then wait for the email to arrive please", 30), "Open the form before Friday, t...");
});

test("receiving: only a confirmed person gets one kit, and a second try says where", () => {
  const { s, ids: [a, b] } = setup(2);
  const reg = s.registerSolo(a, "solo", pay("TRX000001"), { year: "1st" }).reg;
  assert.strictEqual(s.kitCheck(a).person.paid, "pending");
  assert.strictEqual(s.giveKit(a, 1).why, "unpaid");
  assert.strictEqual(s.giveKit(b, 1).why, "unpaid");
  assert.strictEqual(s.giveKit("CEL-0999", 1).why, "unknown");
  s.setPaymentStatus(reg.id, "verified");
  assert.strictEqual(s.giveKit(a, 2).result, "given");
  const again = s.giveKit(a, 3);
  assert.strictEqual(again.result, "again");
  assert.strictEqual(again.person.station, 2);
  assert.ok(s.undoKit(a).ok);
  assert.strictEqual(s.kitCheck(a).person.at, null);
});

test("receiving: closed stations send people to the help desk, and locked sizes stay", () => {
  const { s, ids: [a] } = setup(1);
  s.setPaymentStatus(s.registerSolo(a, "solo", pay("TRX000001"), { year: "1st" }).reg.id, "verified");
  s.setReceiving({ closed: true, sizes_locked: true });
  assert.strictEqual(s.giveKit(a, 1).why, "closed");
  assert.strictEqual(s.giveKit(a, 0).result, "given");
  assert.ok(s.updateProfile(a, Object.assign(person(0), { tshirt: "XL" })).errors.tshirt);
  assert.ok(s.updateProfile(a, person(0, { name: "New Name" })).ok);
  assert.ok(s.adminUpdateProfile(a, person(0, { tshirt: "XL" })).ok, "the organiser still can");
});

test("receiving: the proposed split is even, keeps universities together and cuts a large one by ID", () => {
  const people = [];
  const add = (uni, n) => { for (let i = 0; i < n; i++) people.push({ id: "CEL-" + (10000 + people.length * 7), university: uni, paid: "yes", tshirt: "M", at: null }); };
  add("BUET", 400); add("RUET", 160); add("CUET", 150); add("KUET", 140);
  for (let i = 0; i < 13; i++) add("Small " + i, 50);
  const plan = C.receiving.propose(people, 10);
  people.forEach((p) => { p.assigned = C.receiving.stationOf(plan, p.university, p.id); });
  const t = C.receiving.tally({ settings: { stations: 10, plan }, people }, ["M"]);
  assert.strictEqual(t.unassigned, 0);
  assert.strictEqual(t.due, 1500);
  t.stations.forEach((x) => assert.ok(x.due >= 120 && x.due <= 185, "station " + x.station + " has " + x.due));
  assert.strictEqual(plan.filter((p) => p.university === "RUET").length, 1);
  assert.ok(plan.filter((p) => p.university === "BUET").length >= 3);
  assert.strictEqual(C.receiving.parts(plan, people).reduce((sum, p) => sum + p.count, 0), 1500);
  assert.strictEqual(C.receiving.stationOf(plan, "Unknown", "CEL-1"), null);
  const few = C.receiving.propose(people.slice(0, 3), 10);   // early on, with hardly anyone confirmed
  assert.deepStrictEqual(few.map((p) => [p.university, p.from]), [["BUET", 0]]);
});

test("the ambassador call: open between its dates, one application each, results only when published", async () => {
  const { s, ids: [a, b] } = setup(2);
  const early = new Date("2026-12-31T23:59:00+06:00"), open = new Date("2027-01-07T23:00:00+06:00"), late = new Date("2027-01-08T00:01:00+06:00");
  const answer = { year: "2nd", department: "Civil Engineering", facebook: "facebook.com/a", same_whatsapp: "yes", role: "None", before: "No", reach: "Under 50", why: "I know every batch well" };
  assert.deepEqual([early, open, late].map((t) => s.callState(t)), ["soon", "open", "review"]);
  assert.equal(s.callDates().range, "1 to 7 Jan");
  assert.ok(!s.applyAmbassador(a, answer, early).ok && !s.applyAmbassador(a, answer, late).ok);
  assert.ok(s.applyAmbassador(a, { year: "", why: "Hi" }, open).errors.year && s.applyAmbassador(a, { year: "", why: "Hi" }, open).errors.why);
  assert.ok(s.applyAmbassador(a, answer, open).errors.photo);
  await sendPhoto(s, a); await sendPhoto(s, b);
  assert.ok(s.applyAmbassador(a, answer, open).ok && s.applyAmbassador(b, answer, open).ok);
  assert.ok(s.applyAmbassador(a, Object.assign({}, answer, { year: "3rd" }), open).ok);
  assert.equal(s.callAdmin().list.length, 2);
  assert.equal(s.myCall(a, open).year, "3rd");
  assert.ok(s.chooseApplicant(a, "yes").ok);
  assert.equal(s.myCall(a, late).result, null);
  assert.ok(!s.publishCall(50, open).ok);
  assert.equal(s.publishCall(50, late).selected, 1);
  assert.deepEqual([a, b].map((x) => s.myCall(x, late).result), ["yes", "no"]);
  assert.deepEqual(s.spare().map((f) => f.userId), [b], "only the photo of the person who was not selected is to be deleted");
  assert.equal(s.dropPhotos().count, 1);
  assert.ok(s.myFile(a, "call", "photo") && !s.myFile(b, "call", "photo"));
  assert.equal(s.ambassadorFor(a).limit, 50);
  assert.ok(!s.chooseApplicant(b, "yes").ok);
});
test("the ambassador questions: what is missing is named, and links are only real ones", async () => {
  const { s, ids: [a] } = setup(1), open = new Date("2027-01-03T10:00:00+06:00");
  const good = { year: "4th", department: "Other", department_other: " Mechanical  Engineering ", facebook: "www.facebook.com/a.b", linkedin: "linkedin.com/in/a",
    whatsapp: "01812-345678", role: "Executive", post: "Treasurer", club: "ASCE", before: "Yes", before_text: "Robo Fest", reach: "50 to 150", why: "I know every batch well" };
  assert.deepEqual(Object.keys(C.callProblems({})).sort(), ["before", "department", "facebook", "reach", "role", "whatsapp", "why", "year"]);
  assert.deepEqual(Object.keys(C.callProblems(good)), []);
  const wrong = (d) => Object.keys(C.callProblems(Object.assign({}, good, d)));
  assert.deepEqual(wrong({ facebook: "javascript:alert(1)//facebook.com/x" }), ["facebook"]);
  assert.deepEqual(wrong({ facebook: "https://facebook.com.evil.com/x" }), ["facebook"]);
  assert.deepEqual(wrong({ facebook: "https://m.facebook.com/profile.php?id=1" }), []);
  assert.deepEqual(wrong({ linkedin: "example.com/in/x" }), ["linkedin"]);
  assert.deepEqual(wrong({ department_other: "" }), ["department_other"]);
  assert.deepEqual(wrong({ club: "", before_text: "" }), ["club", "before_text"]);
  assert.deepEqual(wrong({ post: "" }), ["post"]);
  assert.deepEqual(wrong({ post: "", role: "Member" }), []);
  assert.deepEqual(wrong({ club: "", before_text: "", role: "None", before: "No" }), []);
  await sendPhoto(s, a);
  assert.ok(s.applyAmbassador(a, good, open).ok);
  const x = s.myCall(a, open).answers;
  assert.deepEqual([x.department, x.facebook, x.whatsapp], ["Mechanical Engineering", "https://www.facebook.com/a.b", "+8801812345678"]);
  assert.ok(s.applyAmbassador(a, Object.assign({}, good, { role: "None", same_whatsapp: "yes" }), open).ok);
  assert.deepEqual([s.myCall(a, open).answers.club, s.myCall(a, open).answers.whatsapp], ["", ""]);
});
test("the ambassador page: empty parts are left out", () => {
  const { s } = setup(0);
  assert.ok(s.callPage().todo && !s.callPage().get);
  assert.ok(s.setCallPage({ page_email: "nope", page_fb: "http://example.com" }).errors.page_email);
  assert.ok(s.setCallPage({ page_get: " T-shirt\n", page_fb: "facebook.com/page" }).ok);
  assert.deepEqual(s.callPage(), { get: "T-shirt", fb: "https://facebook.com/page" });
});
test("a form link must be a Google Form with CELID", () => {
  const { s } = setup(0);
  assert.ok(s.setForm("call", "https://example.com/CELID").errors.form_url);
  assert.ok(s.setForm("call", "https://docs.google.com/forms/d/e/x/viewform").errors.form_url.includes("CELID"));
  assert.ok(s.setForm("call", "https://docs.google.com/forms/d/e/x/viewform?entry.1=CELID").ok);
  assert.ok(s.formUrl("call").includes("CELID"));
  assert.ok(s.setForm("call", "").ok && s.formUrl("call") === "");
});
test("a TBA contest is never open", () => {
  const cfg = Object.assign({}, CONFIG, { segments: CONFIG.segments.map((x, i) => (i ? x : Object.assign({}, x, { tba: true }))) });
  const s = C.createStore(cfg);
  assert.equal(s.isOpen(cfg.segments[0].id), false);
  assert.ok(!s.setContestOpen(cfg.segments[0].id, true).ok);
});

// ---------------------------------------------------------------- the contest editor and the switch for codes (22-contest-editor.sql)
const editable = () => { const cfg = JSON.parse(JSON.stringify(CONFIG)); return { cfg, s: C.createStore(cfg, C.sampleState(cfg)) }; };
const typed = (seg, more) => Object.assign({ name: seg.name, date: seg.date, venue: seg.venue, about: seg.about, rules: seg.rules.join("\n"), type: seg.type, maxMembers: String(seg.maxMembers),
  fee: String(seg.fee), seats: "", closes: seg.closes || "", fields: seg.fields.map((f) => ({ id: f.id, label: f.label, required: !!f.required, list: !!f.options, options: (f.options || []).join("\n"), off: false })) }, more);
test("editing a contest: mistakes are named, a TBA one opens in its own step", () => {
  const { cfg, s } = editable(), seg = cfg.segments.find((x) => x.id === "poster");
  seg.tba = true; seg.fee = 0;
  assert.ok(s.saveContest("poster", typed(seg, { fee: "" }), false).ok && seg.tba);
  assert.ok(s.saveContest("poster", typed(seg, { fee: "" }), true).errors.fee);
  const wrong = s.saveContest("poster", typed(seg, { fee: "300", maxMembers: "1", seats: "x", fields: [{ id: "q1", label: "A", list: true, options: "one\none" }, { id: "q2", label: " " }] }), true).errors;
  assert.deepEqual(Object.keys(wrong).sort(), ["maxMembers", "q0", "q1", "seats"]);
  assert.ok(s.saveContest("poster", typed(seg, { fee: "300" }), true).ok);
  assert.ok(!seg.tba && !s.isOpen("poster") && s.setContestOpen("poster", true).ok && s.isOpen("poster"));
});
test("editing a contest with people in it keeps what they gave", () => {
  const { cfg, s } = editable(), seg = cfg.segments.find((x) => x.id === "team"), r = s.state.regs.find((x) => x.teamName === "Null Pointers");
  assert.ok(s.saveContest("team", typed(seg, { type: "solo" }), false).errors.type);
  assert.ok(s.saveContest("team", typed(seg, { maxMembers: "2" }), false).errors.maxMembers);
  const d = typed(seg, { fee: "700" });
  d.fields[0].off = true;
  d.fields.push({ id: "q1", label: "Topic", required: true, list: false, options: "" });
  assert.ok(s.saveContest("team", d, false).ok);
  assert.equal(r.payment.amount, 500);
  assert.ok(s.updateAnswers(r.leaderId, r.id, { idea: "changed" }).errors.info_q1);
  assert.ok(s.updateAnswers(r.leaderId, r.id, { q1: "Water" }).ok);
  assert.deepEqual(r.info, { idea: "Sample answer", q1: "Water" });
});
test("codes: money back later is the full fee, no time limit, and nobody is refused for places", () => {
  const { cfg, s } = editable(), me = s.state.users[5].id, seg = cfg.segments.find((x) => x.id === "quiz");
  const pay = (trx) => ({ paidTo: s.numbers("quiz")[0].method + "|" + s.numbers("quiz")[0].number, sender: "01712345678", trxId: trx }), entry = { info: {}, memberIds: [], refCode: "DEMO50" };
  assert.ok(s.setCodeMode("now", 0).errors.amount && s.setCodeMode("later", null, "short").errors.text);
  assert.ok(s.setCodeMode("now", 40).ok);
  assert.equal(s.holdRegistration(me, "quiz", entry).hold.discount, 40);
  assert.ok(s.setCodeMode("later", null, "We will announce any money back.").ok);
  assert.equal(s.checkCode(me, "quiz", "DEMO50").discount, 40);          // in the middle of paying: keeps it
  s.cancelHold(me, "quiz");
  s.updateAmbassador("DEMO50", 0, true, "");
  const c = s.checkCode(me, "quiz", "DEMO50"), hold = s.holdRegistration(me, "quiz", entry).hold;
  assert.deepEqual([c.discount, c.left, c.later, hold.free, hold.discount], [0, null, "We will announce any money back.", true, 0]);
  s.setCodeMode("now", 40);
  const reg = s.registerHeld(me, "quiz", entry, pay("LATER00001")).reg;    // told "later": stays so
  assert.deepEqual([reg.payment.amount, reg.payment.later, reg.payment.owed, reg.refCode], [seg.fee, true, 0, "DEMO50"]);
  const row = s.codeRows("DEMO50").find((x) => x[8] === me);
  assert.equal(row[12], "To decide");
  seg.seats = 5; s.setCodeMode("later", null, "We will announce any money back.");
  assert.equal(s.holdRegistration(s.state.users[0].id, "quiz", { info: {}, memberIds: [], refCode: "" }).hold.free, false);   // a seat limit keeps the clock
});

// ---------------------------------------------------------------- files (23-files.sql)
test("files: needed before paying, replaced until confirmed, then locked until unlocked once", async () => {
  const { cfg, s } = editable(), me = s.state.users[5].id, to = s.numbers("showcase")[0];
  const send = (name) => s.sendFile(me, "showcase", "sheet", "Project summary", { name, size: 2e6, type: "application/pdf" });
  const entry = { teamName: "Filers", memberIds: [], refCode: "", info: { title: "T", power: "Yes", sheet: "made-up" } };
  assert.equal(s.holdRegistration(me, "showcase", entry).errors.info_sheet, "Send this file first.");
  await send("one.pdf");
  assert.ok(s.holdRegistration(me, "showcase", entry).ok);
  const reg = s.registerHeld(me, "showcase", entry, { paidTo: to.method + "|" + to.number, sender: "01712345678", trxId: "FILES00001" }).reg;
  await send("two.pdf");
  assert.equal(s.file(reg.info.sheet).name, "two.pdf");
  assert.equal(s.filesOf("showcase").length, 1);
  s.setPaymentStatus(reg.id, "verified");
  assert.ok(!(await send("three.pdf")).ok);
  s.unlockFiles(reg.id, true);
  assert.ok((await send("three.pdf")).ok && s.file(reg.info.sheet).name === "three.pdf");
  assert.ok(!(await send("four.pdf")).ok);
  assert.ok(s.updateAnswers(me, reg.id, { title: "New", power: "No" }).ok);
  assert.deepEqual([reg.info.title, s.file(reg.info.sheet).name], ["New", "three.pdf"]);
  const rows = s.fileRows("showcase");
  assert.deepEqual(rows[0].slice(-1), ["Project summary"]);
  assert.deepEqual([rows[1][4], rows[1].slice(-1)[0]], ["Confirmed", me + " " + s.user(me).name + ", Project summary.pdf"]);
  const seg = cfg.segments.find((x) => x.id === "showcase"), d = typed(seg);
  d.fields.forEach((f, i) => { f.file = !!seg.fields[i].file; });
  assert.ok(s.saveContest("showcase", d, false).ok && seg.fields[2].file);
  d.fields[2].file = false;
  assert.ok(s.saveContest("showcase", d, false).errors.q2);
});
test("a link to a file in the Drive", () => {
  assert.equal(C.driveLink({ driveId: "a/b" }), "https://drive.google.com/file/d/a%2Fb/view");
  assert.equal(C.driveLink(null), "");
});

// ---------------------------------------------------------------- deadlines (24-deadlines.sql)
test("deadlines: each contest locks on its own day, the hard deadline ends the rest", async () => {
  const cfg = copy(); cfg.finalDay = "2027-01-20";
  for (const x of cfg.segments) x.closes = "2027-01-18";
  cfg.segments.find((x) => x.id === "team").closes = "2027-01-10";
  const { s, ids: [a, b, c, d] } = setup(4, cfg);
  const r = s.registerTeam(a, "team", { teamName: "Alpha", memberIds: [b, c], payment: pay("TRX000001") }).reg;
  assert.ok(s.respondInvite(b, r.id, true).ok);
  s.setPaymentStatus(r.id, "verified");
  assert.ok(on("2027-01-10", () => s.leaveTeam(b, r.id)).ok, "leaving is possible on the last day, also when confirmed");
  assert.ok(on("2027-01-10", () => s.invite(a, r.id, b)).ok && s.respondInvite(b, r.id, true).ok);
  on("2027-01-12", () => {
    assert.equal(s.stage("team"), "ask"); assert.equal(s.stage("cad"), "open");
    assert.ok(!s.isOpen("team") && s.isOpen("cad"));
    for (const x of [s.leaveTeam(b, r.id), s.invite(a, r.id, d), s.withdrawInvite(a, r.id, c), s.respondInvite(c, r.id, true), s.updateAnswers(a, r.id, { idea: "x" })])
      assert.match(x.errors.form, /deadline for this contest is over/);
    assert.equal(s.invitesFor(c, "team").length, 0);
    assert.ok(!s.registerTeam(d, "team", { teamName: "Late", memberIds: [], payment: pay("TRX000009") }).ok);
    assert.match(s.setContestOpen("team", true).errors.form, /10 January 2027, is over/);
    assert.ok(s.adminAddMember(r.id, c).ok, "the admin still can");
  });
  const solo = s.registerSolo(d, "cad", pay("TRX000002"), { software: "Other" }).reg, send = { paidTo: s.numbers("cad")[0].method + "|" + s.numbers("cad")[0].number, sender: "01710000000", trxId: "TRX000003" };
  s.setPaymentStatus(solo.id, "rejected");
  assert.match(on("2027-01-21", () => s.resubmitPayment(d, solo.id, send)).errors.form, /Changes are closed/);
  assert.ok(on("2027-01-20", () => s.resubmitPayment(d, solo.id, send)).ok, "a rejected payment can be sent again until the hard deadline");
  assert.ok(on("2027-01-21", () => s.adminUpdateEntry(solo.id, { info: {}, payment: { ...pay("TRX000004"), amount: 200, owed: 0 } })).ok);
});
test("deadlines: whoever was paying has one more hour, and the dates keep their order", () => {
  const cfg = copy(), { s, ids: [a, b] } = setup(2, cfg), end = new Date("2027-01-23T00:00:00+06:00").getTime(), at = (min) => new Date(end + min * 60000);
  const entry = { info: {}, memberIds: [], refCode: "" }, money = { paidTo: s.numbers("quiz")[0].method + "|" + s.numbers("quiz")[0].number, sender: "01710000000", trxId: "TRX000001" };
  assert.ok(s.holdRegistration(a, "quiz", entry, at(-5)).ok);
  const real = C.now;
  try {
    C.now = () => at(70); assert.ok(!s.registerHeld(a, "quiz", entry, money, at(70)).ok);
    C.now = () => at(20); assert.ok(!s.holdRegistration(b, "quiz", entry, at(20)).ok);
    assert.ok(s.registerHeld(a, "quiz", entry, money, at(20)).ok);
  } finally { C.now = real; }
  assert.match(s.setFinalDay("2027-01-20").errors.day, /later deadline/);
  assert.ok(s.setFinalDay("").errors.day && s.setFinalDay("2027-01-26").ok);
  const seg = cfg.segments.find((x) => x.id === "quiz");
  assert.match(s.saveContest("quiz", typed(seg, { closes: "2027-01-27" }), false).errors.closes, /hard deadline, 26 January 2027/);
  assert.ok(s.saveContest("quiz", typed(seg, { closes: "" }), false).errors.closes);
  assert.ok(s.saveContest("quiz", typed(seg, { closes: "2027-01-26" }), false).ok && seg.closes === "2027-01-26");
});

test("volunteers: only BUET Civil, one event, and the group link once selected", () => {
  const s = C.createStore(copy());
  const civil = s.createProfile(person(1, { studentId: "2104018" })).user.id, other = s.createProfile(person(2, { studentId: "2105018" })).user.id;
  const ruet = s.createProfile(person(3, { university: "RUET", studentId: "2104018" })).user.id;
  assert.ok(s.volunteer(civil) && !s.volunteer(other) && !s.volunteer(ruet));
  const good = { batch: "21", section: "A", facebook: "facebook.com/x", event: "4" };
  assert.deepEqual(Object.keys(s.applyVolunteer(civil, {}).errors), ["batch", "section", "facebook", "event"]);
  assert.ok(s.applyVolunteer(civil, Object.assign({}, good, { event: "99" })).errors.event);
  assert.ok(!s.applyVolunteer(other, good).ok && !s.applyVolunteer(ruet, good).ok);
  assert.ok(s.applyVolunteer(civil, good).ok && s.applyVolunteer(civil, Object.assign({}, good, { event: "5" })).ok);
  assert.ok(s.setGroup(5, "https://evil.com/x").errors.link && s.setGroup(5, "facebook.com/groups/x").ok);
  assert.equal(s.volunteer(civil).mine.link, "");
  assert.ok(!s.selectVolunteers(4, [civil], true).ok && s.selectVolunteers(5, [civil], true).ok);
  assert.equal(s.volunteer(civil).mine.link, "https://facebook.com/groups/x");
  assert.ok(!s.applyVolunteer(civil, good).ok);
  assert.equal(s.kitData().people.find((p) => p.id === civil).paid, "yes");
  assert.equal(s.stats().confirmed, 1);
  assert.equal(s.stats().expected, 1);
  assert.equal(s.stats().sizes.reduce((n, x) => n + x.confirmed, 0), 1);
  assert.match(s.toCsv(s.exportList("", "confirmed", ["id", "contests"])), /Volunteer: Paper Tower Challenge/);
  assert.ok(s.selectVolunteers(5, [civil], false).ok);
  assert.equal(s.stats().confirmed, 0);
  assert.equal(s.volunteer(civil).mine.link, "");
  s.openVolunteers(false);
  assert.ok(!s.applyVolunteer(civil, good).ok);
});

test("a BUET Civil ID can be written with or without the century", () => {
  const civil = (id) => C.isBuetCivil({ university: "Bangladesh University of Engineering & Technology (BUET)", studentId: id });
  ["2104109", "202104109", "2021-04-109", "2004001"].forEach((id) => assert.ok(civil(id), id));
  ["2105109", "202105109", "20210104109", "2021041", ""].forEach((id) => assert.ok(!civil(id), id));
  assert.equal(C.volBatchOf("202304072"), "23");
  assert.equal(C.volBatchOf("2304072"), "23");
  assert.equal(C.volBatchOf("202004072"), "");
});

test("the admin adds anyone as a volunteer, moves them and removes them, with the form closed", () => {
  const s = C.sampleState ? C.createStore(CONFIG, C.sampleState(CONFIG)) : null;
  const ruet = s.state.users.find((u) => /RUET/.test(u.university)).id;
  s.openVolunteers(false);
  assert.ok(s.setVolunteer(ruet, 99).errors.event && !s.setVolunteer("CEL-9999", 4).ok);
  assert.ok(s.setVolunteer(ruet, 4).ok);
  assert.equal(s.volunteerEvent(ruet), "House of Trusses");
  assert.ok(s.setVolunteer(ruet, 9).ok);
  assert.equal(s.volunteerEvent(ruet), "Sports");
  assert.ok(s.volunteerIds().includes(ruet));
  assert.ok(s.volunteerDetails(ruet, {}).errors.form && s.volunteerDetails(ruet, { facebook: "evil.com/x" }).errors.facebook);
  assert.ok(s.volunteerDetails(ruet, { facebook: "facebook.com/x", section: "A" }).ok);
  assert.deepEqual([s.volunteerAdmin().list[0].facebook, s.volunteerAdmin().list[0].section, s.volunteerEvent(ruet)], ["https://facebook.com/x", "", "Sports"]);
  assert.ok(s.setVolunteer(ruet, 0).ok);
  assert.equal(s.volunteerEvent(ruet), "");
  assert.equal(s.volunteerAdmin().list.length, 1, "they gave their details, so they stay on the list, not selected");
  const other = s.state.users.find((u) => /SUST/.test(u.university)).id;
  assert.ok(s.setVolunteer(other, 4).ok && s.setVolunteer(other, 0).ok);
  assert.equal(s.volunteerAdmin().list.length, 1, "without details nothing is left");
  assert.ok(!s.volunteerDetails(other, { facebook: "facebook.com/x" }).ok);
});

test("the student ID locks for selected volunteers and confirmed payments, and the two BUET forms are one ID", () => {
  const s = C.createStore(copy()), BUET = s.findUniversity("BUET") || "BUET";
  const a = s.createProfile(person(1, { university: BUET, studentId: "2104018" })).user.id, b = s.createProfile(person(2, { university: BUET, studentId: "2105018" })).user.id;
  const edit = (id, more) => s.updateProfile(id, Object.assign({ name: s.user(id).name, phone: s.user(id).phone, tshirt: "M" }, more));
  assert.ok(edit(b, { studentId: "202104018" }).errors.studentId);
  assert.ok(s.createProfile(person(3, { university: BUET, studentId: "202104018" })).errors.studentId);
  assert.ok(edit(b, { studentId: "2104019" }).ok && s.volunteer(b));
  assert.ok(s.applyVolunteer(b, { batch: "21", section: "A", facebook: "facebook.com/x", event: "4" }).ok);
  assert.ok(edit(b, { studentId: "2105019" }).errors.studentId, "an applicant stays Civil");
  s.selectVolunteers(4, [b], true);
  assert.match(edit(b, { studentId: "2104020" }).errors.form, /selected volunteer/);
  assert.ok(edit(b, { name: "Other Name" }).ok);
  const r = s.registerSolo(a, "cad", pay("TRX000901"), { software: "AutoCAD" }).reg;
  assert.ok(edit(a, { studentId: "2104021" }).ok);
  s.setPaymentStatus(r.id, "verified");
  assert.match(edit(a, { studentId: "2104022" }).errors.form, /payment is confirmed/);
});

test("other apps' browsers are recognised", () => {
  const fs = require("node:fs"), path = require("node:path");
  const box = { Celenica: { ui: {} } };
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/views/help.js"), "utf8"))(box);
  const inside = box.Celenica.insideApp;
  assert.deepEqual(inside("Mozilla/5.0 (Linux; Android 14; wv) Chrome/131 [FB_IAB/FB4A;FBAV/490]"), { name: "Facebook", android: true });
  assert.deepEqual(inside("Mozilla/5.0 (iPhone) Mobile [FBAN/MessengerForiOS;FBAV/490]"), { name: "Messenger", android: false });
  assert.equal(inside("Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile Safari/537.36"), null);
});
