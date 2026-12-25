// Organiser, "Payments": one kind at a time, oldest first, a page at a time.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // "From 01812-345678 to bKash 01712-345678". Used by payment checkers too.
  C.views.payPath = function (p) {
    return C.ui.h("div", { class: "hint" }, "From " + C.text.localPhone(p.sender) + " to " + (C.views.sentTo(p) || p.method));
  };

  // One payment with its buttons. Search results use it too.
  C.views.paymentRow = function (app, r) {
    var h = C.ui.h, store = app.store, p = r.payment, org = C.views.organiserState(app);
    var u = store.user(r.leaderId);
    var row;
    var set = function (status, label, message, cls) {
      return C.ui.button(label, function () {
        org.pay.kept[r.id] = true;   // stays where it is, so the next press cannot land on another payment
        row.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
        app.run(store.setPaymentStatus(r.id, status), message);
      }, cls);
    };
    var about = [store.segment(r.segmentId).name, r.teamName,
      r.refCode ? "code " + r.refCode + (p.discount ? ", " + C.ui.money(p.discount) + " off" : "") : null]
      .filter(Boolean).join(", ");
    row = h("div", { class: "pay-row", "data-trx": p.trxId },
      h("div", { class: "pay-trx" }, h("strong", null, p.trxId),
        C.views.payPath(p),
        p.second ? h("div", { class: "pay-second" }, h("b", null, "And " + C.ui.money(p.second.amount) + ", " + p.second.trxId), C.views.payPath(p.second)) : null,
        p.owed ? h("div", { class: "pay-second" }, h("b", null, C.ui.money(p.owed) + " still to come")) : null),
      h("div", { class: "pay-amount" }, C.ui.money(p.amount)),
      h("div", { class: "pay-who" }, h("b", null, u.name), " " + u.id, h("div", { class: "hint" }, about)),
      h("div", { class: "row" },
        p.status === "pending"
          ? [p.owed ? null : set("verified", "Confirm", "Payment confirmed", "small ok"), set("rejected", "Reject", "Payment rejected", "quiet small danger")]
          : [C.ui.badge(p.status), set("pending", "Undo", "Moved back to checking", "quiet small")],
        C.ui.button("Manage", function () { app.go("#/manage/entry/" + r.id); }, "quiet small")));
    return row;
  };

  C.views.organiserPayments = function (app) {
    var h = C.ui.h, store = app.store, org = C.views.organiserState(app), at = org.pay;
    var waiting = store.state.regs.filter(function (r) { return r.payment.status === "pending"; }).length;
    var list = store.state.regs.filter(function (r) {
      return (r.payment.status === at.filter || at.kept[r.id]) && (!at.contest || r.segmentId === at.contest);
    }).sort(function (a, b) { return a.id - b.id; });
    var shown = C.ui.paged(list, at, app.render);
    var choose = function (key, value) { at[key] = value; at.page = 0; at.kept = {}; app.render(); };

    var contest = h("select", { "aria-label": "Contest", id: "pay-contest",
      onchange: function (e) { choose("contest", e.target.value); } },
      h("option", { value: "" }, "All contests"),
      app.config.segments.map(function (s) { return h("option", { value: s.id }, s.name); }));
    contest.value = at.contest;

    return h("div", { class: "stack" },
      h("div", { class: "row filters" },
        C.ui.chips([["pending", "To check (" + waiting + ")"], ["verified", "Confirmed"], ["rejected", "Rejected"]],
          at.filter, function (v) { choose("filter", v); }),
        contest),
      h("section", { class: "sheet" },
        h("p", { class: "hint" }, "Match each transaction ID and amount with the bKash or Nagad statement before confirming. The amount already has any discount taken off. Oldest first."),
        shown.items.length ? shown.items.map(function (r) { return C.views.paymentRow(app, r); })
          : h("p", null, "Nothing here."),
        shown.nav));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
