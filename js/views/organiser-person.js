// Organiser screen: fix one person's profile, including the fields they cannot change.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function profile(app, u) {
    var h = C.ui.h, field = C.ui.field;
    return h("section", { class: "sheet" }, h("h2", null, u.name), h("p", { class: "hint" }, u.id),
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
