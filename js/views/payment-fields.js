// Where to send the money, and the bKash/Nagad inputs. Shared by registering and by sending rejected details again.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function copyButton(text) {
    var b = C.ui.button("Copy number", function () {
      var done = function (label) {
        b.textContent = label;
        setTimeout(function () { b.textContent = "Copy number"; }, 2500);
      };
      // Not every browser allows copying (or asks first), so the number stays selectable too.
      try { navigator.clipboard.writeText(text).then(function () { done("Copied"); }, function () { done("Copy it by hand"); }); }
      catch (e) { done("Copy it by hand"); }
    }, "quiet");
    return b;
  }

  // kept: what is typed here is saved on the device, so say so.
  C.views.paymentFields = function (app, fee, kept) {
    var h = C.ui.h, field = C.ui.field, to = app.config.payTo, placeholder = /X/.test(to);
    return h("div", { class: "paybox" },
      h("div", { class: "payto" },
        h("div", { class: "payline" }, h("span", null, "Registration fee"), h("strong", { class: "fee" }, C.ui.money(fee))),
        h("div", { class: "payline" }, h("strong", { class: "number" }, to), copyButton(to)),
        h("p", { class: "hint" }, placeholder ? "Placeholder number, do not send money." : "Please use Send Money from bKash or Nagad to this number.")),
      kept ? h("p", { class: "hint" }, "You can leave to open the bKash app. What you typed is kept on this device.") : null,
      C.ui.choice("method", "Paid with", ["bKash", "Nagad"]),
      field("sender", "Number you paid from", { type: "tel", placeholder: "01712345678" }),
      field("trxId", "Transaction ID", { placeholder: "From the confirmation SMS", autocomplete: "off" }));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
