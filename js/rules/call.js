// The call for campus ambassadors: when it is open, applying, choosing people and publishing the results.
// The live site does the changes in the database (database/18-ambassador-call.sql); this is the demo's copy.
// callState, callDates and formProblem are used by both.
(function (C) {
  "use strict";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  C.callYears = ["1st", "2nd", "3rd", "4th", "5th", "Masters"];

  function dhaka(at) {
    var p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(at)).split("-");
    return { iso: p.join("-"), m: MONTHS[p[1] - 1], d: +p[2] };
  }

  // null means the link can be used.
  C.formProblem = function (url) {
    if (!url) return null;
    if (!/^https:\/\/docs\.google\.com\/forms\/\S+$/.test(url)) return "This is not a Google Forms link.";
    if (url.indexOf("CELID") < 0) return "CELID is missing. In the form, use Get pre-filled link and type CELID in the CEL ID box.";
    return null;
  };

  C.rules.call = function (ctx) {
    var state = ctx.state, api = ctx.api, config = ctx.config;
    function done(extra) { ctx.changed(); return C.result.ok(extra); }
    function call() { return state.callDates || config.call; }
    function people() { return state.applicants || (state.applicants = []); }

    // null (no call), "soon", "open", "review" (closed, being read) or "done" (results published).
    api.callState = function (now) {
      var c = call(), t = now || new Date();
      if (!c || !c.opens) return null;
      if (c.published || state.callPublished) return "done";
      return t < new Date(c.opens) ? "soon" : t <= new Date(c.closes) ? "open" : "review";
    };
    // { range: "1 to 7 Jan", first: "1 Jan", last: "7 Jan", opens: "2027-01-01", closes: "2027-01-07" }
    api.callDates = function () {
      var c = call();
      if (!c || !c.opens) return null;
      var a = dhaka(c.opens), b = dhaka(c.closes);
      return { range: a.d + (a.m === b.m ? "" : " " + a.m) + " to " + b.d + " " + b.m, first: a.d + " " + a.m, last: b.d + " " + b.m,
               opens: a.iso, closes: b.iso };
    };

    api.myCall = function (userId, now) {
      var a = people().find(function (x) { return x.userId === userId; });
      if (!a) return null;
      var code = api.ambassadorFor(userId);
      return { year: a.year, why: a.why, formUrl: api.callState(now) === "open" ? api.formUrl("call") : "",
        result: api.callState(now) !== "done" ? null : a.choice === "yes" || (code && code.kind === "amb") ? "yes" : "no" };
    };
    api.applyAmbassador = function (userId, d, now) {
      var s = api.callState(now), why = C.text.lines(d.why), errors = {};
      if (s === null || s === "soon") return C.result.message("Applications have not opened yet.");
      if (s !== "open") return C.result.message("Applications are closed.");
      if (C.callYears.indexOf(d.year) < 0) errors.year = "Choose your year.";
      if (why.length < 10) errors.why = "Write a sentence or two.";
      else if (why.length > 600) errors.why = "Keep it under 600 characters.";
      if (Object.keys(errors).length) return C.result.fields(errors);
      var a = people().find(function (x) { return x.userId === userId; });
      if (!a) people().push(a = { userId: userId, choice: null, at: new Date().toISOString() });
      a.year = d.year;
      a.why = why;
      return done();
    };

    // Everything the organiser sees. null means the live database file has not been run.
    api.callAdmin = function () {
      var c = call();
      if (!c) return null;
      return { opens: c.opens, closes: c.closes, published: !!state.callPublished, formUrl: api.formUrl("call"),
        list: people().filter(function (a) { return api.user(a.userId); }).map(function (a) {
          var u = api.user(a.userId);
          return { id: u.id, name: u.name, university: u.university, phone: u.phone, email: u.email, year: a.year, why: a.why, choice: a.choice, at: a.at };
        }) };
    };
    api.chooseApplicant = function (id, choice) {
      var a = people().find(function (x) { return x.userId === id; });
      if (state.callPublished) return C.result.message("The results are published. Add a code under Codes to include someone else.");
      if (!a) return C.result.message("This person has not applied.");
      a.choice = choice;
      return done();
    };
    api.publishCall = function (places, now) {
      var s = api.callState(now), chosen = people().filter(function (a) { return a.choice === "yes"; }), n = Number(places);
      if (s === "done") return C.result.message("The results are already published.");
      if (s !== "review") return C.result.message("Applications are still open. Publish after the last day.");
      if (!(n >= 1 && n <= 100000 && Math.floor(n) === n)) return C.result.message("Enter how many places each code gets.");
      if (!chosen.length) return C.result.message("Nobody is selected yet.");
      chosen.forEach(function (a) { if (!api.holdsCode(a.userId)) api.addAmbassador(a.userId, n, ""); });
      state.callPublished = true;
      return done({ selected: chosen.length });
    };
    api.setCallDates = function (opens, closes) {
      if (state.callPublished) return C.result.message("The results are published, so the dates cannot change.");
      if (!opens || !closes) return C.result.message("Choose both dates.");
      if (closes < opens) return C.result.message("The last day must be after the first.");
      state.callDates = { opens: opens + "T00:00:00+06:00", closes: closes + "T23:59:59+06:00" };
      return done();
    };

    // Google Form links: "call" is the CV form, anything else is a contest.
    api.formUrl = function (key) {
      var typed = (state.forms || {})[key];
      return typed !== undefined ? typed : ((api.segment(key).submit || {}).url || "");
    };
    api.setForm = function (key, url) {
      var u = String(url || "").trim(), problem = C.formProblem(u);
      if (problem) return C.result.fields({ form_url: problem });
      state.forms = state.forms || {};
      state.forms[key] = u;
      return done();
    };
    // Which contest the test queue screens belong to.
    api.hasQueue = function (segId) {
      var seg = api.segment(segId);
      return seg.tool === "queue" || !!(state.truss && state.truss.contest === segId);
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
