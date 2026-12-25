// Screen for a payment checker: payment details only, confirm or reject.
(function (C) {
  "use strict";
  C.views = C.views || {};

  C.views.checker = function (app) {
    var h = C.ui.h, store = app.store;
    var at = app.session.checker || (app.session.checker = { q: "", page: 0, seen: null, order: [] });
    // Order once each time the queue is loaded, waiting ones first, so a checked payment stays where it is.
    if (at.seen !== store.queue) {
      at.seen = store.queue;
      at.order = store.queue.slice().sort(function (a, b) { return (a.status !== "pending") - (b.status !== "pending"); });
    }
    var contests = store.queue.map(function (p) { return p.contest; }).filter(function (c, i, all) { return all.indexOf(c) === i; });
    var waiting = store.queue.filter(function (p) { return p.status === "pending"; }).length;

    function item(p) {
      var li;
      var set = function (status, label, msg, cls) {
        return C.ui.button(label, function () {
          li.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
          app.run(store.setPaymentStatus(p.entry, status), msg);
        }, cls);
      };
      // A list, not a table: checkers often use a phone, and the buttons must be in view.
      li = h("li", { class: "payment" },
        h("div", null,
          h("strong", null, p.trx_id),
          h("div", null, h("b", null, "Expect " + C.ui.money(p.amount))),
          C.views.payPath(p),
          p.second ? h("div", { class: "pay-second" }, h("b", null, "And " + C.ui.money(p.second.amount) + ", " + p.second.trx), C.views.payPath(p.second)) : null,
          p.owed ? h("div", { class: "pay-second" }, h("b", null, C.ui.money(p.owed) + " still to come")) : null,
          h("div", { class: "hint" }, p.contest + (p.discount ? ", " + C.ui.money(p.discount) + " off with a code" : ""))),
        p.status === "pending" ? h("div", { class: "row" },
          p.owed ? null : set("verified", "Confirm", "Payment confirmed", "small ok"), set("rejected", "Reject", "Payment rejected", "quiet small danger"))
          : C.ui.badge(p.status));
      return li;
    }

    var list = h("div");
    // Typing redraws only the list, so the typing cursor stays in the box.
    function show() {
      var q = at.q.replace(/[\s\-]/g, "").toUpperCase();
      var found = at.order.filter(function (p) {
        return !q || (p.trx_id + " " + (p.second ? p.second.trx + " " : "") + C.text.localPhone(p.sender).replace("-", "")).indexOf(q) >= 0;
      });
      var shown = C.ui.paged(found, at, show);
      list.replaceChildren(shown.items.length ? h("ul", { class: "plain" }, shown.items.map(item))
        : h("p", { class: "hint" }, q ? "No payment matches." : "No payments yet."), shown.nav || "");
    }
    var box = h("input", { type: "search", name: "find", value: at.q, autocomplete: "off", "aria-label": "Find a payment",
      placeholder: "Find by TrxID or number", oninput: function () { at.q = box.value; at.page = 0; show(); } });
    show();
    return h("section", { class: "sheet narrow" },
      h("h2", null, "Payments to check"),
      h("p", null, waiting + " waiting."),
      contests.length ? h("p", { class: "hint" }, "Showing " + contests.join(", ") + ".") : null,
      h("p", { class: "hint" }, "Confirm only when the transaction ID and amount match the bKash or Nagad statement. " +
        "You cannot undo, so ask the admin if you make a mistake."),
      box, list,
      h("div", { class: "row" }, C.ui.button("Refresh", app.refresh, "quiet small")));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
