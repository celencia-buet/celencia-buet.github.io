// Changing a contest from the admin page, and what an ambassador or club code does. The live site saves in the database (database/22-contest-editor.sql).
(function (C) {
  "use strict";
  C.LATER_TEXT = "Pay the full fee now. People who used a code get part of it back after the event.";

  C.rules.contestEdit = function (ctx) {
    var state = ctx.state, api = ctx.api;
    function done(extra) { ctx.changed(); return C.result.ok(extra); }

    // "now": the code takes money off at once. "later": the full fee is paid, the code is only written down.
    api.codeMode = function () { return state.codeMode || ctx.config.codeMode || "now"; };
    api.laterText = function () { return state.laterText || ctx.config.laterText || C.LATER_TEXT; };
    api.setCodeMode = function (mode, amount, text) {
      if (mode === "later") {
        text = C.text.collapse(text || "");
        if (text.length < 10 || text.length > 200) return C.result.fields({ text: "Write 10 to 200 characters." });
        state.laterText = text;
      } else {
        if (!(Number(amount) > 0)) return C.result.fields({ amount: "Enter how much comes off. If you have not decided, choose Money back later." });
        var res = api.setDiscount(amount);
        if (!res.ok) return res;
      }
      state.codeMode = mode;
      return done();
    };

    // What already depends on this contest.
    api.contestUse = function (segId) {
      var regs = state.regs.filter(function (r) { return r.segmentId === segId; }), answers = {};
      regs.forEach(function (r) { Object.keys(r.info || {}).forEach(function (k) { if (r.info[k]) answers[k] = (answers[k] || 0) + 1; }); });
      return { entries: regs.length, answers: answers,
        taken: regs.filter(function (r) { return r.payment.status !== "rejected"; }).length,
        biggest: regs.reduce(function (n, r) { return Math.max(n, r.members.filter(function (m) { return m.status !== "declined"; }).length); }, 1) };
    };

    function number(v) { v = String(v == null ? "" : v).trim(); return v === "" ? null : Number(v); }
    function whole(n, least, most) { return n !== null && Math.floor(n) === n && n >= least && n <= most; }

    // d: the typed form. ready: also take off TBA. Answers with the details in the shape the database takes.
    api.checkContest = function (segId, d, ready) {
      var seg = api.segment(segId), use = api.contestUse(segId), e = {}, name = C.text.collapse(d.name), rules = lines(d.rules);
      var fee = number(d.fee), seats = number(d.seats), most = d.type === "team" ? number(d.maxMembers) : 1, live = ready || !seg.tba;
      if (name.length < 2 || name.length > 80) e.name = "Enter the contest's name.";
      else if (ctx.config.segments.some(function (x) { return x.id !== segId && x.name.toLowerCase() === name.toLowerCase(); })) e.name = "Another contest has this name.";
      if (rules.length > 30 || rules.some(function (r) { return r.length > 300; })) e.rules = "Use at most 30 rules, each under 300 characters.";
      if ((fee !== null || live) && !whole(fee, 10, 100000)) e.fee = "Enter the fee in taka, 10 or more.";
      var day = api.deadlineProblem(d.closes, live);
      if (day) e.closes = day;
      if (use.entries && d.type !== seg.type) e.type = "People have registered, so solo or team cannot change.";
      if (d.type === "team") {
        if (!whole(most, 2, 20)) e.maxMembers = "Enter 2 to 20 people.";
        else if (most < use.biggest) e.maxMembers = "A team already has " + use.biggest + " people. Use " + use.biggest + " or more.";
      }
      if (seats !== null && !whole(seats, 1, 100000)) e.seats = "Enter a number, or leave it empty for no limit.";
      else if (seats !== null && seats < use.taken) e.seats = use.taken + " are already taken. Use " + use.taken + " or more.";
      d.fields.forEach(function (f, i) {
        var n = f.list ? options(f).length : 2;
        var was = (seg.fields || []).find(function (x) { return x.id === f.id; });
        if (was && use.answers[f.id] && !!was.file !== !!f.file) e["q" + i] = "People have answered this, so it cannot change between a file and words. Stop asking it and add a new question.";
        else if (!f.label.trim()) e["q" + i] = "Write the question, or remove it.";
        else if (n < 2 || n > 40) e["q" + i] = "Give 2 to 40 choices, one on each line.";
      });
      if (Object.keys(e).length) return C.result.fields(e);
      return C.result.ok({ details: { name: name, date: d.date.trim(), venue: d.venue.trim(), about: d.about.trim(), rules: rules,
        type: d.type, max_members: most, fee: fee, seats: seats, closes: d.closes || null, fields: d.fields.map(function (f) {
          var x = { id: f.id, label: C.text.collapse(f.label), required: !!f.required };
          if (f.list) x.options = options(f);
          if (f.file) x.file = true;
          if (f.off) x.off = true;
          if (f.placeholder) x.placeholder = f.placeholder;
          return x;
        }) } });
    };
    api.saveContest = function (segId, d, ready) {
      var res = api.checkContest(segId, d, ready), seg = api.segment(segId), x = res.details;
      if (!res.ok) return res;
      if (ready && seg.tba) { state.closed = state.closed || {}; state.closed[segId] = true; }   // opening is its own step
      Object.assign(seg, { name: x.name, date: x.date, venue: x.venue, about: x.about, rules: x.rules, type: x.type, maxMembers: x.max_members,
        fee: x.fee || 0, seats: x.seats, closes: x.closes, fields: x.fields, tba: !ready && !!seg.tba });
      state.contestEdits = state.contestEdits || {};
      state.contestEdits[segId] = Object.assign({}, seg);
      return done();
    };
    // Demo: contests come from config.js, so what was changed here is put back after a reload.
    Object.keys(state.contestEdits || {}).forEach(function (id) {
      var seg = ctx.config.segments.find(function (x) { return x.id === id; });
      if (seg) Object.assign(seg, state.contestEdits[id]);
    });
    function lines(t) { return String(t).split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }
    function options(f) { return lines(f.options).map(C.text.collapse).filter(function (x, i, all) { return all.indexOf(x) === i; }); }
  };
})(globalThis.Celenica = globalThis.Celenica || {});
