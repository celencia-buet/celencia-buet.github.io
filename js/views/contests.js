// The Contests page, the only place that lists the contests. Anyone can read them. Someone with an ID also sees
// which ones are theirs. The pass page and the tab's dot ask this file what needs doing.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var h = C.ui.h;

  // "19 February 2027, 10:00 AM" gives "10:00 AM".
  C.views.contestTime = function (seg) { return String(seg.date || "").split(",").pop().trim(); };

  C.views.contestMeta = function (seg) {
    return seg.type === "team"
      ? "Team of up to " + seg.maxMembers + ", ৳" + seg.fee + " per team"
      : "Individual, ৳" + seg.fee;
  };

  // Seats left, or null when the contest has no limit (or the database has not said).
  C.views.seatsLeft = function (seg) {
    return seg.seats && seg.seatsTaken != null ? Math.max(0, seg.seats - seg.seatsTaken) : null;
  };

  // Lower number is listed higher: things needing action first.
  var ORDER = { invited: 0, rejected: 1, pending: 2, verified: 3 };

  // Every contest with this person's status in it (null: nothing to do with it).
  C.views.myContests = function (app) {
    var me = app.session.me;
    return app.config.segments.map(function (seg) { return { seg: seg, status: me ? app.store.statusFor(me, seg.id) : null }; });
  };

  // What the person has to act on: team invites to answer, and rejected payments that are theirs to send again.
  // A pending payment, or a team leader's rejected one, is nothing they can do anything about.
  C.views.todo = function (app) {
    var me = app.session.me;
    return C.views.myContests(app).filter(function (x) {
      if (x.status === "invited") return true;
      if (x.status !== "rejected") return false;
      var r = app.store.joined(me, x.seg.id);
      return !!r && r.leaderId === me;
    }).sort(function (a, b) { return ORDER[a.status] - ORDER[b.status]; }).map(function (x) {
      return { seg: x.seg, status: x.status, count: x.status === "invited" ? app.store.invitesFor(me, x.seg.id).length : 1 };
    });
  };

  function card(app, item) {
    var seg = item.seg;
    var where = [C.views.contestTime(seg), seg.venue].filter(Boolean).join(", ");
    return h("li", null, h("button", { type: "button", class: "ccard", "data-contest": seg.id,
        onclick: function () { app.openContest(seg.id); } },
      h("span", { class: "ctop" }, h("span", null, seg.type === "team" ? "Team of up to " + seg.maxMembers : "Individual"),
        h("strong", null, "৳" + seg.fee, seg.type === "team" ? h("small", null, " per team") : null)),
      h("span", { class: "cname" }, seg.name),
      seg.about ? h("span", { class: "cabout" }, seg.about) : null,
      h("span", { class: "cfoot" }, h("span", null, where),
        item.status ? C.ui.badge(item.status) : app.store.isOpen(seg.id) ? null : h("span", { class: "status rejected" }, "Closed"))));
  }

  // One list, or "Your contests" and "Other contests" for someone who is in any. The filter applies to both.
  C.views.contests = function (app) {
    return C.ui.safe("contests", function () {
      var segs = app.config.segments, s = app.session;
      var box = h("section", { id: "contests-box" });
      function draw() {
        var f = s.filter || "all";
        var items = C.views.myContests(app);
        var shown = items.filter(function (x) { return f === "all" || (f === "team") === (x.seg.type === "team"); });
        var grouped = items.some(function (x) { return x.status; });
        var mine = shown.filter(function (x) { return x.status; }).sort(function (a, b) { return ORDER[a.status] - ORDER[b.status]; });
        var rest = shown.filter(function (x) { return !x.status; });
        var groups = (grouped ? [["Your contests", mine], ["Other contests", rest]] : [["Contests", shown]])
          .filter(function (g) { return g[1].length; });
        if (!groups.length) groups = [["Contests", []]];
        var both = segs.some(function (x) { return x.type === "team"; }) && segs.some(function (x) { return x.type !== "team"; });
        var chips = both ? C.ui.chips([["all", "All"], ["solo", "Individual"], ["team", "Team"]], f,
          function (v) { s.filter = v; draw(); }) : null;

        var parts = [];
        groups.forEach(function (g, i) {
          parts.push(h("div", { class: "sheet-head" + (i ? " nextgroup" : "") }, h(i ? "h2" : "h1", null, g[0]), i ? null : chips));
          if (!i && !s.me && !s.newEmail) parts.push(h("p", { class: "hint" }, "Anyone can read these. You sign in only when you register."));
          parts.push(g[1].length ? h("ul", { class: "cgrid" }, g[1].map(function (x) { return card(app, x); }))
            : h("p", { class: "hint" }, segs.length ? "No contests of this kind." : "The contests will be listed here soon."));
        });
        box.replaceChildren.apply(box, parts);
      }
      draw();
      return box;
    });
  };
})(globalThis.Celenica = globalThis.Celenica || {});
