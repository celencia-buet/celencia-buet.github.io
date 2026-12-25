// Where to send the money, and what the person tells about it. Shared by registering, paying the rest and sending rejected details again.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function copyButton(n) {
    var text = C.text.localPhone(n.number).replace("-", "");
    var b = C.ui.button("Copy", function () {
      var done = function (label) {
        b.textContent = label;
        setTimeout(function () { b.textContent = "Copy"; }, 2500);
      };
      // Not every browser allows the first way (or asks first), so the old way is tried too.
      var old = function () {
        var box = C.ui.h("textarea", { readonly: true, style: "position:fixed;opacity:0" });
        box.value = text;
        document.body.append(box);
        box.select();
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e) { /* not allowed either */ }
        box.remove();
        done(ok ? "Copied" : "Type it");
      };
      try { navigator.clipboard.writeText(text).then(function () { done("Copied"); }, old); } catch (e) { old(); }
    }, "quiet");
    b.setAttribute("aria-label", "Copy " + n.method + " " + text);
    return b;
  }

  // "bKash 01712-345678". Empty when the number is not known.
  C.views.sentTo = function (p) { return p.to ? p.method + " " + C.text.localPhone(p.to) : ""; };

  // o: amount to send, numbers [{ method, number }], rows above the amount [[label, amount, class]],
  // kept: what is typed here is saved on the device, late: the money has already been sent.
  C.views.paymentFields = function (app, o) {
    var h = C.ui.h, field = C.ui.field, fake = o.numbers.some(function (n) { return /X/.test(n.number); });
    return h("div", { class: "paybox" },
      h("div", { class: "payto" },
        (o.rows || []).map(function (x) { return h("div", { class: "payline" }, h("span", null, x[0]), h("span", { class: x[2] }, x[1])); }),
        h("div", { class: "payline" }, h("span", null, o.late ? "You sent" : "Send now"), h("strong", { class: "fee" }, C.ui.money(o.amount)))),
      h("fieldset", { class: "choice numbers" },
        h("legend", null, o.late ? "Tap the number you sent it to." : [h("b", null, "1. "), o.numbers.length > 1 ? "Send Money to one of these numbers." : "Send Money to this number.", h("br"),
          h("b", null, "2. "), o.numbers.length > 1 ? "Then tap the one you used." : "Then tap it, to say you used it."]),
        o.numbers.map(function (n) {
          return h("div", { class: "numrow" },
            h("label", null, h("input", { type: "radio", name: "paidTo", value: n.method + "|" + n.number }),
              h("span", null, h("small", null, n.method), h("strong", { class: "number" }, C.text.localPhone(n.number))), h("em", { class: "used" }, "I used this one")),
            o.late ? null : copyButton(n));
        }),
        h("p", { class: "error", "data-for": "paidTo" }), h("p", { class: "error", "data-for": "method" })),
      fake ? h("p", { class: "hint" }, "Placeholder numbers, do not send money.") : null,
      o.kept ? h("p", { class: "hint" }, "What you typed is kept on this device.") : null,
      field("sender", "Number you paid from", { type: "tel", placeholder: "01712345678" }),
      field("trxId", "Transaction ID", { placeholder: "From the confirmation SMS", autocomplete: "off" }));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
