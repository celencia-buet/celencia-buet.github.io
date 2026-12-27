// Registering in two steps: the details are checked and a seat and a place on the code are held for 10 minutes, then the
// person pays. Also the payment numbers of each contest, the discount, and paying late or the rest.
// The live site does all of this in the database (database/20-payments.sql to 22-contest-editor.sql); this is the demo's copy.
// C.readPayment, C.HOLD_MINUTES are used by both.
(function (C) {
  "use strict";
  C.HOLD_MINUTES = 10;

  // The form's one choice "bKash|+8801..." as a method and the number the money went to.
  C.readPayment = function (d) {
    var to = String((d && d.paidTo) || "").split("|");
    return { method: to[1] ? to[0] : (d && d.method) || "", to: to[1] || "", sender: (d && d.sender) || "", trxId: (d && d.trxId) || "" };
  };

  C.rules.checkout = function (ctx) {
    var state = ctx.state, api = ctx.api, config = ctx.config;
    state.holds = state.holds || [];
    function done(extra) { ctx.changed(); return C.result.ok(extra); }
    function time(now) { return (now || new Date()).getTime(); }

    // Every number of a contest: [{ method, number, shown }].
    api.numbers = function (segId) {
      return (state.numbers || {})[segId] || (config.payNumbers || []).map(function (n) { return { method: n[0], number: n[1], shown: true }; });
    };
    api.shownNumbers = function (segId) { return api.numbers(segId).filter(function (n) { return n.shown; }); };
    api.setNumber = function (segId, method, typed, shown) {
      var number = /X/.test(typed) ? typed : C.text.phone(typed), errors = {};   // X: the demo's placeholders
      if (method !== "bKash" && method !== "Nagad") errors.method = "Choose bKash or Nagad.";
      if (!number) errors.number = "Enter an 11 digit Bangladeshi mobile number.";
      if (Object.keys(errors).length) return C.result.fields(errors);
      var list = api.numbers(segId).filter(function (n) { return n.method !== method || n.number !== number; }), old = api.numbers(segId);
      var at = old.findIndex(function (n) { return n.method === method && n.number === number; });
      list.splice(at < 0 ? list.length : at, 0, { method: method, number: number, shown: shown !== false });
      return saveNumbers(segId, list);
    };
    api.removeNumber = function (segId, method, number) {
      if (state.regs.some(function (r) { return r.segmentId === segId && [r.payment, r.payment.second || {}].some(function (p) { return p.method === method && p.to === number; }); }))
        return C.result.message("Someone has already sent money to this number. Hide it instead.");
      return saveNumbers(segId, api.numbers(segId).filter(function (n) { return n.method !== method || n.number !== number; }));
    };
    function saveNumbers(segId, list) {
      if (api.isOpen(segId) && !list.some(function (n) { return n.shown; }))
        return C.result.message("An open contest needs at least one number. Close the contest first, or add another number.");
      state.numbers = Object.assign({}, state.numbers);
      state.numbers[segId] = list;
      return done();
    }

    // The usual amount off, for every code that has none of its own.
    api.usualDiscount = function () { return state.discount === undefined ? config.discount || 0 : state.discount; };
    api.setDiscount = function (amount) {
      var n = Number(amount);
      if (String(amount).trim() === "" || !(n >= 0 && n <= 100000 && Math.floor(n) === n)) return C.result.fields({ amount: "Enter an amount in taka, or 0 for none." });
      state.discount = n;
      return done();
    };
    // At least 10 taka is always left to pay, because every registration needs a transaction ID.
    api.discountFor = function (code, fee) {
      var a = state.ambassadors.find(function (x) { return x.code === code; });
      if (!a || api.codeMode() === "later") return 0;
      return Math.max(0, Math.min(a.discount === null || a.discount === undefined ? api.usualDiscount() : a.discount, fee - 10));
    };

    // Holds of other people that still count now.
    api.activeHolds = function (test, now) { return state.holds.filter(function (x) { return x.until > time(now) && test(x); }); };

    api.checkCode = function (me, segId, typed, now) {
      var v = C.text.refCode(typed), fee = api.segment(segId).fee;
      if (!v) return C.result.fields({ refCode: "Type a code first." });
      var problem = api.codeProblem(v, me, null, segId, now);
      // Someone in the middle of paying keeps what they were told, even if the admin has changed the codes since.
      var mine = api.activeHolds(function (x) { return x.userId === me && x.segId === segId && x.code === v; }, now)[0];
      if (!problem && mine) return C.result.ok({ fee: mine.fee, discount: mine.discount, left: null, later: mine.later ? api.laterText() : "" });
      return problem ? C.result.fields({ refCode: problem }) : C.result.ok({ fee: fee, discount: api.discountFor(v, fee), left: api.codeMode() === "later" ? null : api.placesLeft(v, me, now), later: api.codeMode() === "later" ? api.laterText() : "" });
    };

    // Step 1. Coming back with the same code keeps the time that is left.
    api.holdRegistration = function (me, segId, entry, now) {
      var checked = api.checkRegistration(me, segId, entry, now);
      if (!checked.ok) return checked;
      var seg = api.segment(segId), code = C.text.refCode(entry.refCode), numbers = api.shownNumbers(segId);
      if (!numbers.length) return C.result.message("Payment for this contest is not ready yet. Please try again later.");
      var later = api.codeMode() === "later", free = later && !seg.seats;   // free: nothing can run out, so no timer
      var x = state.holds.find(function (y) { return y.userId === me && y.segId === segId; });
      if (!x || x.code !== code || x.until <= time(now)) {
        state.holds = state.holds.filter(function (y) { return y !== x; });
        x = { userId: me, segId: segId, code: code, fee: seg.fee, discount: api.discountFor(code, seg.fee), until: time(now) + (free ? 1440 : C.HOLD_MINUTES) * 60000, free: free, later: later };
        state.holds.push(x);
      }
      return done({ hold: { until: x.until, fee: x.fee, discount: x.discount, code: x.code, numbers: numbers, free: x.free, later: x.code && x.later ? api.laterText() : "" } });
    };

    api.cancelHold = function (me, segId) {
      state.holds = state.holds.filter(function (y) { return y.userId !== me || y.segId !== segId; });
      return done();
    };

    // Step 2, in time or late. owed: what is still to be sent, because the last place was gone.
    api.registerHeld = function (me, segId, entry, payment, now) {
      var x = state.holds.find(function (y) { return y.userId === me && y.segId === segId; });
      if (!x) return C.result.message("Go back to the details and press Continue to payment again.");
      var pay = C.readPayment(payment), to = checkTo(segId, pay);
      if (to) return C.result.fields(Object.assign({}, api.checkPayment(pay).errors, to));
      var lost = !!x.code && x.until <= time(now) && !!api.codeProblem(x.code, me, null, segId, now);
      pay.refCode = lost ? "" : x.code;
      var team = api.segment(segId).type === "team";
      var res = team ? api.registerTeam(me, segId, { teamName: entry.teamName, memberIds: entry.memberIds, info: entry.info, payment: pay }, now)
        : api.registerSolo(me, segId, pay, entry.info, now);
      if (!res.ok) return res;
      Object.assign(res.reg.payment, { later: !!(x.later && x.code), amount: x.fee - x.discount, discount: lost ? 0 : x.discount, owed: lost ? x.discount : 0 });
      state.holds = state.holds.filter(function (y) { return y !== x; });
      return done({ reg: res.reg, owed: res.reg.payment.owed });
    };
    function checkTo(segId, pay) {
      return api.numbers(segId).some(function (n) { return n.method === pay.method && n.number === pay.to; }) ? null : { paidTo: "Choose the number you sent the money to." };
    }
    api.checkPaidTo = checkTo;

    // The second payment, for what is still owed.
    api.payRest = function (me, regId, d) {
      var r = api.reg(regId), p = r && r.payment, pay = C.readPayment(d);
      if (!r || r.leaderId !== me || !p.owed || p.status !== "pending") return C.result.message("Nothing is left to pay for this registration.");
      if (api.finalOver()) return C.result.message(api.lockedMessage(r.segmentId));
      var errors = Object.assign({}, api.checkPayment(pay).errors, checkTo(r.segmentId, pay));
      if (Object.keys(errors).length) return C.result.fields(errors);
      p.second = { method: pay.method, sender: C.text.phone(pay.sender), trxId: C.text.trxId(pay.trxId), to: pay.to, amount: p.owed };
      p.owed = 0;
      return done();
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
