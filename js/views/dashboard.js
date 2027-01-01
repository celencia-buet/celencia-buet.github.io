// Screen: My pass. Alerts, the pass, contest cards, the person's details and their ambassador code.
// On a phone it is one column. On a computer the pass lies across the top (css/components.css).
(function (C) {
  "use strict";
  C.views = C.views || {};

  // Event day: the QR for collecting the kit, the station, or when it was collected.
  function kitPart(u, kit) {
    var h = C.ui.h;
    if (!kit) return null;
    if (kit.at) return h("div", { class: "kit" }, h("div", { class: "kitline" },
      "Kit collected at " + C.views.clock(kit.at) + ", " + (kit.station === 0 ? "help desk" : "station " + kit.station)));
    if (!kit.qr || kit.paid === "no") return null;
    return h("div", { class: "kit" }, C.ui.qr(u.id, "Your kit QR code, " + u.id), h("div", { class: "kitline" },
      kit.paid !== "yes" ? "Go to the help desk: payment not confirmed yet"
        : kit.closed ? "Collect your kit at the help desk"
        : kit.assigned ? "Collect your kit at station " + kit.assigned : "Collect your kit at any station"));
  }

  function pass(app, u) {
    var h = C.ui.h, kit = app.store.myKit(u.id);
    var part = C.ui.safe("kit QR", function () { return kitPart(u, kit); });
    return h("div", { class: part ? "pass stub" : "pass" },
      h("div", { class: "slot" }),
      h("div", { class: "who" }, h("h2", null, u.name), h("p", null, u.university), h("p", null, "Student ID " + u.studentId),
        C.ui.button("Edit profile", function () { C.views.editProfile(app); }, "edit")),
      h("div", { class: "code" }, u.id),
      part,
      h("div", { class: "foot" }, "T-shirt " + u.tshirt + (kit && kit.sizes_locked ? " (size locked)" : "") + ". Give this ID to your team leader."));
  }

  // Team invites and rejected payments, each opening its contest. `gaps`: what a volunteer has not given yet, leading to the boxes on their card.
  function attention(app, list, gaps) {
    var h = C.ui.h;
    function toBoxes() {
      var box = document.getElementById("volinfo");
      if (!box) return;
      box.scrollIntoView({ block: "center" });
      box.querySelector("input, select").focus({ preventScroll: true });
    }
    return h("section", { class: "todo" },
      h("h2", null, "Needs your attention"),
      h("div", { class: "todo-rows" }, list.map(function (x) {
        var what = x.status === "rejected" ? "1 payment rejected" : x.count === 1 ? "1 team invite" : x.count + " team invites";
        return h("button", { type: "button", "data-todo": x.seg.id, onclick: function () { app.openContest(x.seg.id); } },
          h("span", null, h("strong", null, what), h("small", null, x.seg.name)),
          h("b", { "aria-hidden": "true" }, "Open ›"));
      }), gaps.length ? h("button", { type: "button", "data-todo": "volunteer", onclick: toBoxes },
        h("span", null, h("strong", null, "Add your " + gaps.join(" and ")), h("small", null, "For your volunteer team")),
        h("b", { "aria-hidden": "true" }, "Add ›")) : null));
  }

  // For someone with an ID who is in no contest yet, while there is still one to join.
  function choose(app) {
    var h = C.ui.h;
    if (!app.config.segments.some(function (x) { return app.store.isOpen(x.id); })) return null;
    return h("section", { class: "sheet choose" },
      h("div", null, h("h2", null, "You have your ID"), h("p", { class: "hint" }, "Next, pick the contests you want to take part in.")),
      C.ui.button("Choose your contests", function () { app.go("#/contests"); }));
  }

  // Alerts go above the pass. The nudge to pick a contest goes below it.
  function alerts(app) {
    var list = C.views.todo(app), gaps = C.views.volunteerGaps(app);
    return list.length || gaps.length ? attention(app, list, gaps) : null;
  }
  function nudge(app) {
    if (C.views.todo(app).length || C.views.myContests(app).some(function (x) { return x.status; })) return null;
    return choose(app);
  }

  C.views.dashboard = function (app) {
    var h = C.ui.h, safe = C.ui.safe;
    var u = app.store.user(app.session.me);
    if (app.session.editing) return safe("edit profile", function () { return C.views.editForm(app, u); });
    var details = safe("profile", function () { return C.views.profilePanel(app, u); });
    var code = safe("ambassador code", function () { return C.views.ambassadorCard(app); });
    return h("div", { class: "passpage" },
      safe("what needs doing", function () { return alerts(app); }),
      safe("participant pass", function () { return pass(app, u); }),
      safe("truss card", function () { return C.views.trussCard(app, u); }),   // contest cards sit under the pass
      safe("volunteer card", function () { return C.views.volunteerCard(app); }),
      safe("ambassador call", function () { return C.views.callCard(app); }),
      safe("choose contests", function () { return nudge(app); }),
      h("div", { class: code ? "passlower" : "passlower alone" }, details, code));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
