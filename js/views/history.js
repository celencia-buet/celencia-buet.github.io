// The History screens, for the admin on the live site: one on each person and entry, and one for everything
// (Settings). The rows are app.audit_log, read by admin_history (17-history-errors.sql).
// This file turns database rows into sentences. A new table or column that is logged shows up by itself in a
// plain form ("Changed ..."); add it to TABLES below for a better sentence.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var zone = { timeZone: "Asia/Dhaka" };
  var STATUS = { pending: "being checked", verified: "confirmed", rejected: "rejected" };
  var ROLES = { admin: "admin", payments: "payment checker", volunteer: "station volunteer", helpdesk: "help desk",
    truss_desk: "truss desk", truss_station: "test station", vol_manager: "volunteer manager" };
  var LABELS = { name: "Full name", email: "Email", phone: "Mobile number", university: "University", student_id: "Student ID", tshirt: "T-shirt size",
    team_name: "Team name", pay_method: "Paid with", pay_sender: "Number paid from", pay_trx: "Transaction ID", pay_amount: "Amount",
    ref_code: "Code", token_limit: "Places", active: "Switched on", fee: "Fee", seat_limit: "Seat limit", min_members: "Smallest team", max_members: "Largest team",
    date_text: "Date", venue: "Venue", about: "About", rules: "Rules", fields: "Questions", pay_to: "Sent to", discount: "Discount", owed: "Still to pay", pay2: "Second payment", post: "Post", contests: "Contests",
    registration_opens: "Registration opens", registration_closes: "Registration closes", answers_editable_until: "Answers can be changed until",
    event_name: "Event name", token_per: "Places counted per", stations: "Stations", station_plan: "Station split", kit_qr: "QR on passes",
    sizes_locked: "Shirt sizes locked", stations_closed_at: "Stations closed", grams: "Weight (g)", weight: "Weight (g)", load_kg: "Load (kg)", deform_mm: "Deformation (mm)",
    station: "Station", contest: "Contest", paused_at: "Results paused", closed: "Closed stations", role: "Role",
    club: "Club", before: "Ambassador before", before_text: "Where", reach: "Students they can reach", why: "Why", page: "Page text",
    code_mode: "Codes give", later_text: "Words about money back", type: "Solo or team", tba: "TBA", closes: "Deadline", final_day: "Hard deadline" };
  // Columns that say nothing to a person.
  var SKIP = { number: 1, id: 1, only_row: 1, created_at: 1, added_at: 1, saved_at: 1, made_at: 1, has_token: 1, place: 1 };

  function time(at) { return new Date(at).toLocaleTimeString("en-US", Object.assign({ hour: "numeric", minute: "2-digit" }, zone)); }
  function dayKey(at) { return new Date(at).toLocaleDateString("en-CA", zone); }
  function day(at) {
    var k = dayKey(at);
    if (k === dayKey(Date.now())) return "Today";
    if (k === dayKey(Date.now() - 86400000)) return "Yesterday";
    return new Date(at).toLocaleDateString("en-GB", Object.assign({ day: "numeric", month: "long" },
      k.slice(0, 4) === dayKey(Date.now()).slice(0, 4) ? {} : { year: "numeric" }, zone));
  }
  C.when = function (at) { return day(at) + ", " + time(at); };

  function show(key, v) {
    if (v === null || v === undefined || v === "") return "empty";
    if (key === "code_mode") return v === "later" ? "money back later" : "money off now";
    if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)) return "a file";
    if (typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v)) return C.text.date(v);
    if (v === true) return "yes";
    if (v === false) return "no";
    if (/phone|sender|pay_to/.test(key) && /^\+880/.test(v)) return C.text.localPhone(v);
    if (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v)) return C.when(v);
    var text = typeof v === "object" ? JSON.stringify(v) : String(v);
    return text.length > 120 ? text.slice(0, 117) + "..." : text;
  }
  function label(key) { return LABELS[key] || key.replace(/_/g, " ").replace(/^./, function (x) { return x.toUpperCase(); }); }
  // [[label, before, after]] for the columns that differ.
  function diff(o, n, keys) {
    return (keys || Object.keys(Object.assign({}, o, n)).filter(function (k) { return !SKIP[k]; }))
      .filter(function (k) { return JSON.stringify(o[k] === undefined ? null : o[k]) !== JSON.stringify(n[k] === undefined ? null : n[k]); })
      .map(function (k) {
        // Long lists and settings are named, not printed.
        var big = [o[k], n[k]].some(function (v) { return v && typeof v === "object"; });
        return big ? [label(k)] : [label(k), show(k, o[k]), show(k, n[k])];
      });
  }

  // One saved change, which may be several rows, as [{ what, tone, about, diff, person, entry }].
  function describe(change, data, contestName) {
    var out = [], rows = change.rows, actor = data.actors[change.who] || {};
    var name = function (n) { var p = data.people[n]; return p ? p.name : "Someone"; };
    var isActor = function (n) { return !!actor.name && !actor.me && name(n) === actor.name; };
    var of = function (what, action) { return rows.filter(function (r) { return r.what === what && (!action || r.action === action); }); };
    var entry = function (id) { return data.entries[id] || { contest: "", team: null }; };
    var about = function (contest, team, trx) { return [contestName(contest), team, trx ? "TrxID " + trx : null].filter(Boolean).join(", "); };
    var put = function (x) { out.push(Object.assign({ diff: [] }, x)); };
    var newEntries = {}, goneEntries = {}, moved = {};
    of("entries", "insert").forEach(function (r) { newEntries[r.new.id] = true; });
    of("entries", "delete").forEach(function (r) { goneEntries[r.old.id] = true; });
    of("entries", "update").forEach(function (r) { if (r.old.contest_id !== r.new.contest_id) moved[r.new.id] = true; });

    var TABLES = {
      entries: function (r) {
        var o = r.old, n = r.new, row = n || o, base = { entry: row.id, person: row.leader };
        var add = function (x) { put(Object.assign({}, base, x)); };
        if (!o) {
          var invited = of("members", "insert").filter(function (m) { return m.new.entry_id === n.id && m.new.status === "invited"; })
            .map(function (m) { return name(m.new.profile); });
          return add({ what: n.team_name ? "Registered team " + n.team_name : "Registered and sent payment details",
            about: about(n.contest_id, null, n.pay_trx) + (invited.length ? ", invited " + invited.join(" and ") : "") });
        }
        if (!n) return add({ what: isActor(o.leader) ? "Registration cancelled" : "Entry deleted", tone: "no", about: about(o.contest_id, o.team_name, o.pay_trx) });
        var pay = diff(o, n, ["pay_method", "pay_sender", "pay_trx", "pay_to", "pay_amount", "discount", "owed"]);
        var again = o.pay_status === "rejected" && n.pay_status === "pending" && (pay.length > 0 || isActor(n.leader));
        var rest = !o.pay2 && n.pay2;
        if (rest) { pay = []; add({ what: "Sent the rest of the payment", about: about(n.contest_id, n.team_name, n.pay2.trx) }); }
        if (again) add({ what: "Sent payment details again", about: about(n.contest_id, n.team_name), diff: pay });
        else if (o.pay_status !== n.pay_status) add({ about: about(n.contest_id, n.team_name, n.pay_trx),
          what: n.pay_status === "pending" ? "Payment moved back to checking" : "Payment " + STATUS[n.pay_status],
          tone: n.pay_status === "verified" ? "yes" : n.pay_status === "rejected" ? "no" : "" });
        var sent = false, other = (again ? [] : pay).concat(diff(o, n, ["team_name", "ref_code"]));
        if (o.contest_id === n.contest_id) Object.keys(Object.assign({}, o.info, n.info)).forEach(function (k) {
          var a = (o.info || {})[k] || "", b = (n.info || {})[k] || "";
          if (a === b) return;
          if (show(k, b) === "a file") { sent = true; add({ what: a ? "Sent a new file" : "Sent a file", about: about(n.contest_id, n.team_name) }); }
          else other.push(["Answer: " + k, show(k, a), show(k, b)]);
        });
        if (other.length) add({ what: "Entry changed", about: about(n.contest_id, n.team_name), diff: other });
        if (!!o.files_open !== !!n.files_open && !sent) add({ what: n.files_open ? "File unlocked" : "File locked again", about: about(n.contest_id, n.team_name) });
        if (o.contest_id !== n.contest_id) add({ what: "Moved to another contest", about: n.team_name || name(n.leader), diff: [["Contest", contestName(o.contest_id), contestName(n.contest_id)]] });
        if (o.leader !== n.leader) add({ what: "Leader changed", about: about(n.contest_id, n.team_name), diff: [["Leader", name(o.leader), name(n.leader)]] });
      },
      members: function (r) {
        var o = r.old, n = r.new, m = n || o, e = entry(m.entry_id), who = name(m.profile);
        if (newEntries[m.entry_id] || goneEntries[m.entry_id] || moved[m.entry_id]) return;   // said by the entry itself
        var x = { person: m.profile, entry: m.entry_id, about: about(e.contest, e.team) };
        if (!n) x = Object.assign(x, o.status === "invited" ? { what: "Invite to " + who + " withdrawn" }
          : o.status === "declined" ? { what: who + " taken off the list, after declining" }
          : { what: isActor(m.profile) ? who + " left the team" : who + " removed from the team", tone: "no" });
        else if (o && o.status === n.status) return;
        else x.what = who + (n.status === "invited" ? " was invited" : n.status === "declined" ? " declined the invite"
          : isActor(m.profile) || (o && o.status === "invited") ? " joined the team" : " was added to the team");
        put(x);
      },
      profiles: function (r) {
        var p = r.new || r.old;
        if (!r.old) return put({ what: "Made a profile", about: p.name, person: p.number });
        if (!r.new) return put({ what: "Profile deleted", tone: "no", about: p.name + ", " + (data.people[p.number] || {}).id, person: p.number });
        put({ what: "Profile changed", about: p.name, person: p.number, diff: diff(r.old, r.new) });
      },
      staff: function (r) {
        var s = r.new || r.old, role = ROLES[s.role] || s.role;
        if (r.old && r.new) return put({ what: "Role changed", about: s.email, diff: [["Role", ROLES[r.old.role] || r.old.role, role]] });
        put({ what: r.new ? "Gave access" : "Removed access", tone: r.new ? "" : "no", about: s.email + ", " + role });
      },
      contests: function (r) {
        var c = r.new || r.old;
        if (!r.old || !r.new) return put({ what: r.new ? "Added a contest" : "Deleted a contest", tone: r.new ? "" : "no", about: c.name });
        if (r.old.open !== r.new.open) put({ what: c.open ? "Opened a contest" : "Closed a contest", about: c.name });
        var d = diff(r.old, r.new).filter(function (x) { return x[0] !== "Open"; });
        if (d.length) put({ what: "Contest changed", about: c.name, diff: d });
      },
      notices: function (r) {
        var n = r.new || r.old;
        put({ what: !r.old ? "Added a notice" : !r.new ? "Removed a notice" : "Notice changed", about: n.heading || n.body, diff: r.old && r.new ? diff(r.old, r.new) : [] });
      },
      universities: function (r) {
        var u = r.new || r.old;
        if (!r.old) return put({ what: u.approved === false ? "Typed a new university" : "Added a university", about: u.name });
        if (!r.new) return put({ what: "University removed from the list", about: u.name });
        put({ what: !r.old.approved && r.new.approved ? "University approved" : "University renamed", about: u.name,
          diff: r.old.name !== r.new.name ? [["Name", r.old.name, r.new.name]] : [] });
      },
      ambassadors: function (r) {
        var a = r.new || r.old, kind = a.kind === "club" ? "club" : "ambassador";
        put({ what: !r.old ? "Added " + (kind === "club" ? "a club" : "an ambassador") + " code" : !r.new ? "Removed a code" : "Code changed",
          about: a.code + ", " + (a.club || name(a.profile)), person: a.profile, diff: r.old && r.new ? diff(r.old, r.new, ["token_limit", "discount", "active", "club"]) : [] });
      },
      applications: function (r) {
        var a = r.new || r.old, x = { about: name(a.profile), person: a.profile };
        if (!r.old) x.what = "Applied as campus ambassador";
        else if (!r.new) x.what = "Ambassador application removed";
        else if (r.old.choice !== r.new.choice) Object.assign(x, a.choice === "yes" ? { what: "Marked as selected for ambassador", tone: "yes" }
          : a.choice === "no" ? { what: "Marked as not selected for ambassador", tone: "no" } : { what: "Ambassador choice cleared" });
        else Object.assign(x, { what: "Ambassador application changed", diff: diff(Object.assign({}, r.old.answers, r.old), Object.assign({}, r.new.answers, r.new),
          ["year", "department", "facebook", "linkedin", "whatsapp", "role", "post", "club", "before", "before_text", "reach", "why"]) });
        put(x);
      },
      volunteers: function (r) {
        var v = r.new || r.old, picked = r.old && r.new && r.old.selected !== r.new.selected;
        put({ what: !r.old ? (v.selected ? "Added as a volunteer" : "Applied as a volunteer") : !r.new ? (v.selected ? "No longer a volunteer" : "Volunteer application removed") : picked ? (r.new.selected ? "Selected as a volunteer" : "No longer selected as a volunteer") : v.selected && r.old.event !== r.new.event ? "Moved to another volunteer team" : "Volunteer application changed",
          tone: picked ? (r.new.selected ? "yes" : "no") : undefined, about: name(v.profile), person: v.profile, diff: r.old && r.new ? diff(r.old, r.new, ["batch", "section", "facebook"]) : [] });
      },
      vol_events: function (r) {
        var e = r.new || r.old;
        put({ what: "Volunteer group link changed", about: e.name, diff: r.old && r.new ? diff(r.old, r.new, ["link"]) : [] });
      },
      call_setup: function (r) {
        put({ what: r.old && r.new && !r.old.published_at && r.new.published_at ? "Published the ambassador results" : "Ambassador call changed", about: "",
          diff: r.old && r.new ? diff(r.old, r.new, ["opens_at", "closes_at", "form_url", "page"]) : [] });
      },
      submissions: function (r) {
        var s = r.new || r.old;
        put({ what: !r.old ? "Added a file form" : !r.new ? "Removed a file form" : "File form changed", about: contestName(s.contest_id), diff: r.old && r.new ? diff(r.old, r.new) : [] });
      },
      pay_numbers: function (r) {
        var n = r.new || r.old;
        put({ what: !r.old ? "Added a payment number" : !r.new ? "Removed a payment number" : n.shown ? "Payment number shown again" : "Payment number hidden", tone: r.new ? "" : "no",
          about: contestName(n.contest_id) + ", " + n.method + " " + C.text.localPhone(n.number) });
      },
      kits: function (r) {
        var k = r.new || r.old, at = k.station ? "Station " + k.station : "Help desk";
        put({ what: !r.old ? "Kit given" : !r.new ? "Kit hand-out undone" : "Kit record changed", tone: !r.old ? "yes" : !r.new ? "no" : "",
          about: name(k.profile) + ", " + at, person: k.profile });
      },
      trusses: function (r) {
        var o = r.old, t = r.new || r.old, e = entry(t.entry);
        var x = { entry: t.entry, about: "T-" + String(t.number).padStart(3, "0") + (e.team ? ", " + e.team : ""), diff: [] };
        var turned = function (key) { return (!o || !o[key]) && !!t[key]; };
        if (!r.new) x.what = "Truss ID removed";
        else if (!o) x.what = "Truss ID given";
        else if (turned("received_at")) x = Object.assign(x, { what: "Truss accepted", tone: "yes" });
        else if (turned("tested_at")) x = Object.assign(x, { what: "Truss result saved", diff: diff(o, t, ["load_kg", "deform_mm"]) });
        else if (o.received_at && !t.received_at) x.what = "Truss acceptance undone";
        else if (o.station !== t.station) x = Object.assign(x, { what: "Truss moved", diff: diff(o, t, ["station"]) });
        else if (turned("called_at")) x.what = "Truss called to station " + t.station;
        else if (o.missed !== t.missed) x.what = "Truss team was not here";
        else x = Object.assign(x, { what: "Truss changed", diff: diff(o, t) });
        put(x);
      },
      settings: function (r) { put({ what: "Settings changed", about: "", diff: r.old && r.new ? diff(r.old, r.new) : [] }); },
      truss_setup: function (r) { put({ what: "Truss contest settings changed", about: "", diff: r.old && r.new ? diff(r.old, r.new) : [] }); }
    };
    rows.forEach(function (r) {
      if (Object.prototype.hasOwnProperty.call(TABLES, r.what)) return TABLES[r.what](r);
      put({ what: "Changed " + r.what.replace(/_/g, " "), about: "", diff: r.old && r.new ? diff(r.old, r.new) : [] });
    });
    // An entry's members can be all there is to say about a row that was cut off.
    if (!out.length) put({ what: "Saved a change", about: "" });
    return out;
  }
  C.describeChange = describe;

  function by(change, data) {
    var a = data.actors[change.who] || {};
    if (a.me) return "You (admin)";
    if (change.who === "database owner") return "You, in the Supabase SQL editor";
    return (a.name || change.who) + (a.role ? " (" + (ROLES[a.role] || a.role) + ")" : "");
  }

  // `links`: buttons to the person and the entry. Left out on their own pages.
  function rows(app, data, links) {
    var h = C.ui.h, last = "", out = [];
    var contestName = function (id) { var s = app.config.segments.filter(function (g) { return g.id === id; })[0]; return s ? s.name : id; };
    data.changes.forEach(function (c) {
      var d = day(c.at), items = describe(c, data, contestName);
      if (d !== last) out.push(h("h3", { class: "hx-day" }, d));
      last = d;
      out.push(h("div", { class: "hx-row" }, h("div", { class: "hx-time" }, time(c.at)), h("div", null,
        items.map(function (e) {
          var u = e.person && data.people[e.person], r = e.entry && data.entries[e.entry];
          return h("div", { class: "hx-item" }, h("b", { class: e.tone || null }, e.what), e.about ? h("div", null, e.about) : null,
            e.diff.length ? h("ul", { class: "hx-diff" }, e.diff.map(function (x) {
              return h("li", null, x.length === 1 ? h("span", null, x[0] + " changed")
                : [h("span", null, x[0] + ": "), h("del", null, x[1]), " to ", h("ins", null, x[2])]); })) : null,
            links && u && u.there ? C.ui.button("Open " + u.id, function () { app.go("#/manage/person/" + u.id); }, "hx-link") : null,
            links && r && r.there ? C.ui.button("Open entry", function () { app.go("#/manage/entry/" + e.entry); }, "hx-link") : null);
        }),
        c.count > c.rows.length ? h("p", { class: "hx-by" }, "Part of a change to " + c.count + " records.") : null,
        h("p", { class: "hx-by" }, "By " + by(c, data)))));
    });
    return out;
  }

  // Fills `box` once the answer is here. `draw(data)` returns what goes in it.
  C.views.later = function (box, ask, draw) {
    var h = C.ui.h;
    box.replaceChildren(h("p", { class: "hint" }, "Loading..."));
    ask().then(function (data) {
      box.replaceChildren.apply(box, [].concat(C.ui.safe("history or errors", function () { return draw(data); })));
    }, function (e) {
      box.replaceChildren(h("p", { class: "error" }, e.code === "PGRST202" || e.code === "42883"
        ? "Run database/17-history-errors.sql in Supabase to switch this on."
        : "Could not load. " + (e.code ? e.message : "Check your internet and try again.")),
        C.ui.button("Try again", function () { C.views.later(box, ask, draw); }, "quiet small"));
    });
    return box;
  };

  // At the bottom of a person's page and an entry's page: the newest four, then all of the first twenty, then older ones.
  function section(app, filter) {
    var h = C.ui.h, box = h("div");
    var got = null;
    function draw(open) {
      var view = open ? got : Object.assign({}, got, { changes: got.changes.slice(0, 4) });
      return (got.changes.length ? rows(app, view, false) : [h("p", null, "Nothing yet.")]).concat(
        !open && (got.changes.length > 4 || got.next) ? [C.ui.button("Show more", function () { box.replaceChildren.apply(box, draw(true)); }, "quiet hx-more")]
          : open && got.next ? [C.ui.button("Show older", function (e) {
            e.target.disabled = true;
            app.store.history(Object.assign({ before: got.next }, filter)).then(function (d) {
              got = { changes: got.changes.concat(d.changes), next: d.next, people: Object.assign({}, got.people, d.people),
                entries: Object.assign({}, got.entries, d.entries), actors: Object.assign({}, got.actors, d.actors) };
              box.replaceChildren.apply(box, draw(true));
            }, function () { e.target.disabled = false; C.ui.toast("Could not load. Check your internet and try again."); });
          }, "quiet hx-more")] : []);
    }
    C.views.later(box, function () { return app.store.history(filter); }, function (d) { got = d; return draw(false); });
    return h("section", { class: "sheet", id: "history" }, h("h3", null, "History"),
      h("p", { class: "hint" }, "Every change, newest first. Only you see this."), box);
  }
  C.views.personHistory = function (app, u) { return section(app, { person: u.id }); };
  C.views.entryHistory = function (app, r) { return section(app, { entry: r.id }); };

  // Settings, "History": everything on the site, twenty changes a page.
  C.views.historyPage = function (app) {
    var h = C.ui.h, at = app.session.history || (app.session.history = { kind: "", by: "", from: [null] });
    var box = h("div"), chips = h("div");
    function choose(key, value) { at[key] = value; at.from = [null]; load(); }
    function turn(from) { at.from = from; load(); window.scrollTo(0, 0); }
    var seq = 0;
    function load() {
      var mine = ++seq, inner = h("div");
      chips.replaceChildren(C.ui.chips([["", "All"], ["pay", "Payments"], ["people", "Profiles"], ["teams", "Teams"], ["event", "Event day"], ["site", "Site"]],
        at.kind, function (v) { choose("kind", v); }));
      box.replaceChildren(inner);
      C.views.later(inner, function () { return app.store.history({ kind: at.kind, by_who: at.by, before: at.from[at.from.length - 1] }); }, function (d) {
        if (mine !== seq) return [];
        var back = C.ui.button("Previous", function () { turn(at.from.slice(0, -1)); }, "quiet small"), next = C.ui.button("Next", function () { turn(at.from.concat(d.next)); }, "quiet small");
        back.disabled = at.from.length < 2;
        next.disabled = !d.next;
        return (d.changes.length ? rows(app, d, true) : [h("p", null, "Nothing here.")])
          .concat(at.from.length > 1 || d.next ? [h("div", { class: "row pager" }, back, h("span", null, "Page " + at.from.length), next)] : []);
      });
    }
    var who = h("select", { "aria-label": "Changed by", id: "history-by", onchange: function (e) { choose("by", e.target.value); } },
      [["", "By anyone"], ["me", "By you"], ["staff", "By your helpers"], ["participants", "By participants"]].map(function (o) { return h("option", { value: o[0] }, o[1]); }));
    who.value = at.by;
    load();
    return h("div", { class: "stack" }, h("div", { class: "row filters" }, chips, who),
      h("section", { class: "sheet", id: "history" }, h("h2", null, "History"),
        h("p", { class: "hint" }, "Who changed what, and when. Nothing here can be edited or deleted from the site."), box));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
