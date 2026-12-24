// Small building blocks for screens. No rules or data here.
(function (C) {
  "use strict";
  C.ui = C.ui || {};

  // Builds elements without innerHTML, so typed text is never run as HTML.
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, "");
      else if (v !== false && v != null) el.setAttribute(k, v);
    });
    [].slice.call(arguments, 2).flat(Infinity).forEach(function (c) {
      if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    });
    return el;
  }
  C.ui.h = h;

  C.ui.button = function (label, onclick, cls) {
    return h("button", { type: "button", class: cls, onclick: onclick }, label);
  };

  // A contest card shaped like the pass: what is happening, and the team's number on a tear-off side (on top on a phone).
  // t: { cls, tone ("" navy, "loud" act now, "yes" done), label, title, text, stubLabel, code, linkText, onLink }
  C.ui.ticket = function (t) {
    return h("section", { class: ["ticket", t.tone, t.cls].filter(Boolean).join(" ") },
      h("div", { class: "main" },
        h("p", { class: "lab" }, t.label),
        h("div", { role: "status" }, h("h2", null, t.title), t.text ? h("p", null, t.text) : null),
        t.onLink ? h("button", { type: "button", class: "go", onclick: t.onLink }, t.linkText, h("span", { "aria-hidden": "true" }, " ›")) : null),
      h("div", { class: "side" }, h("p", { class: "lab" }, t.stubLabel), h("strong", null, t.code)));
  };

  // For actions that cannot be undone: the first press asks, the second does it.
  C.ui.confirmButton = function (label, onConfirm) {
    var armed = false;
    var button = C.ui.button(label, function () {
      if (armed) return onConfirm();
      armed = true;
      button.textContent = "Press again to " + label.toLowerCase();
    }, "quiet small danger");
    return button;
  };

  // The demo answers at once, the live site answers later with a Promise. This handles both.
  C.then = function (result, next) {
    return result && typeof result.then === "function" ? result.then(next) : next(result);
  };

  var STATUS_TEXT = { pending: "Payment being checked", verified: "Confirmed", rejected: "Payment rejected",
                      accepted: "Joined", invited: "Invited", declined: "Declined" };
  C.ui.badge = function (status) { return h("span", { class: "status " + status }, STATUS_TEXT[status]); };

  C.ui.table = function (head, rows, empty) {
    if (!rows.length) return h("p", { class: "hint" }, empty);
    return h("div", { class: "scroll" }, h("table", null,
      h("thead", null, h("tr", null, head.map(function (c) { return h("th", null, c); }))),
      h("tbody", null, rows.map(function (r) { return h("tr", null, r.map(function (c) { return h("td", null, c); })); }))));
  };

  // Long lists are shown a page at a time. `at` holds the page number as at.page, so it survives redraws.
  C.ui.PAGE = 20;
  C.ui.paged = function (items, at, redraw) {
    var pages = Math.max(1, Math.ceil(items.length / C.ui.PAGE));
    at.page = Math.min(Math.max(at.page || 0, 0), pages - 1);
    var go = function (n) { at.page = n; if (at.kept) at.kept = {}; redraw(); };
    var turn = function (label, n, off) {
      var b = C.ui.button(label, function () { go(n); }, "quiet small");
      b.disabled = off;
      return b;
    };
    return {
      items: items.slice(at.page * C.ui.PAGE, (at.page + 1) * C.ui.PAGE),
      nav: pages < 2 ? null : h("div", { class: "row pager" },
        turn("Previous", at.page - 1, at.page === 0),
        h("span", null, "Page " + (at.page + 1) + " of " + pages),
        turn("Next", at.page + 1, at.page === pages - 1))
    };
  };

  // A row of choices where one is picked. options: [[value, label]]
  C.ui.chips = function (options, picked, onPick) {
    return h("div", { class: "row chips" }, options.map(function (o) {
      var b = C.ui.button(o[1], function () { onPick(o[0]); }, "chip");
      b.setAttribute("aria-pressed", o[0] === picked ? "true" : "false");
      return b;
    }));
  };

  // The line shown before anyone gives their details. Opens in a new tab, so typed text is not lost.
  C.ui.privacyNote = function () {
    return h("p", { class: "hint" }, "Before you continue, read ",
      h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "how we use your details"), ".");
  };

  C.ui.money = function (n) { return "৳" + Number(n).toLocaleString("en-IN"); };

  C.ui.toast = function (msg) {
    var t = document.getElementById("toast");
    t.textContent = msg;
    t.className = "show";
    clearTimeout(C.ui.toast.timer);
    C.ui.toast.timer = setTimeout(function () { t.className = ""; }, 3500);
  };

  // Builds one part of a screen. If that part is broken, the rest of the page still works.
  C.ui.safe = function (name, build) {
    try { return build(); }
    catch (e) {
      console.error("Could not show: " + name, e);
      C.report("The " + name + " section did not show", "The " + name + " section could not be shown.", e);
      return h("section", { class: "sheet broken" },
        h("p", { class: "error" }, "The " + name + " section could not be shown. Please tell the organisers."));
    }
  };
})(globalThis.Celenica = globalThis.Celenica || {});
