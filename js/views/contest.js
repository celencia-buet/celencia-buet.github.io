// Screen: one contest, with its details and registration.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function about(app, seg) {
    var h = C.ui.h, status = app.store.statusFor(app.session.me, seg.id);
    var same = C.views.sameTime(app, seg);
    var facts = [["When", seg.date], ["Where", seg.venue], ["Entry", seg.tba ? null : C.views.contestMeta(seg)],
      ["Deadline", seg.tba || !app.store.deadline(seg.id) ? null : "End of " + C.text.date(app.store.deadline(seg.id))], ["Seats", C.views.seatsLeft(seg) === null ? null : C.views.seatsLeft(seg) + " of " + seg.seats + " left"]]
      .filter(function (x) { return x[1]; });
    return h("section", { class: "sheet" },
      h("div", { class: "row" }, h("h1", { class: "title" }, seg.name), status ? C.ui.badge(status) : seg.tba ? h("span", { class: "status tba" }, "TBA") : null),
      seg.about ? h("p", null, seg.about) : null,
      h("dl", { class: "facts" }, facts.map(function (x) { return [h("dt", null, x[0]), h("dd", null, x[1])]; })),
      same.length ? h("p", { class: "hint" }, h("b", null, "At the same time: "), same.join(", ") + ".") : null,
      (seg.fields || []).some(function (f) { return f.file && !f.off; }) ? h("p", { class: "joined-note" }, h("b", null, "Have this ready before you register: "),
        seg.fields.filter(function (f) { return f.file && !f.off; }).map(function (f) { return f.label + (f.placeholder ? " (" + f.placeholder + ")" : ""); }).join(", ") + ". You send it while signing up.") : null,
      seg.rules && seg.rules.length
        ? [h("h3", null, "Rules"), h("ul", null, seg.rules.map(function (r) { return h("li", null, r); }))]
        : null);
  }

  function comingSoon(app) {
    var h = C.ui.h, s = app.session;
    return h("section", { class: "sheet" }, h("h2", null, "Details coming soon"),
      h("p", null, "The rules, team size and fee will be announced here." + (s.me ? "" : " You can make your Celencia ID now, so you are ready.")),
      C.ui.button(s.me ? "Open my pass" : "Make my ID", function () { app.go(s.me || s.newEmail ? "#/pass" : "#/signin"); }));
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
    if (seg.tba) side.append(comingSoon(app));
    else if (!me) side.append(needId(app));
    else {
      var r = app.store.joined(me, seg.id);
      if (!r) app.store.invitesFor(me, seg.id).forEach(function (invite) {
        side.append(safe("invitation", function () { return C.views.inviteCard(app, invite); }));
      });
      var ended = !r && app.store.deadlineOver(seg.id) && app.store.state.regs.find(function (x) {
        return x.segmentId === seg.id && x.members.some(function (m) { return m.userId === me && m.status === "invited"; });
      });
      if (ended) side.append(h("section", { class: "sheet" }, h("h2", null, "Your invite has ended"),
        h("p", null, app.store.user(ended.leaderId).name + " invited you to team " + ended.teamName + ". It had to be answered by " + C.text.date(app.store.deadline(seg.id)) + ".",
          app.store.finalOver() ? "" : " If you still want to join, contact the organisers as soon as you can.")));
      // Someone invited answers first, so the sign-up form does not look like one more thing to fill in.
      // Whoever is already paying for their own team keeps the form.
      var invited = !r && app.store.invitesFor(me, seg.id).length && !C.draft.get(app, seg).hold;
      if (!invited) side.append(safe("registration", function () {
        return r ? C.views.registrationCard(app, seg, r) : C.views.signupCard(app, seg);
      }));
    }
    page.append(h("div", { class: "cols" }, safe("contest details", function () { return about(app, seg); }), side));
    return page;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
