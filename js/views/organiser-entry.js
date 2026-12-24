// Organiser screen: fix one entry.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function backButton(app) {
    return C.ui.h("div", null,
      C.ui.button("Back to organiser page", function () { app.back("#/organiser"); }, "quiet small"));
  }
  C.views.organiserBack = backButton;

  function summary(app, r, seg) {
    var h = C.ui.h, p = r.payment;
    return h("section", { class: "sheet" },
      h("div", { class: "row" }, h("h2", null, seg.name), C.ui.badge(p.status)),
      r.teamName ? h("h3", null, "Team " + r.teamName) : null,
      h("p", null, "Paid ৳" + p.amount + (p.amount === seg.fee ? "." : ". The fee for this contest is ৳" + seg.fee + ".")));
  }

  function details(app, r, seg) {
    var h = C.ui.h, field = C.ui.field, p = r.payment;
    return h("section", { class: "sheet" }, h("h3", null, "Entry details"),
      app.form([
        seg.type === "team" ? field("teamName", "Team name", { value: r.teamName }) : null,
        C.views.infoFields(seg, r.info),
        field("method", "Paid with", { value: p.method }, ["bKash", "Nagad"]),
        field("sender", "Number paid from", { type: "tel", value: C.text.localPhone(p.sender) }),
        field("trxId", "Transaction ID", { value: p.trxId, autocomplete: "off" }),
        field("refCode", "Ambassador or club code (optional)", { value: r.refCode, autocomplete: "off" })
      ], "Save changes", function (d) {
        return app.store.adminUpdateEntry(r.id, { teamName: d.teamName, info: C.views.infoValues(seg, d), payment: d });
      }, "Entry saved"));
  }

  function members(app, r) {
    var h = C.ui.h;
    return h("section", { class: "sheet" }, h("h3", null, "Team members"),
      h("ul", { class: "plain" }, r.members.map(function (m) {
        var u = app.store.user(m.userId), isLeader = u.id === r.leaderId;
        return h("li", { "data-member": u.id },
          h("span", null, u.name + " (" + u.id + ")" + (isLeader ? ", leader" : "")),
          isLeader ? null : h("span", { class: "row" }, C.ui.badge(m.status),
            m.status === "accepted" ? C.ui.button("Make leader",
              function () { app.run(app.store.adminSetLeader(r.id, u.id), "Leader changed"); }, "quiet small") : null,
            C.ui.confirmButton("Remove", function () { app.run(app.store.adminRemoveMember(r.id, u.id), "Removed"); })));
      })),
      app.form(C.ui.field("memberId", "Add a member by ID (no invite needed)", { placeholder: "CEL-0004" }), "Add member",
        function (d) { return app.store.adminAddMember(r.id, d.memberId); }, "Member added"));
  }

  function moveOrDelete(app, r, seg) {
    var h = C.ui.h;
    var targets = app.config.segments.filter(function (s) { return s.id !== r.segmentId && s.type === seg.type; });
    return h("section", { class: "sheet" }, h("h3", null, "Move or delete"),
      targets.length ? app.form(
        C.ui.field("target", "Move to another contest", null,
          targets.map(function (s) { return { value: s.id, label: s.name + " (৳" + s.fee + ")" }; })),
        "Move entry",
        function (d) { return app.store.adminMoveEntry(r.id, d.target); }, "Entry moved") : null,
      h("p", { class: "hint" }, "Deleting removes the entry for everyone in it. Refunds are done by you, outside this site."),
      C.ui.confirmButton("Delete entry", function () {
        C.then(app.store.adminDeleteEntry(r.id), function (res) {
          C.ui.toast(res.ok ? "Entry deleted" : res.errors.form);
          app.back("#/organiser");
        });
      }));
  }

  C.views.manageEntry = function (app) {
    var h = C.ui.h;
    var r = app.store.reg(Number(app.session.manage.id));
    var page = h("div", { class: "stack page" }, backButton(app));
    if (!r) {
      page.append(h("section", { class: "sheet" }, h("p", null, "This entry no longer exists.")));
      return page;
    }
    var seg = app.store.segment(r.segmentId);
    var part = function (name, build) { page.append(C.ui.safe(name, function () { return build(app, r, seg); })); };
    part("entry summary", summary);
    part("entry details", details);
    if (seg.type === "team") part("team members", members);
    if (app.live) part("history", C.views.entryHistory);
    part("move or delete", moveOrDelete);
    return page;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
