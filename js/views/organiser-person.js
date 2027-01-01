// Organiser screen: fix one person's profile, including the fields they cannot change.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function profile(app, u) {
    var h = C.ui.h, field = C.ui.field;
    return h("section", { class: "sheet" }, h("h3", null, "Profile"),
      app.form([
        field("name", "Full name", { value: u.name }),
        field("email", "Email", { type: "email", value: u.email }),
        field("phone", "Mobile number", { type: "tel", value: C.text.localPhone(u.phone) }),
        C.ui.picker("university", "University", app.store.universities(), { value: u.university }),
        field("studentId", "Student ID", { value: u.studentId }),
        field("tshirt", "T-shirt size", { value: u.tshirt }, app.config.tshirtSizes)
      ], "Save changes", function (d) {
        if (d.university !== u.university && d.university && !app.store.findUniversity(d.university, app.store.universities()))
          return C.result.fields({ university: "Pick a university from the list." });
        return app.store.adminUpdateProfile(u.id, d);
      }, "Profile saved"));
  }

  function volunteer(app, u) {
    var h = C.ui.h, d = app.store.volunteerAdmin();
    if (!d) return "";   // the live database file has not been run
    var v = d.list.find(function (x) { return x.id === u.id; }), on = !!v && v.selected;
    var name = function (id) { return d.events.find(function (e) { return e.id === id; }).name; };
    var team = h("select", { id: "vol-team", name: "vol_team", onchange: function () { ready(); } },
      v ? null : h("option", { value: "" }, "Choose a team"),
      d.events.map(function (e) { return h("option", { value: e.id }, e.name); }));
    if (v) team.value = String(v.event);
    var save = C.ui.button(on ? "Change team" : "Add as volunteer", function () {
      var id = Number(team.value);
      app.run(app.store.setVolunteer(u.id, id), on ? "Moved to " + name(id) : u.name + " is now a volunteer");
    });
    function ready() { save.disabled = on ? Number(team.value) === v.event : !team.value; }
    ready();
    var remove = on ? C.ui.confirmButton("Remove volunteer", function () { app.run(app.store.setVolunteer(u.id, 0), u.name + " is no longer a volunteer"); }) : null;
    var facts = v && [v.batch ? "Batch " + v.batch : "", v.section ? "section " + v.section : ""].filter(Boolean).join(", ");
    return h("section", { class: "sheet volbox", "data-card": "volunteer" },
      h("div", { class: "sheet-head" }, h("h3", null, "Volunteer"),
        h("span", { class: "status " + (on ? "verified" : "tba") }, on ? "Volunteer" : "Not a volunteer")),
      on ? h("p", { class: "volteam" }, name(v.event)) : h("p", null, v ? "On the applicants list for " + name(v.event) + ", not selected." : "Did not apply. You can still add this person."),
      facts || v && v.facebook ? h("p", { class: "hint" }, facts, v.facebook ? [facts ? ", " : "", h("a", { href: v.facebook, target: "_blank", rel: "noopener" }, "Facebook profile")] : null) : null,
      on && !v.facebook ? h("p", { class: "hint" }, "Their card on My pass asks for the Facebook link" + (!v.section && C.isBuetCivil(u) ? " and section" : "") + ". It is optional.") : null,
      h("label", { for: "vol-team" }, on ? "Move to another team" : "Team"),
      h("div", { class: "volact" }, team, save),
      h("p", { class: "hint" }, on ? "My pass shows the new team's Messenger group after a move. Take them out of the old group in Messenger yourself."
        : "Adding gives a kit and a T-shirt, and shows the team's Messenger group on My pass."),
      on ? h("div", { class: "volremove" }, remove, h("p", { class: "hint" }, "Removes the volunteer kit, T-shirt and group link. The CEL ID and contests stay.")) : null);
  }

  function entries(app, u) {
    var h = C.ui.h;
    var rows = app.store.regsOf(u.id).map(function (r) {
      var m = r.members.find(function (x) { return x.userId === u.id; });
      return [app.store.segment(r.segmentId).name + (r.teamName ? ", " + r.teamName : ""),
        C.ui.badge(m.status === "invited" ? "invited" : r.payment.status),
        C.ui.button("Manage", function () { app.go("#/manage/entry/" + r.id); }, "quiet small")];
    });
    return h("section", { class: "sheet" }, h("h3", null, "Entries"),
      C.ui.table(["Contest", "Status", ""], rows, "Not in any contest."));
  }

  function remove(app, u) {
    var h = C.ui.h;
    return h("section", { class: "sheet" }, h("h3", null, "Delete profile"),
      h("p", { class: "hint" }, "For duplicates. Only possible when the person is not in any entry."),
      C.ui.confirmButton("Delete profile", function () {
        C.then(app.store.adminDeleteProfile(u.id), function (res) {
          C.ui.toast(res.ok ? "Profile deleted" : res.errors.form);
          if (res.ok) app.back("#/organiser");
        });
      }));
  }

  C.views.managePerson = function (app) {
    var h = C.ui.h;
    var u = app.store.user(app.session.manage.id);
    var page = h("div", { class: "stack page" }, C.views.organiserBack(app));
    if (!u) {
      page.append(h("section", { class: "sheet" }, h("p", null, "This profile no longer exists.")));
      return page;
    }
    var part = function (name, build) { page.append(C.ui.safe(name, function () { return build(app, u); })); };
    page.append(h("div", { class: "personhead" }, h("h1", { class: "page-title" }, u.name), h("span", { class: "idchip" }, u.id)));
    part("volunteer", volunteer);
    part("profile", profile);
    part("entries", entries);
    if (app.live) {
      part("errors", C.views.personErrors);
      part("history", C.views.personHistory);
    }
    part("delete profile", remove);
    return page;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
