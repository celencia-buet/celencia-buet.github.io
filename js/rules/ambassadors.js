// Ambassador codes and club codes. A code takes a fixed amount off the fee, once for each person.
// An ambassador code has a limited number of places.
// A club code belongs to the club's president and may have no limit (limit: null).
// The live site does all of this in the database (database/9-clubs.sql and 20-payments.sql); this is the demo's copy.
(function (C) {
  "use strict";
  C.rules.ambassadors = function (ctx) {
    var state = ctx.state, api = ctx.api, config = ctx.config;
    state.ambassadors = state.ambassadors || [];   // demo data saved before ambassadors existed

    function find(code) { return state.ambassadors.find(function (a) { return a.code === code; }); }
    function kind(a) { return a.kind || "amb"; }   // demo data saved before club codes existed
    function own(a) { return a.discount === undefined ? null : a.discount; }   // null: the usual discount
    function noLimit(a) { return a.limit === null; }
    function done(extra) { ctx.changed(); return C.result.ok(extra); }
    function whole(n, least) { return n >= least && n <= 100000 && Math.floor(n) === n; }

    // Places taken on a code, leaving out one registration if wanted.
    api.tokensUsed = function (code, skipId, only) {
      return state.regs.filter(function (r) { return r.refCode === code && r.hasToken && r.id !== skipId && (!only || only(r)); }).length;
    };
    // Places free on a code, without the ones held by others who are paying right now. null: no limit.
    api.placesLeft = function (code, me, now, skipId) {
      var a = find(code);
      return !a || noLimit(a) ? null : Math.max(0, a.limit - api.tokensUsed(code, skipId) -
        api.activeHolds(function (x) { return x.code === code && !x.later && x.userId !== me; }, now).length);
    };

    // Why this person cannot use this code, or null. One code for each person, in every contest together.
    api.codeProblem = function (code, me, skipId, segId, now) {
      var a = find(code);
      if (!a) return "This code does not exist. Check it, or clear the box.";
      if (!a.active) return "This code is switched off. Clear the box to register.";
      if (a.userId === me) return "You cannot use your own code.";
      var used = state.regs.find(function (r) { return r.leaderId === me && r.hasToken && r.id !== skipId; });
      if (used) return "You have already used a code for " + api.segment(used.segmentId).name + ". Each person can use one code. Clear the box to register.";
      if (api.codeMode() === "later" || api.activeHolds(function (x) { return x.later && x.userId === me && x.segId === segId && x.code === code; }, now).length)
        return null;   // told "money back later": nothing to run out, every use is written down
      var held = api.activeHolds(function (x) { return x.userId === me && x.code && !x.later && x.segId !== segId; }, now)[0];
      if (held) return "You are using a code for " + api.segment(held.segId).name + " right now. Each person gets one discount.";
      if (api.placesLeft(code, me, now, skipId) === 0) return "All places on this code are taken. Try another code, or clear the box to pay the full fee.";
      return null;
    };

    // A new registration takes its place on the code.
    api.holdToken = function (r) { r.hasToken = !!r.refCode; };
    // A rejected one that comes back takes its place again, or the discount is owed.
    api.reviveToken = function (r) {
      if (!r.refCode) return;
      r.hasToken = !api.codeProblem(r.refCode, r.leaderId, r.id, r.segmentId);
      if (r.hasToken) return;
      r.payment.owed = (r.payment.owed || 0) + (r.payment.discount || 0);
      r.payment.discount = 0;
      r.refCode = "";
    };

    api.ambassadorFor = function (userId) {
      var a = state.ambassadors.find(function (x) { return x.userId === userId; });
      return a ? { code: a.code, kind: kind(a), club: a.club || "", limit: a.limit, active: a.active,
                   used: api.tokensUsed(a.code), discount: own(a) === null ? api.usualDiscount() : own(a) } : null;
    };

    // Every code with its holder. null means the live database has no code tables yet.
    api.ambassadorList = function () {
      return state.ambassadors.map(function (a) {
        var u = api.user(a.userId);
        return { code: a.code, kind: kind(a), club: a.club || "", id: u.id, name: u.name, university: u.university,
                 phone: u.phone, discount: own(a), limit: a.limit, active: a.active, used: api.tokensUsed(a.code),
                 confirmed: api.tokensUsed(a.code, null, function (r) { return r.payment.status === "verified"; }) };
      });
    };

    // holderKind "amb" or "club". A club needs its name and may leave the places empty.
    api.addAmbassador = function (rawId, uses, custom, holderKind, clubName) {
      var id = api.normId(rawId), code = C.text.refCode(custom), errors = {};
      var club = holderKind === "club", name = C.text.collapse(clubName || "");
      var limit = club && String(uses).trim() === "" ? null : Number(uses);
      if (!api.user(id)) errors.memberId = id + " does not exist.";
      else if (state.ambassadors.some(function (a) { return a.userId === id; })) errors.memberId = "This person already has a code.";
      if (limit !== null && !whole(limit, 1)) errors.uses = "Enter how many places the code gets.";
      if (club && (name.length < 2 || name.length > 80)) errors.club = "Enter the club and university.";
      if (code && !/^[A-Z0-9_-]{3,20}$/.test(code)) errors.code = "Use 3 to 20 letters and digits.";
      else if (code && find(code)) errors.code = "That code is already in use.";
      if (Object.keys(errors).length) return C.result.fields(errors);
      var letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // no look-alikes
      while (!code || find(code)) {
        code = "";
        for (var i = 0; i < 5; i++) code += letters[Math.floor(Math.random() * letters.length)];
      }
      state.ambassadors.push({ code: code, userId: id, limit: limit, active: true,
                               kind: club ? "club" : "amb", club: club ? name : "" });
      return done({ code: code });
    };

    // amount: the code's own discount, or empty for the usual one.
    api.updateAmbassador = function (code, uses, active, amount) {
      var a = find(code);
      if (!a) return C.result.message("Unknown code.");
      var limit = uses === null || String(uses).trim() === "" ? null : Number(uses);
      if (limit === null ? kind(a) !== "club" : !whole(limit, 0)) return C.result.message("Enter a number of places.");
      var off = amount === null || amount === undefined || String(amount).trim() === "" ? null : Number(amount);
      if (off !== null && !whole(off, 0)) return C.result.message("Enter an amount in taka, or leave it empty for the usual one.");
      a.limit = limit;
      a.active = !!active;
      a.discount = off;
      return done();
    };

    api.removeAmbassador = function (code) {
      if (state.regs.some(function (r) { return r.refCode === code; }))
        return C.result.message("People have used this code. Switch it off instead.");
      state.ambassadors = state.ambassadors.filter(function (a) { return a.code !== code; });
      return done();
    };

    api.holdsCode = function (userId) {
      return state.ambassadors.some(function (a) { return a.userId === userId; });
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
