// Screen: one contest, with its details and registration.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function about(app, seg) {
    var h = C.ui.h, status = app.store.statusFor(app.session.me, seg.id);
    var facts = [["When", seg.date], ["Where", seg.venue], ["Entry", C.views.contestMeta(seg)],
      ["Seats", C.views.seatsLeft(seg) === null ? null : C.views.seatsLeft(seg) + " of " + seg.seats + " left"]]
      .filter(function (x) { return x[1]; });
    return h("section", { class: "sheet" },
      h("div", { class: "row" }, h("h1", { class: "title" }, seg.name), status ? C.ui.badge(status) : null),
      seg.about ? h("p", null, seg.about) : null,
      h("dl", { class: "facts" }, facts.map(function (x) { return [h("dt", null, x[0]), h("dd", null, x[1])]; })),
      seg.rules && seg.rules.length
        ? [h("h3", null, "Rules"), h("ul", null, seg.rules.map(function (r) { return h("li", null, r); }))]
        : null);
  }

  // Anyone can read a contest. Registering needs a Celencia ID first.
  function needId(app) {
    var h = C.ui.h, s = app.session;
    return h("section", { class: "sheet" }, h("h2", null, "Register"),
      h("p", { class: "hint" }, s.newEmail ? "Make your Celencia ID first. One ID works for every contest."
        : "You need your Celencia ID first. One ID works for every contest."),
      C.ui.button(s.newEmail ? "Make my ID" : "Sign in to register", function () { app.go(s.newEmail ? "#/pass" : "#/signin"); }));
  }

  C.views.contest = function (app) {
    var h = C.ui.h, safe = C.ui.safe, me = app.session.me;
    var seg = app.store.segment(app.session.contest);
    var page = h("div", { class: "stack contest-page" },
      h("div", null, C.ui.button("All contests", function () { app.back("#/contests"); }, "quiet small")));
    if (seg.type === "removed") {
      page.append(h("section", { class: "sheet" }, h("p", null, "This contest does not exist.")));
      return page;
    }
    var side = h("div", { class: "stack" });
    if (!me) side.append(needId(app));
    else {
      var r = app.store.joined(me, seg.id);
      if (!r) app.store.invitesFor(me, seg.id).forEach(function (invite) {
        side.append(safe("invitation", function () { return C.views.inviteCard(app, invite); }));
      });
      side.append(safe("registration", function () {
        return r ? C.views.registrationCard(app, seg, r) : C.views.signupCard(app, seg);
      }));
    }
    page.append(h("div", { class: "cols" }, safe("contest details", function () { return about(app, seg); }), side));
    return page;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
