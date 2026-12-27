// Manual bKash/Nagad payments: submit, check, resubmit.
(function (C) {
  "use strict";
  C.rules.payments = function (ctx) {
    var state = ctx.state, api = ctx.api;

    // The optional ambassador or club code. codeFor: who is typing it.
    api.checkRefCode = function (typed, codeFor, segId, now) {
      var refCode = C.text.refCode(typed), error = null;
      if (!/^[A-Z0-9_-]{0,20}$/.test(refCode)) error = "Use up to 20 letters and digits.";
      else if (refCode && codeFor) error = api.codeProblem(refCode, codeFor, null, segId, now);
      return { refCode: refCode, error: error };
    };

    // ownRegId: a registration may reuse its own transaction ID when resubmitting.
    api.checkPayment = function (input, ownRegId) {
      var errors = {};
      var method = input && input.method;
      var sender = C.text.phone(input && input.sender);
      var trxId = C.text.trxId(input && input.trxId);
      if (method !== "bKash" && method !== "Nagad") errors.method = "Choose bKash or Nagad.";
      if (!sender) errors.sender = "Enter the 11 digit number you paid from.";
      if (!/^[A-Z0-9]{8,12}$/.test(trxId)) errors.trxId = "Transaction ID is 8 to 12 letters and digits.";
      else if (state.regs.some(function (r) { return r.id !== ownRegId && (r.payment.trxId === trxId || (r.payment.second || {}).trxId === trxId); }))
        errors.trxId = "This transaction ID has already been submitted.";
      return { errors: errors, value: { method: method, sender: sender, trxId: trxId, to: (input && input.to) || "", status: "pending" } };
    };

    // A rejected entry with two payments starts with the first one again, and then asks for the rest.
    api.resubmitPayment = function (userId, regId, input) {
      var r = api.reg(regId);
      if (!r || r.leaderId !== userId || r.payment.status !== "rejected")
        return C.result.message("This payment cannot be changed.");
      if (api.finalOver()) return C.result.message(api.lockedMessage(r.segmentId));
      var typed = C.readPayment(input), pay = api.checkPayment(typed, r.id), old = r.payment;
      var errors = Object.assign({}, pay.errors, typed.to ? api.checkPaidTo(r.segmentId, typed) : { paidTo: "Choose the number you sent the money to." });
      if (Object.keys(errors).length) return C.result.fields(errors);
      r.payment = Object.assign(pay.value, { amount: old.amount, discount: old.discount || 0, owed: (old.owed || 0) + (old.second ? old.second.amount : 0) });
      api.reviveToken(r);
      ctx.changed();
      return C.result.ok();
    };

    // Organiser action.
    api.setPaymentStatus = function (regId, status) {
      var r = api.reg(regId);
      if (!r || ["pending", "verified", "rejected"].indexOf(status) < 0) return C.result.message("Unknown payment.");
      if (status === "verified" && r.payment.status === "rejected") return C.result.message("Undo the rejection first.");
      if (status === "verified" && r.payment.owed) return C.result.message("৳" + r.payment.owed + " is still to come for this registration, so it cannot be confirmed yet.");
      var revived = r.payment.status === "rejected" && status !== "rejected";
      r.payment.status = status;
      if (status === "rejected") r.hasToken = false;
      else if (revived) api.reviveToken(r);
      ctx.changed();
      return C.result.ok();
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
