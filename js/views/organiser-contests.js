// Organiser, "Contests": a short list, and a page for each contest with everything about it.
// A contest that needs its own screens on the event day gets them as a part of its page, so the top row never grows.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function state(app, seg) {
    var h = C.ui.h;
    return seg.tba ? h("span", { class: "status tba" }, "TBA")
      : app.store.isOpen(seg.id) ? h("span", { class: "status verified" }, "Open") : h("span", { class: "status rejected" }, "Closed");
  }
  function kind(seg) {
    return seg.tba ? "Details not added yet" : (seg.type === "team" ? "Team of up to " + seg.maxMembers : "Solo") + ", " + C.ui.money(seg.fee);
  }

  // House of Trusses, or in the demo the first team contest.
  function queueHome(app) {
    var segs = app.config.segments;
    return segs.find(function (x) { return x.id === "truss"; }) || segs.find(function (x) { return x.type === "team"; });
  }

  function summary(app, seg, numbers) {
    var h = C.ui.h, store = app.store, org = C.views.organiserState(app);
    var open = store.isOpen(seg.id);
    var set = function (value) {
      app.run(store.setContestOpen(seg.id, value), value ? seg.name + " is open" : seg.name + " is closed");
    };
    return h("section", { class: "sheet contest-card", "data-card": seg.id },
      h("h2", null, "Summary"),
      h("p", { class: "hint" }, kind(seg)),
      store.shownNumbers(seg.id).length ? null : h("p", { class: "joined-note" }, "No payment number yet. It cannot open until it has one."),
      seg.tba ? h("p", null, "Visitors see its name, time and place, marked TBA. It can open once its details and a payment number are added.") : null,
      h("p", null, h("b", null, numbers.entries), numbers.entries === 1 ? " entry, " : " entries, ",
        h("b", null, numbers.waiting), " to check"),
      seg.seats ? [h("meter", { min: 0, max: seg.seats, value: Math.min(numbers.entries, seg.seats), "aria-label": "Seats taken" }),
        h("p", { class: "hint" }, numbers.entries + " of " + seg.seats + " seats")] : null,
      h("div", { class: "row" },
        C.ui.button(seg.tba ? "Add details" : "Edit details", function () { app.tab("contests", seg.id + "/edit"); }, seg.tba ? "small" : "quiet small"),
        C.ui.button("Payments", function () {
          org.pay = { filter: "pending", contest: seg.id, page: 0, kept: {} };
          app.tab("pay");
        }, "small"),
        C.ui.button("Download list", function () {
          C.views.downloadCsv(app, "celencia-" + seg.id + "-confirmed.csv", function () {
            return store.toCsv(store.exportList(seg.id, "confirmed", C.views.listTicks(app, seg.id)));
          });
        }, "quiet small"),
        seg.tba ? null : open ? C.ui.confirmButton("Close", function () { set(false); })
          : C.ui.button(numbers.entries ? "Reopen" : "Open registration", function () { set(true); }, "quiet small")),
      h("p", { class: "hint" }, "A closed contest takes no new registrations. Existing ones stay. Download list gives the confirmed people, " +
        "with the columns you last ticked for this contest under Settings."));
  }

  // The bKash and Nagad numbers people see when they pay for this contest.
  function numbersBox(app, seg) {
    var h = C.ui.h, store = app.store, list = store.numbers(seg.id);
    if (store.state.noNumbers) return h("section", { class: "sheet" }, h("h2", null, "Payment numbers"), h("p", null, "Run database/20-payments.sql in Supabase first."));
    return h("section", { class: "sheet formbox" }, h("h2", null, "Payment numbers"),
      h("p", { class: "hint" }, "People see all the shown ones when they pay for this contest, and mark the one they used. One bKash and one Nagad is usually enough."),
      list.length ? list.map(function (n) {
        var name = n.method + " " + C.text.localPhone(n.number);
        return h("div", { class: "setrow", "data-number": n.method + "|" + n.number },
          h("div", null, h("b", null, C.text.localPhone(n.number)), h("small", null, n.method + (n.shown ? "" : ", hidden"))),
          h("div", { class: "row" }, C.ui.button(n.shown ? "Hide" : "Show", function () {
            app.run(store.setNumber(seg.id, n.method, n.number, !n.shown), name + (n.shown ? " is hidden" : " is shown"));
          }, "quiet small"), C.ui.confirmButton("Remove", function () { app.run(store.removeNumber(seg.id, n.method, n.number), "Number removed"); })));
      }) : h("p", { class: "joined-note" }, "No number yet. The contest cannot open until it has one."),
      app.form(h("div", { class: "grid-pair" }, C.ui.field("method", "Method", null, ["bKash", "Nagad"]),
        C.ui.field("number", "Number", { type: "tel", placeholder: "01712345678", autocomplete: "off" })), "Add number",
        function (d) { return store.setNumber(seg.id, d.method, d.number, true); }, "Number added"));
  }

  function page(app, seg, numbers, part) {
    var h = C.ui.h, store = app.store;
    // The queue screens belong to the truss contest only. If it was taken off, that one contest still offers to set it again.
    var noQueue = !app.config.segments.some(function (x) { return store.hasQueue(x.id); });
    var day = store.hasQueue(seg.id) || (noQueue && seg === queueHome(app));
    var parts = [["", "Summary"], ["edit", "Details and form"]].concat(day ? [["day", "Test queue"]] : [], [["numbers", "Payment numbers"], ["form", "File upload link"]]);
    if (!parts.some(function (p) { return p[0] === part; })) part = "";
    return h("div", { class: "stack" },
      h("div", null, C.ui.button("All contests", function () { app.tab("contests"); }, "quiet small")),
      h("div", { class: "row contest-head" }, h("h1", { class: "page-title" }, seg.name), state(app, seg)),
      C.ui.chips(parts, part, function (v) { app.tab("contests", seg.id + (v ? "/" + v : "")); }),
      part === "edit" ? C.ui.safe("contest editor", function () { return C.views.contestEditor(app, seg); })
        : part === "day" ? C.ui.safe("test queue", function () { return C.views.organiserTruss(app); })
        : part === "numbers" ? C.ui.safe("payment numbers", function () { return numbersBox(app, seg); })
        : part === "form" ? C.ui.safe("form link", function () {
            return C.views.formBox(app, seg.id, "For a contest that collects files. The person who registered sees a Submit your file button once the payment is confirmed.");
          })
        : C.ui.safe(seg.name, function () { return summary(app, seg, numbers); }));
  }

  C.views.organiserContests = function (app) {
    var h = C.ui.h, stats = app.store.stats().segments, segs = app.config.segments;
    var sub = (app.session.sub || "").split("/");
    var i = segs.findIndex(function (x) { return sub[0] === "@queue" ? app.store.hasQueue(x.id) : x.id === sub[0]; });
    if (sub[0] === "@queue" && i < 0) i = segs.indexOf(queueHome(app));   // no queue yet: offer to choose
    if (i >= 0) return page(app, segs[i], stats[i], sub[1] || "");
    return h("div", { class: "stack" },
      h("p", { class: "hint" }, "Everything about a contest is inside it: its numbers, its form, and what it needs on the event day."),
      h("div", { class: "clist" }, segs.map(function (seg, n) {
        return h("button", { type: "button", class: "crow", "data-card": seg.id, onclick: function () { app.tab("contests", seg.id); } },
          h("span", { class: "cr-text" }, h("b", null, seg.name), h("small", null, seg.tba ? kind(seg) : kind(seg) + ". " + stats[n].entries + (stats[n].entries === 1 ? " entry" : " entries") +
            (stats[n].waiting ? ", " + stats[n].waiting + " to check" : ""))),
          h("span", { class: "cr-side" }, app.store.hasQueue(seg.id) ? h("span", { class: "status invited" }, "Test queue") : null, state(app, seg), h("i", { "aria-hidden": "true" }, "\u203A")));
      })),
      segs.length ? null : h("p", { class: "hint" }, "No contests."));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
