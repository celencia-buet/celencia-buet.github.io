// My pass: the form to edit the profile (opened from the button on the pass), and the person's details under the pass.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // Opens the form from anywhere. `back` is where to go when it is done, if not to the pass.
  C.views.editProfile = function (app, back) {
    if (app.session.page !== "pass") app.go("#/pass");
    app.session.next = back || null;
    app.session.editing = true;
    app.render();
    window.scrollTo(0, 0);
  };

  // Takes the whole of My pass while it is open.
  C.views.editForm = function (app, u) {
    var h = C.ui.h, field = C.ui.field, store = app.store, lock = store.identityLock(u.id);
    var uni = lock ? null : C.views.universityField(app, u.university);
    var size = store.sizesLocked()
      ? h("div", null, h("input", { type: "hidden", name: "tshirt", value: u.tshirt }),
          h("p", { class: "hint" }, "T-shirt size " + u.tshirt + ". Sizes are locked because the shirts are being ordered."))
      : field("tshirt", "T-shirt size", { value: u.tshirt }, app.config.tshirtSizes);
    function close() {
      var back = app.session.next;
      app.session.editing = false;
      app.session.next = null;
      return back;
    }
    function leave() { var back = close(); if (back) app.go(back, true); else app.render(); }
    return h("section", { class: "sheet narrow editprofile" },
      h("h2", null, "Edit profile"),
      app.form([
        field("name", "Full name", { value: u.name }),
        field("phone", "Mobile number", { type: "tel", value: C.text.localPhone(u.phone) }),
        lock ? h("div", { class: "idlock" }, h("b", null, u.university + ", student ID " + u.studentId),
            h("p", null, "These are locked because " + lock + ". If they are wrong, tell us: ", C.views.helpLinks(app) || "contact the organisers", "."))
          : [uni.nodes, field("studentId", "Student ID", { value: u.studentId })],
        size
      ], "Save changes", function (d) {
        var bad = uni && uni.read(d);
        if (bad) return bad;
        if (lock) { delete d.university; delete d.studentId; }
        return C.then(store.updateProfile(u.id, d), function (res) {
          if (uni) uni.fix(res);
          if (res.ok) { var back = close(); if (back) setTimeout(function () { app.go(back, true); }); }
          return res;
        });
      }, "Profile saved"),
      C.ui.button("Cancel", leave, "quiet"),
      h("p", { class: "hint" }, "Your email and Celencia ID stay the same. Wrong email? ", C.views.helpLinks(app) || "Contact the organisers", "."));
  };

  C.views.profilePanel = function (app, u) {
    var h = C.ui.h;
    return h("section", { class: "sheet details" },
      h("h2", null, "Your details"),
      h("dl", { class: "facts" },
        h("dt", null, "Email"), h("dd", null, u.email),
        h("dt", null, "Mobile"), h("dd", null, C.text.localPhone(u.phone))),
      h("div", { class: "row" },
        C.ui.button("Sign out", app.signOut, "quiet small")));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
