// Organiser, "Home": headline numbers, what is waiting, and every contest at a glance.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function headline(app, s) {
    var h = C.ui.h;
    return h("div", { class: "headline people-money" },
      [[s.confirmed, "people confirmed", s.volunteers ? s.volunteers + (s.volunteers === 1 ? " is a volunteer" : " are volunteers") : null], [s.expected, "people expected", "once pending payments clear"],
        [C.ui.money(s.money.verified), "money confirmed"]]
        .map(function (x) { return h("div", null, h("b", null, x[0]), h("span", null, x[1]), x[2] ? h("small", null, x[2]) : null); }));
  }

  function waiting(app) {
    var h = C.ui.h, store = app.store, org = C.views.organiserState(app);
    var pending = store.state.regs.filter(function (r) { return r.payment.status === "pending"; }).length;
    var unis = store.newUniversities().length, pairs = store.possibleDuplicates().length, small = store.smallTeams().length;
    var word = function (n, one, many) { return n + " " + (n === 1 ? one : many); };
    // count, what to say in bold, the rest, the word on the right, where it goes
    var rows = [
      [pending, word(pending, "payment", "payments"), " to check", "Check now", "pay"],
      [small, word(small, "team", "teams"), " not complete", "See them", "more", "teams"],
      [unis, word(unis, "new university", "new universities"), " to add or merge", "Review", "more", "universities"],
      [pairs, word(pairs, "possible duplicate", "possible duplicates"), "", "Review", "people"],
      [store.state.newErrors, word(store.state.newErrors, "new error", "new errors"), " on the site", "See them", "more", "errors"]
    ].filter(function (x) { return x[0]; });
    var backup = C.views.backupReminder(app);
    if (backup.row) rows.push(backup.row);
    return h("section", { class: "sheet" }, h("h2", null, "Waiting for you"),
      rows.length ? rows.map(function (x) {
        return C.ui.button([h("span", null, h("b", null, x[1]), x[2]), h("b", null, x[3])], function () {
          if (x === backup.row) return backup.go();
          if (x[4] === "pay") org.pay = { filter: "pending", contest: "", page: 0, kept: {} };
          app.tab(x[4], x[5]);
        }, "todo" + (x[4] === "pay" ? " first" : ""));
      }) : h("p", { class: "hint" }, "Nothing is waiting."),
      backup.note ? h("p", { class: "hint" }, backup.note) : null);
  }

  function contests(app, s) {
    var h = C.ui.h;
    // A two-line row for each contest: its name and money, then the counts. Contests with no entries fade.
    return h("section", { class: "sheet glance" }, h("h2", null, "Contests at a glance"),
      s.segments.length ? s.segments.map(function (x) {
        return h("div", { class: "gl-row" + (x.entries ? "" : " none") },
          h("div", { class: "gl-top" }, h("b", null, x.name), h("span", { class: "money" }, C.ui.money(x.money))),
          h("div", { class: "gl-nums" },
            h("span", null, h("b", null, x.entries), x.entries === 1 ? " entry" : " entries"),
            h("span", null, h("b", null, x.confirmed), " confirmed"),
            h("span", { class: x.waiting ? "hot" : "" }, h("b", null, x.waiting), " to check")));
      }) : h("p", { class: "hint" }, "No contests."));
  }

  C.views.organiserHome = function (app) {
    var h = C.ui.h, s = app.store.stats();
    return h("div", { class: "stack" },
      headline(app, s),
      C.ui.safe("waiting list", function () { return waiting(app); }),
      contests(app, s));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
