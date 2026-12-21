// The organiser page: one search box and a row of sections. Each section is its own organiser-*.js file.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // What the organiser is looking at. Kept while moving around, so "back" returns to the same place.
  C.views.organiserState = function (app) {
    return app.session.org || (app.session.org = {
      q: "",
      pay: { filter: "pending", contest: "", page: 0, kept: {} },
      people: { uni: "", page: 0 },
      codes: { kind: "all", open: null, editing: null, adding: false, newKind: "amb" }
    });
  };

  // Search: payments (TrxID, phone, name, ID, team, code) and people (name, ID, phone, email, student ID).
  function results(app, q) {
    var h = C.ui.h, store = app.store;
    var text = q.toLowerCase();
    var digits = /^\+?[\d\s\-]+$/.test(q) ? q.replace(/[\s\-]/g, "").replace(/^\+?880/, "0") : "";
    var flat = function (phone) { return C.text.localPhone(phone).replace("-", ""); };
    var has = function (parts, phones) {
      return parts.join("\n").toLowerCase().indexOf(text) >= 0 ||
        !!digits && phones.some(function (p) { return flat(p).indexOf(digits) >= 0; });
    };
    var byId = {};
    store.state.users.forEach(function (u) { byId[u.id] = u; });
    var payments = store.state.regs.filter(function (r) {
      var u = byId[r.leaderId], p = r.payment;
      return has([p.trxId, r.teamName || "", r.refCode, u.name, u.id], [p.sender, u.phone]);
    });
    var people = store.state.users.filter(function (u) {
      return has([u.id, u.name, u.email, u.university, u.studentId], [u.phone]);
    });
    var some = function (list) {
      return list.length > C.ui.PAGE ? h("p", { class: "hint" },
        "Showing " + C.ui.PAGE + " of " + list.length + ". Type more to narrow it down.") : null;
    };
    return h("div", { class: "stack" },
      !payments.length && !people.length ? h("section", { class: "sheet" },
        h("p", null, "Nothing matches. Try a TrxID, phone number, name or CEL ID.")) : null,
      payments.length ? h("section", { class: "sheet" }, h("h2", null, "Payments"),
        payments.slice(0, C.ui.PAGE).map(function (r) { return C.views.paymentRow(app, r); }), some(payments)) : null,
      people.length ? h("section", { class: "sheet" }, h("h2", null, "People"),
        people.slice(0, C.ui.PAGE).map(function (u) { return C.views.personRow(app, u); }), some(people)) : null);
  }

  var TABS = [["home", "Home", "organiserHome"], ["pay", "Payments", "organiserPayments"],
    ["people", "People", "organiserPeople"], ["contests", "Contests", "organiserContests"],
    ["receive", "Receiving", "organiserReceiving"], ["truss", "Truss", "organiserTruss"],
    ["codes", "Ambassadors and clubs", "ambassadors"], ["notices", "Notices", "organiserNotices"], ["more", "Lists and settings", "organiserLists"]];

  // On a phone the sections are one row that slides sideways. Bring the open section into view (or stay
  // where the row was slid to, if the section has not changed) and fade whichever edge has more beyond it.
  function keepInView(org, name, row, nav, current) {
    function fades() {
      row.classList.toggle("more-left", nav.scrollLeft > 2);
      row.classList.toggle("more-right", nav.scrollLeft < nav.scrollWidth - nav.clientWidth - 2);
    }
    nav.addEventListener("scroll", function () { org.slid = { name: name, x: nav.scrollLeft }; fades(); });
    requestAnimationFrame(function () {   // the row has no width until it is on the page
      nav.scrollLeft = org.slid && org.slid.name === name ? org.slid.x
        : current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
      fades();
    });
  }

  C.views.organiser = function (app) {
    var h = C.ui.h, org = C.views.organiserState(app);
    var tab = TABS.filter(function (t) { return t[0] === app.session.tab; })[0] || TABS[0];
    var waiting = app.store.state.regs.filter(function (r) { return r.payment.status === "pending"; }).length;

    var body = h("div", { class: "stack" });
    var tabs = TABS.map(function (t) {
      var label = t[0] === "pay" && waiting ? t[1] + " (" + waiting + ")" : t[1];
      return C.ui.button(label, function () {
        org.q = "";
        org.pay.kept = {};
        app.tab(t[0]);
      }, "tab");
    });
    // Typing redraws only what is below the box, so the typing cursor stays put.
    function draw() {
      var q = org.q.trim();
      tabs.forEach(function (b, i) {
        if (!q && TABS[i] === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
      });
      body.replaceChildren(C.ui.safe(q ? "search" : tab[1], function () {
        return q ? results(app, q) : C.views[tab[2]](app);
      }));
    }
    var box = h("input", { type: "search", name: "find", value: org.q, "aria-label": "Search everything",
      placeholder: "Search TrxID, phone, name or ID", autocomplete: "off",
      oninput: function () { org.q = box.value; draw(); } });
    draw();
    var nav = h("nav", { class: "tabs", "aria-label": "Organiser sections" }, tabs);
    // The arrows only show on a phone, on whichever side has more sections beyond it.
    var row = h("div", { class: "tabwrap" }, nav,
      h("span", { class: "hint-arrow l", "aria-hidden": "true" }, "\u2039"), h("span", { class: "hint-arrow r", "aria-hidden": "true" }, "\u203A"));
    var refresh = app.live ? C.ui.button([h("span", { class: "ic", "aria-hidden": "true" }, "\u21BB"), h("span", { class: "lab" }, " Refresh")],
      app.refresh, "quiet small refresh") : null;
    if (refresh) refresh.setAttribute("aria-label", "Refresh");
    keepInView(org, tab[0], row, nav, tabs[TABS.indexOf(tab)]);
    return h("div", { class: "stack organiser" },
      app.live ? null : h("p", { class: "hint" }, "In the real site only organisers can open this page."),
      // On a phone the search and the sections stay at the top while the page scrolls.
      h("div", { class: "org-top" }, h("div", { class: "toolbar" }, box, refresh), row),
      body);
  };
})(globalThis.Celenica = globalThis.Celenica || {});
