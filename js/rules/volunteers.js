// Volunteers: who can apply, applying, and selecting people. The live site does the changes in the database
// (database/25-volunteers.sql, 31-manage-volunteers.sql); this is the demo's copy. The C.vol... helpers at the top are used by both.
(function (C) {
  "use strict";
  // The database checks the same words.
  C.volBatches = ["21", "22", "23", "24", "25"];
  C.volSections = ["A", "B", "C"];

  // 04 in it is Civil Engineering: 2104018 is batch 21, Civil. The database checks the same (27-student-id.sql).
  C.isBuetCivil = function (u) { return !!u && /(^|\()BUET\)?$/.test(u.university || "") && /^\d\d04\d{3}$/.test(C.text.buetId(u.studentId)); };
  C.volBatchOf = function (id) { var b = C.text.buetId(id).slice(0, 2); return C.volBatches.indexOf(b) >= 0 ? b : ""; };

  C.volAnswers = function (d) {
    return { batch: d.batch || "", section: d.section || "", facebook: String(d.facebook || "").trim(), event: Number(d.event) || 0 };
  };
  C.volProblems = function (d) {
    var a = C.volAnswers(d), e = {};
    if (C.volBatches.indexOf(a.batch) < 0) e.batch = "Choose your batch.";
    if (C.volSections.indexOf(a.section) < 0) e.section = "Choose your section.";
    if (!C.socialLink(a.facebook, "facebook")) e.facebook = "Paste the link to your Facebook profile, like facebook.com/your.name";
    if (!a.event) e.event = "Choose one event.";
    return e;
  };

  C.volDetailProblems = function (d) {
    var a = C.volAnswers(d), e = {}, all = C.volProblems(d);
    if (a.section && all.section) e.section = all.section;
    if (a.facebook && all.facebook) e.facebook = all.facebook;
    if (!a.section && !a.facebook) e.form = "Nothing to save yet.";
    return e;
  };

  // The group of an event: a Messenger invite link, or a Facebook group. The clean address, or null.
  // The database checks the same (30-messenger-groups.sql).
  C.groupLink = function (typed) {
    var s = String(typed || "").trim(), m = s.length <= 300 && s.match(/^(?:https?:\/\/)?((?:m\.me\/j\/|(?:www\.)?messenger\.com\/)[^\s"<>]+)$/i);
    return m ? "https://" + m[1] : C.socialLink(s, "facebook") || null;
  };

  C.rules.volunteers = function (ctx) {
    var state = ctx.state, api = ctx.api;
    var EVENTS = ["Mechanics Mayhem", "Poster Paradox", "ResilAIence: The AI Datathon", "House of Trusses", "Paper Tower Challenge", "Eco-Concrete", "Draft It!", "Brainy Blitz", "Sports"];

    // { open, events: [{ id, name, link }], list: [{ userId, batch, section, facebook, event, selected }] }
    function vol() {
      return state.vol || (state.vol = { open: true, list: [], events: EVENTS.map(function (n, i) { return { id: i + 1, name: n, link: "" }; }) });
    }
    function find(id) { return vol().events.find(function (e) { return e.id === id; }); }
    function person(userId) { return vol().list.find(function (v) { return v.userId === userId; }); }
    function done() { ctx.changed(); return C.result.ok(); }

    api.volunteersOpen = function () { return vol().open; };
    // For one person: { events, mine }. Null for anyone who cannot volunteer. The group link is there only once selected.
    api.volunteer = function (userId) {
      var v = person(userId);
      if (!v && !C.isBuetCivil(api.user(userId))) return null;
      return { events: vol().events.map(function (e) { return { id: e.id, name: e.name }; }),
        mine: v ? { batch: v.batch, section: v.section, facebook: v.facebook, event: v.event, selected: v.selected, link: v.selected ? find(v.event).link : "" } : null };
    };
    api.applyVolunteer = function (userId, d) {
      var errors = C.volProblems(d), a = C.volAnswers(d), v = person(userId);
      if (!vol().open) return C.result.message("Volunteer applications are closed.");
      if (!C.isBuetCivil(api.user(userId))) return C.result.message("Only BUET Civil Engineering students can volunteer.");
      if (!errors.event && !find(a.event)) errors.event = "Choose one event.";
      if (Object.keys(errors).length) return C.result.fields(errors);
      if (v && v.selected) return C.result.message("You are already selected. To change something, contact the organisers.");
      if (!v) vol().list.push(v = { userId: userId, selected: false });
      Object.assign(v, a, { facebook: C.socialLink(a.facebook, "facebook") });
      return done();
    };

    // A selected volunteer gives their own section and Facebook link. Left empty, a value stays as it was.
    api.volunteerDetails = function (userId, d) {
      var v = person(userId), a = C.volAnswers(d), errors = C.volDetailProblems(d);
      if (!v || !v.selected) return C.result.message("You are not a selected volunteer. Reload the page.");
      if (Object.keys(errors).length) return C.result.fields(errors);
      if (a.section && C.isBuetCivil(api.user(userId))) v.section = a.section;
      if (a.facebook) v.facebook = C.socialLink(a.facebook, "facebook");
      return done();
    };

    // Everything the admin sees. Null means the live database file has not been run.
    api.volunteerAdmin = function () {
      return { open: vol().open, events: vol().events, list: vol().list.filter(function (v) { return api.user(v.userId); }).map(function (v) {
        var u = api.user(v.userId);
        return Object.assign({}, v, { id: u.id, name: u.name, studentId: u.studentId, phone: u.phone, email: u.email });
      }) };
    };
    // Selected people. They get a kit and a T-shirt, and count as confirmed. The same on the live site.
    function selected() { var d = api.volunteerAdmin(); return d ? d.list.filter(function (v) { return v.selected; }) : []; }
    api.volunteerIds = function () { return selected().map(function (v) { return v.id; }); };
    api.volunteerEvent = function (id) {
      var v = selected().find(function (x) { return x.id === id; });
      return v ? api.volunteerAdmin().events.find(function (e) { return e.id === v.event; }).name : "";
    };
    api.openVolunteers = function (open) { vol().open = !!open; return done(); };
    api.selectVolunteers = function (event, ids, pick) {
      var found = vol().list.filter(function (v) { return v.event === event && ids.indexOf(v.userId) >= 0; });
      if (!found.length) return C.result.message("They have changed their event. Press Refresh.");
      found.forEach(function (v) { v.selected = !!pick; });
      if (!pick) vol().list = vol().list.filter(function (v) { return v.facebook || found.indexOf(v) < 0; });   // never applied: nothing to keep
      return done();
    };
    // The admin puts someone in a team, moves them, or takes them out (event 0). Works when the form is closed, and without an application.
    api.setVolunteer = function (userId, event) {
      var v = person(userId), u = api.user(userId);
      if (!u) return C.result.message("This profile no longer exists.");
      if (event && !find(event)) return C.result.fields({ event: "Choose a team." });
      if (!event) {
        if (v && v.facebook) v.selected = false;      // they applied: keep the application
        else vol().list = vol().list.filter(function (x) { return x !== v; });
        return done();
      }
      if (!v) vol().list.push(v = { userId: userId, batch: C.isBuetCivil(u) ? C.volBatchOf(u.studentId) : "", section: "", facebook: "" });
      v.event = event;
      v.selected = true;
      return done();
    };
    api.setGroup = function (event, link) {
      var typed = String(link || "").trim(), url = typed && C.groupLink(typed);
      if (typed && !url) return C.result.fields({ link: "Paste the invite link of the Messenger group, like https://m.me/j/..." });
      find(event).link = url;
      return done();
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
