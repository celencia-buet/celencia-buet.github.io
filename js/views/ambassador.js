// The card for someone holding an ambassador or club code: the code, how often it was used, and a link to share.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // "05/50": pad the used count to the width of the limit, at least two digits.
  C.views.counter = function (used, limit) {
    var width = Math.max(2, String(limit).length);
    return String(used).padStart(width, "0") + "/" + String(limit).padStart(width, "0");
  };

  // The code from a shared link, unless it is the reader's own.
  C.views.savedCode = function (app) {
    var code = "";
    try { code = localStorage.getItem("celenica2-ref") || ""; } catch (e) { /* storage blocked */ }
    var mine = app.session.me && app.store.ambassadorFor(app.session.me);
    return mine && mine.code === code ? "" : code;
  };

  C.views.ambassadorCard = function (app) {
    var h = C.ui.h, a = app.store.ambassadorFor(app.session.me);
    if (!a) return null;
    var link = location.href.split(/[?#]/)[0] + "?ref=" + a.code;
    var box = h("input", { id: "share-link", readonly: true, value: link, onfocus: function () { box.select(); } });
    function copy() {
      var done = function () { C.ui.toast("Link copied"); };
      var byHand = function () { box.focus(); C.ui.toast("Press and hold the link to copy it"); };
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, byHand);
      else byHand();
    }
    var club = a.kind === "club", limited = a.limit !== null;
    return h("section", { class: "sheet ambassador" },
      h("h2", null, club ? "Club code" : "Campus ambassador"),
      club ? h("p", { class: "hint" }, a.club) : null,
      h("div", { class: "amb-code" }, a.code),
      limited ? [h("p", { class: "amb-count" }, h("b", null, C.views.counter(a.used, a.limit)), " places used"),
        h("meter", { min: 0, max: Math.max(a.limit, 1), value: Math.min(a.used, a.limit), "aria-label": "Places used" })]
        : h("p", { class: "amb-count" }, h("b", null, a.used), a.used === 1 ? " registration so far" : " registrations so far"),
      a.active ? null : h("p", { class: "error" }, "Your code is switched off. Contact the organisers."),
      h("p", { class: "hint" }, (a.discount && app.store.codeMode() === "now" ? "People who use it pay " + C.ui.money(a.discount) + " less, once each. " : "") + (app.store.codeMode() === "later" ? "People pay the full fee now, and their use of your code is saved. " : "") + (limited ? "Each person takes one place."
        : "Give this code to your club's members.")),
      h("label", { for: "share-link" }, "Link that fills in your code"),
      box,
      C.ui.button("Copy link", copy, "quiet small"));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
