// Organiser, "Contests": a card for each, with its payments, its list and open or closed.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function card(app, seg, numbers) {
    var h = C.ui.h, store = app.store, org = C.views.organiserState(app);
    var open = store.isOpen(seg.id);
    var set = function (value) {
      app.run(store.setContestOpen(seg.id, value), value ? seg.name + " is open again" : seg.name + " is closed");
    };
    return h("section", { class: "sheet contest-card", "data-card": seg.id },
      h("h3", null, seg.name, open ? h("span", { class: "status verified" }, "Open") : h("span", { class: "status rejected" }, "Closed")),
      h("p", { class: "hint" }, (seg.type === "team" ? "Team of up to " + seg.maxMembers : "Solo") + ", " + C.ui.money(seg.fee)),
      h("p", null, h("b", null, numbers.entries), numbers.entries === 1 ? " entry, " : " entries, ",
        h("b", null, numbers.waiting), " to check"),
      seg.seats ? [h("meter", { min: 0, max: seg.seats, value: Math.min(numbers.entries, seg.seats), "aria-label": "Seats taken" }),
        h("p", { class: "hint" }, numbers.entries + " of " + seg.seats + " seats")] : null,
      h("div", { class: "row" },
        C.ui.button("Payments", function () {
          org.pay = { filter: "pending", contest: seg.id, page: 0, kept: {} };
          app.tab("pay");
        }, "small"),
        C.ui.button("Download list", function () {
          C.views.downloadCsv(app, "celencia-" + seg.id + "-confirmed.csv", function () {
            return store.toCsv(store.exportList(seg.id, "confirmed", C.views.listTicks(app, seg.id)));
          });
        }, "quiet small"),
        open ? C.ui.confirmButton("Close", function () { set(false); })
          : C.ui.button("Reopen", function () { set(true); }, "quiet small")));
  }

  C.views.organiserContests = function (app) {
    var h = C.ui.h, stats = app.store.stats().segments;
    return h("div", { class: "stack" },
      h("p", { class: "hint" }, "A closed contest takes no new registrations. Existing ones stay. " +
        "Download list gives the confirmed people, with the columns you last ticked for that contest under Lists and settings."),
      h("div", { class: "cards" }, app.config.segments.map(function (seg, i) {
        return C.ui.safe(seg.name, function () { return card(app, seg, stats[i]); });
      })));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
