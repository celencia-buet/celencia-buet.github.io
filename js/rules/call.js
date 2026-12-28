// The call for campus ambassadors: when it is open, applying, choosing people and publishing the results.
// The live site does the changes in the database (database/18-ambassador-call.sql and 19-ambassador-questions.sql);
// this is the demo's copy. callState, callDates, callPage, formProblem, callAnswers and callProblems are used by both.
(function (C) {
  "use strict";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // The lists people choose from. The database checks the same words (19-ambassador-questions.sql), except departments.
  C.callYears = ["1st", "2nd", "3rd", "4th", "5th", "Masters"];
  C.callDepartments = ["Civil Engineering", "Water Resources Engineering", "Urban and Regional Planning", "Architecture"];   // and Other
  C.callRoles = ["None", "Member", "Executive", "Top post"];
  C.callReach = ["Under 50", "50 to 150", "More than 150"];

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

  // "facebook.com/x" becomes "https://facebook.com/x". Empty when it is not a link to that site.
  function social(url, site) {
    var m = String(url || "").trim().match(site === "facebook" ? /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.com|fb\.me)\/[^\s"<>]+)$/i
      : /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)*linkedin\.com\/[^\s"<>]+)$/i);
    return m && String(url).length <= 300 ? "https://" + m[1] : "";
  }
  C.socialLink = social;   // the volunteer form uses it too
  // Clubs name their posts differently, so these two write theirs out.
  function hasPost(role) { return role === "Executive" || role === "Top post"; }
  C.callHasPost = hasPost;

  // The form's fields as one set of answers. What does not apply is left out.
  C.callAnswers = function (d) {
    return { year: d.year || "", department: C.text.collapse(d.department === "Other" ? d.department_other : d.department),
      facebook: String(d.facebook || "").trim(), linkedin: String(d.linkedin || "").trim(),
      whatsapp: d.same_whatsapp ? "" : String(d.whatsapp || "").trim(),
      role: d.role || "", post: hasPost(d.role) ? C.text.collapse(d.post) : "", club: d.role === "None" ? "" : C.text.collapse(d.club),
      before: d.before || "", before_text: d.before === "Yes" ? C.text.lines(d.before_text) : "", reach: d.reach || "", why: C.text.lines(d.why) };
  };
  // What is wrong with the form, by field. An empty object means it can be sent.
  C.callProblems = function (d) {
    var a = C.callAnswers(d), e = {};
    if (!d.department) e.department = "Choose your department.";
    else if (a.department.length < 2) e.department_other = "Write your department.";
    if (C.callYears.indexOf(a.year) < 0) e.year = "Choose your year.";
    if (!social(a.facebook, "facebook")) e.facebook = "Paste the link to your Facebook profile, like facebook.com/your.name";
    if (a.linkedin && !social(a.linkedin, "linkedin")) e.linkedin = "Paste the link to your LinkedIn profile, or leave it empty.";
    if (!d.same_whatsapp && !C.text.phone(a.whatsapp)) e.whatsapp = "Enter an 11 digit Bangladeshi mobile number.";
    if (C.callRoles.indexOf(a.role) < 0) e.role = "Choose your role.";
    else if (hasPost(a.role) && a.post.length < 2) e.post = "Write your post in the club.";
    if (a.role && a.role !== "None" && a.club.length < 2) e.club = "Write the name of your club or chapter.";
    if (C.callReach.indexOf(a.reach) < 0) e.reach = "Choose how many.";
    if (["Yes", "No"].indexOf(a.before) < 0) e.before = "Choose yes or no.";
    else if (a.before === "Yes" && a.before_text.length < 3) e.before_text = "Write where, in a few words.";
    else if (a.before_text.length > 300) e.before_text = "Keep it under 300 characters.";
    if (a.why.length < 10) e.why = "Write a sentence or two.";
    else if (a.why.length > 600) e.why = "Keep it under 600 characters.";
    return e;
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

    // What the page says: { get, todo, email, fb, phones }. Anything empty stays hidden.
    api.callPage = function () { return state.callPage || (call() || {}).page || {}; };
    api.setCallPage = function (d) {
      var p = {}, errors = {};
      ["get", "todo", "email", "fb", "phones"].forEach(function (k) {
        var v = C.text.lines(d["page_" + k]);
        if (v.length > 1000) errors["page_" + k] = "Keep it under 1000 characters.";
        if (v && k === "email" && !C.text.isEmail(v)) errors.page_email = "Enter a valid email address.";
        if (v && k === "fb" && !(v = social(v, "facebook"))) errors.page_fb = "Paste the link to the Facebook page.";
        if (v) p[k] = v;
      });
      if (Object.keys(errors).length) return C.result.fields(errors);
      state.callPage = p;
      return done();
    };

    api.myCall = function (userId, now) {
      var a = people().find(function (x) { return x.userId === userId; });
      if (!a) return null;
      var code = api.ambassadorFor(userId);
      var result = api.callState(now) !== "done" ? null : a.choice === "yes" || (code && code.kind === "amb") ? "yes" : "no";
      return { year: a.year, why: a.why, answers: a.answers || {}, formUrl: result === "yes" ? api.formUrl("call") : "", result: result };
    };
    api.applyAmbassador = function (userId, d, now) {
      var s = api.callState(now), answers = C.callAnswers(d), errors = C.callProblems(d);
      if (s === null || s === "soon") return C.result.message("Applications have not opened yet.");
      if (s !== "open") return C.result.message("Applications are closed.");
      if (!api.myFile(userId, "call", "photo")) errors.photo = "Send your photo first.";
      if (Object.keys(errors).length) return C.result.fields(errors);
      var a = people().find(function (x) { return x.userId === userId; });
      if (!a) people().push(a = { userId: userId, choice: null, at: new Date().toISOString() });
      a.year = answers.year;
      a.why = answers.why;
      delete answers.year;
      delete answers.why;
      a.answers = Object.assign(answers, { facebook: social(answers.facebook, "facebook"), linkedin: social(answers.linkedin, "linkedin"),
        whatsapp: C.text.phone(answers.whatsapp) || "", photo: api.myFile(userId, "call", "photo").id });
      return done();
    };

    // Everything the organiser sees. null means the live database file has not been run.
    api.callAdmin = function () {
      var c = call();
      if (!c) return null;
      return { opens: c.opens, closes: c.closes, published: !!state.callPublished, formUrl: api.formUrl("call"),
        list: people().filter(function (a) { return api.user(a.userId); }).map(function (a) {
          var u = api.user(a.userId);
          return { id: u.id, name: u.name, university: u.university, phone: u.phone, email: u.email, year: a.year, why: a.why, answers: a.answers || {}, choice: a.choice, at: a.at };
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

    // Google Form links: "call" is the photo form for selected ambassadors, anything else is a contest.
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
