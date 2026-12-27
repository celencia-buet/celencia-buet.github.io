// The cards on a contest page: an invite, and an existing registration. Signing up is in signup.js.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // What can still be changed, and until when. The hard deadline is the organisers' own: only someone who has to send a payment again is told it.
  function dates(app, seg, r) {
    var h = C.ui.h, store = app.store, stage = store.stage(seg.id), day = C.text.date(store.deadline(seg.id));
    var file = (seg.fields || []).some(function (f) { return !f.off && f.file; });
    var what = [r.teamName ? "your team" : null, (seg.fields || []).some(function (f) { return !f.off && !f.file; }) ? "your answers" : null].filter(Boolean).join(" and ");
    if (stage === "final") return h("div", { class: "until shut" }, h("b", null, "Changes are closed"), h("p", null, "Everything is final now, so we cannot change anything any more."));
    if (stage === "ask") return h("div", { class: "until ask" }, h("b", null, "Your entry is locked"),
      h("p", null, "The deadline was " + day + ". If there is a small mistake, like a misspelled name or a wrong phone number, tell us as soon as you can. We cannot promise every change." + (file ? " Files cannot be changed." : "")));
    return what ? h("div", { class: "until" }, h("b", null, "You can change " + what + " until " + day), h("p", null, "Check everything before then. After that it is locked.")) : null;
  }

  // canWithdraw: the leader is looking, and the team can still change.
  function memberList(app, r, canWithdraw) {
    var h = C.ui.h, me = app.session.me;
    return h("ul", { class: "plain" }, r.members.map(function (m) {
      var u = app.store.user(m.userId);
      return h("li", { "data-member": u.id }, h("span", null, u.name + " (" + u.id + ")" + (u.id === r.leaderId ? ", leader" : "")),
        u.id === r.leaderId ? null : h("span", { class: "row" }, m.status === "invited" && app.store.deadlineOver(r.segmentId) ? h("span", { class: "status declined" }, "Did not answer") : C.ui.badge(m.status),
          canWithdraw && m.status === "invited" ? C.ui.confirmButton("Withdraw", function () {
            app.run(app.store.withdrawInvite(me, r.id, u.id), "Invite withdrawn");
          }) : null));
    }));
  }

  // How many have really joined. Always shown, because an invite alone does not put anyone in the team.
  function joinedNote(app, seg, r) {
    var h = C.ui.h, store = app.store, joined = store.joinedCount(r), open = store.unanswered(r), over = store.deadlineOver(seg.id), few = store.tooFew(r);
    var who = open === 1 ? "1 teammate " : open + " teammates ";
    return h("p", { class: "joined-note" + (few || (open && !over) ? "" : " calm") }, h("strong", null, joined + " of " + seg.maxMembers + " people have joined."),
      few ? " This contest needs at least " + seg.minMembers + "." : "",
      " Only people who accept can compete and collect a kit.",
      !open ? "" : over ? " " + who + "did not answer, so " + (open === 1 ? "that person is" : "they are") + " not in the team."
        : " " + who + (open === 1 ? "has" : "have") + " not answered. The invite ends on " + C.text.date(store.deadline(seg.id)) + ".");
  }

  // What was sent, and from where to where. One line for each payment.
  function paid(p) {
    var h = C.ui.h, to = C.views.sentTo(p);
    return h("p", { class: "hint" }, C.ui.money(p.amount) + " from " + C.text.localPhone(p.sender) + " to " + (to || p.method) + ", transaction " + p.trxId);
  }

  // The last place on the code was gone when they paid: only the difference is asked for.
  function rest(app, r) {
    var h = C.ui.h, p = r.payment;
    return h("div", { class: "owed" }, h("h3", null, C.ui.money(p.owed) + " is left to pay"),
      h("p", null, "Your first payment is saved and you are registered. The last place on the code was taken before your payment details came, so please send only the difference."),
      app.form(C.views.paymentFields(app, { amount: p.owed, numbers: p.numbers && p.numbers.length ? p.numbers : app.store.shownNumbers(r.segmentId),
        rows: [["Registration fee", C.ui.money(p.amount + p.owed)], ["Already sent", "- " + C.ui.money(p.amount), "off"]] }),
        "Send for checking", function (d) { return app.store.payRest(app.session.me, r.id, d); }, "Payment details received"));
  }

  // Button to the contest's Google Form, for files.
  function submission(app, r) {
    var h = C.ui.h, s = app.store.submissionFor(app.session.me, r);
    if (!s) return null;
    var until = s.closes && new Date(s.closes).toLocaleString("en-GB",
      { timeZone: "Asia/Dhaka", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true });
    return h("div", { class: "submit-file" },
      h("a", { class: "button", href: s.url, target: "_blank", rel: "noopener" }, "Submit your file"),
      h("p", { class: "hint" }, "Opens a Google Form. Use the same Google account you signed in with here, and do not change the ID." +
        (until ? " Closes " + until + "." : "")));
  }

  // The files they sent. They can be replaced until the payment is confirmed, or once after the admin unlocks them.
  function files(app, seg, r) {
    var store = app.store;
    return (seg.fields || []).filter(function (f) { return f.file && !f.off; }).map(function (f) {
      var x = store.file((r.info || {})[f.id]), locked = store.fileLocked(r);
      if (locked) return x ? C.ui.fileKept(f.label + ": we have it", x, store.finalOver() ? "" : r.payment.status === "verified" ? "Locked, because your payment is confirmed. If it is the wrong one, contact the organisers." : "Locked, because the deadline is over.") : null;
      return [r.filesOpen ? C.ui.h("p", { class: "joined-note" }, "You can send " + f.label + " again, once. The new one takes the place of the old one.") : null,
        C.views.sendBox(app, seg, f, function () { C.ui.toast("We have your new file"); app.render(); })];
    });
  }

  // The leader (or solo participant) can change contest answers until the contest's deadline.
  function answerEditor(app, seg, r) {
    var h = C.ui.h;
    if (!(seg.fields || []).some(function (f) { return !f.off && !f.file; })) return null;
    if (app.store.deadlineOver(seg.id)) return null;
    var close = function () { app.session.editingAnswers = false; };
    if (!app.session.editingAnswers) {
      return h("div", null, C.ui.button("Edit answers", function () { app.session.editingAnswers = true; app.render(); }, "quiet small"));
    }
    return h("div", null,
      app.form(C.views.infoFields(seg, r.info, app, true), "Save answers", function (d) {
        return C.then(app.store.updateAnswers(app.session.me, r.id, C.views.infoValues(seg, d)), function (res) {
          if (res.ok) close();
          return res;
        });
      }, "Answers saved"),
      C.ui.button("Cancel", function () { close(); app.render(); }, "quiet small"));
  }

  C.views.inviteCard = function (app, r) {
    var h = C.ui.h, me = app.session.me;
    return h("section", { class: "sheet" },
      h("h2", null, app.store.user(r.leaderId).name + " invited you to team " + r.teamName),
      h("p", { class: "joined-note" }, h("strong", null, app.store.joinedCount(r) + " of " + app.store.segment(r.segmentId).maxMembers + " people have joined. You have not joined yet."), " Press Join team by " + C.text.date(app.store.deadline(r.segmentId)) +
        ". Only people who accept can compete and collect a kit."),
      memberList(app, r),
      h("p", { class: "hint" }, "The leader has already registered the team, so you have no form to fill in and nothing to pay here. To make your own team instead, decline this first."),
      h("div", { class: "row" },
        C.ui.button("Join team", function () { app.run(app.store.respondInvite(me, r.id, true), "You joined " + r.teamName); }),
        C.ui.button("Decline", function () { app.run(app.store.respondInvite(me, r.id, false), "Invite declined"); }, "quiet")));
  };

  C.views.registrationCard = function (app, seg, r) {
    var h = C.ui.h, me = app.session.me, p = r.payment;
    var isLeader = r.leaderId === me, locked = app.store.deadlineOver(seg.id);
    var card = h("section", { class: "sheet registered" },
      h("h2", null, "Your registration"),
      dates(app, seg, r),
      r.teamName ? h("h3", null, "Team " + r.teamName) : null,
      r.teamName ? joinedNote(app, seg, r) : null,
      r.teamName ? memberList(app, r, isLeader && !locked) : null,
      app.store.infoText(r) ? h("p", null, app.store.infoText(r)) : null,
      isLeader ? files(app, seg, r) : null,
      isLeader ? answerEditor(app, seg, r) : null,
      p.status === "pending" && !p.owed ? h("p", { class: "hint" }, "The organisers are checking the payment.") : null,
      p.status === "verified" ? h("p", null, "You are confirmed for this contest.") : null,
      submission(app, r),
      isLeader ? [paid(p), p.second ? paid(p.second) : null] : null,
      isLeader && r.refCode ? h("p", { class: "hint" }, "Code " + r.refCode + (p.discount ? ": " + C.ui.money(p.discount) + " off." : p.later ? " is saved. " + app.store.laterText().replace(/^Pay the full fee now\. /, "") : ".") + " Your one code is used.") : null);
    if (isLeader && p.owed && p.status === "pending" && !app.store.finalOver()) card.append(rest(app, r));

    var openSlot = r.members.filter(function (m) { return m.status !== "declined"; }).length < seg.maxMembers;
    if (isLeader && !locked && seg.type === "team" && openSlot) {
      card.append(app.form(C.ui.field("memberId", "Add a teammate by ID", { placeholder: "CEL-0004" }), "Send invite",
        function (d) { return app.store.invite(me, r.id, d.memberId); }, "Invite sent"));
    }
    if (p.status === "rejected" && isLeader && app.store.finalOver()) card.append(h("p", { class: "error" }, "The organisers could not match this payment, and the time to send it again is over."));
    else if (p.status === "rejected" && isLeader) {
      if (locked) card.append(h("p", { class: "joined-note" }, "You can still send your payment details again" + (app.store.finalDay() ? ", until " + C.text.date(app.store.finalDay()) : "") + "."));
      card.append(
        h("p", { class: "error" }, "The organisers could not match this payment. Check the details and send them again." + (p.second ? " Start with the first one, " + C.ui.money(p.amount) + ". Then send the second one again too." : "")),
        app.form(C.views.paymentFields(app, { amount: p.amount, late: true, numbers: p.numbers && p.numbers.length ? p.numbers : app.store.shownNumbers(r.segmentId) }), "Send payment details again",
          function (d) { return app.store.resubmitPayment(me, r.id, d); }, "Payment details sent"),
        C.ui.button("Cancel this registration", function () { app.run(app.store.cancelRejected(me, r.id), "Registration cancelled"); }, "quiet small"));
    }
    if (!isLeader && !locked)
      card.append(C.ui.confirmButton("Leave team", function () { app.run(app.store.leaveTeam(me, r.id), "You left the team"); }));
    return card;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
