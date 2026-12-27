// Solo registration, plus cancelling a rejected registration (solo or team).
(function (C) {
  "use strict";
  C.rules.solo = function (ctx) {
    var state = ctx.state, api = ctx.api;

    // Everything about a solo registration except the payment.
    api.checkSolo = function (userId, segId, info, now) {
      var seg = api.segment(segId);
      if (!api.user(userId) || seg.type !== "solo") return C.result.message("Unknown participant or segment.");
      if (!api.takes(userId, segId, now)) return C.result.message("This contest is not open for registration.");
      if (api.joined(userId, segId)) return C.result.message("You are already registered for " + seg.name + ".");
      var details = api.checkInfo(seg, api.withFiles(userId, seg, info));
      return { ok: !Object.keys(details.errors).length, errors: details.errors, info: details.value };
    };

    // Used by registerHeld (checkout.js), which sets what was paid.
    api.registerSolo = function (userId, segId, payment, info, now) {
      var seg = api.segment(segId), checked = api.checkSolo(userId, segId, info, now);
      if (checked.errors && checked.errors.form) return checked;
      var pay = api.checkPayment(payment), code = api.checkRefCode(payment && payment.refCode, userId, segId, now);
      var errors = Object.assign({}, checked.errors, pay.errors, code.error ? { refCode: code.error } : null);
      if (Object.keys(errors).length) return C.result.fields(errors);
      pay.value.discount = api.discountFor(code.refCode, seg.fee);
      pay.value.amount = seg.fee - pay.value.discount;
      var r = { id: state.nextReg++, segmentId: segId, leaderId: userId, teamName: null,
                members: [{ userId: userId, status: "accepted" }], payment: pay.value, info: checked.info, refCode: code.refCode };
      api.holdToken(r);
      state.regs.push(r);
      ctx.changed();
      return C.result.ok({ reg: r });
    };

    api.cancelRejected = function (leaderId, regId) {
      var r = api.reg(regId);
      if (!r || r.leaderId !== leaderId || r.payment.status !== "rejected")
        return C.result.message("Only the leader can cancel, and only after a rejected payment.");
      state.regs.splice(state.regs.indexOf(r), 1);
      ctx.changed();
      return C.result.ok();
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
