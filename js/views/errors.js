// The Errors screens, for the admin on the live site: what broke, on which page, and who hit it.
// Errors are sent by js/core/report.js and kept for 30 days (17-history-errors.sql).
(function (C) {
  "use strict";
  C.views = C.views || {};
  var ROLES = { admin: "Admin", payments: "Payment checker", volunteer: "Station volunteer", helpdesk: "Help desk", truss_desk: "Truss desk", truss_station: "Test station", vol_manager: "Volunteer manager" };

  function word(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function who(hit) {
    return hit.name || (hit.who === "person" ? "Deleted profile" : hit.who === "staff" ? ROLES[hit.role] || "Helper"
      : hit.who === "no profile" ? "Signed in, no ID yet" : "Not signed in");
  }
  function people(e) {
    var ids = Array.from(new Set(e.hits.map(function (x) { return x.id; }).filter(Boolean)));
    return ids.length ? word(ids.length, "person", "people") : "no one with an ID";
  }

  // Everything needed to fix it, as text to paste into a chat. No names or IDs.
  C.errorText = function (e) {
    return ["CELENCIA site error: " + e.title, "Page: " + e.page, "What the person saw: " + (e.saw || "not recorded"), "", e.detail, "",
      "Happened " + word(e.times, "time", "times") + ", last on " + C.when(e.last_at) + " (Dhaka). Devices: " +
        Array.from(new Set(e.hits.map(function (x) { return x.device; }))).join("; ") + "."].join("\n");
  };

  function details(app, e) {
    var h = C.ui.h, pre = h("pre", null, e.detail);
    return h("div", { class: "er-open" },
      e.hits.map(function (x) {
        return h("div", { class: "er-who" }, h("b", null, who(x)),
          x.id ? C.ui.button(x.id, function () { app.go("#/manage/person/" + x.id); }, "hx-link") : h("span"),
          h("small", null, C.when(x.at) + ". " + x.device));
      }),
      e.times > e.hits.length ? h("p", { class: "hint" }, "Only the newest are listed.") : null,
      e.saw ? h("p", { class: "hint er-saw" }, "They saw: " + e.saw) : null, pre,
      C.ui.button("Copy for Claude", function () {
        var no = function () { getSelection().selectAllChildren(pre); C.ui.toast("Could not copy. The text is selected, so copy it by hand."); };
        try { navigator.clipboard.writeText(C.errorText(e)).then(function () { C.ui.toast("Copied. Paste it into the project chat."); }, no); } catch (x) { no(); }
      }, "small"));
  }

  C.views.errorsPage = function (app) {
    var h = C.ui.h, at = app.session.errors || (app.session.errors = { fixed: false, open: null });
    var chips = h("div"), box = h("div"), list = [];

    function card(e) {
      var open = at.open === e.id;
      var toggle = C.ui.button(open ? "Hide" : "See who", function () { at.open = open ? null : e.id; draw(); }, "quiet small");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      var mark = C.ui.button(e.fixed ? "Not fixed" : "Mark as fixed", function () {
        mark.disabled = true;
        app.store.fixError(e.id, !e.fixed).then(function (res) {
          C.ui.toast(res.ok ? (e.fixed ? "Moved back to New" : "Moved to Fixed. It comes back if it happens again.") : Object.values(res.errors)[0]);
          at.open = null;
          load();
        });
      }, "quiet small");
      return h("div", { class: "er", "data-error": e.id }, h("h3", null, e.title),
        h("div", { class: "nums" }, h("span", null, e.page), h("span", { class: e.fixed ? "" : "hot" }, h("b", null, e.times), e.times === 1 ? " time" : " times"),
          h("span", null, people(e)), h("span", null, "last: " + C.when(e.last_at))),
        h("div", { class: "row" }, toggle, mark), open ? details(app, e) : null);
    }
    function draw() {
      var fresh = list.filter(function (e) { return !e.fixed; }).length;
      app.store.state.newErrors = fresh;
      chips.replaceChildren(C.ui.chips([[false, "New (" + fresh + ")"], [true, "Fixed"]], at.fixed, function (v) { at.fixed = v; at.open = null; draw(); }));
      var some = list.filter(function (e) { return e.fixed === at.fixed; });
      var shown = some.length ? some.map(card) : [h("p", null, at.fixed ? "Nothing here." : "No new errors.")];
      box.replaceChildren.apply(box, shown);
      return shown;
    }
    function load() { C.views.later(box, function () { return app.store.errors(); }, function (d) { list = d; return draw(); }); }
    load();
    return h("div", { class: "stack" }, h("div", { class: "row filters" }, chips),
      h("section", { class: "sheet", id: "errors" }, h("h2", null, "Errors"),
        h("p", { class: "hint" }, "When the site breaks for someone, it is saved here. The same problem is counted once, with everyone who hit it. Kept for 30 days."), box));
  };

  // On a person's page, and only if they hit something.
  C.views.personErrors = function (app, u) {
    var h = C.ui.h, box = h("section", { class: "sheet", id: "person-errors", hidden: true });
    app.store.errors(u.id).then(function (list) {
      if (!list.length) return;
      box.append(h("h3", null, "Errors they hit"));
      list.forEach(function (e) {
        box.append(h("div", { class: "er" }, h("b", null, e.title),
          h("p", { class: "hx-by" }, e.page + ". " + word(e.hits.length, "time", "times") + ", last: " + C.when(e.hits[0].at) + (e.fixed ? ". Fixed." : "."))));
      });
      box.append(C.ui.button("Open Errors", function () { app.session.errors = null; app.tab("more", "errors"); }, "quiet"));
      box.hidden = false;
    }, function () { /* the history below says what is wrong */ });
    return box;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
