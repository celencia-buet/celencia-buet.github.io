// Screen: create a profile (first visit only).
(function (C) {
  "use strict";
  C.views = C.views || {};
  C.views.profile = function (app) {
    var h = C.ui.h, field = C.ui.field;
    var manual = false;   // true once "Not listed" is chosen
    var other = field("otherUni", "Full name of your university", { placeholder: "No short forms" });
    var uni = C.ui.picker("university", "University", app.store.universities(), {
      notListed: function (typed) {
        swap(true);
        var input = other.querySelector("input");
        input.value = typed.length > 5 ? typed : "";
        input.focus();
      }
    });
    function swap(toManual) { manual = toManual; uni.hidden = toManual; other.hidden = !toManual; }
    other.append(h("p", { class: "hint" }, "You can sign up straight away. The organisers will check the name."),
      C.ui.button("Back to the list", function () { swap(false); }, "quiet small"));
    other.hidden = true;

    return h("div", { class: "sheet narrow" },
      h("h2", null, "Create your profile"),
      h("p", { class: "hint" }, "Signed in as " + app.session.newEmail + ". You do this once and get one ID for every segment."),
      app.form([
        field("name", "Full name"),
        field("phone", "Mobile number", { type: "tel", placeholder: "01712345678" }),
        uni, other,
        field("studentId", "Student ID", { placeholder: "As printed on your ID card" }),
        field("tshirt", "T-shirt size", null, app.config.tshirtSizes),
        C.ui.privacyNote()
      ], "Get my Celencia ID", function (d) {
        var next = app.session.next;   // someone who came to apply goes back there with the new ID
        d.email = app.session.newEmail;
        if (manual) d.university = d.otherUni;
        else if (d.university && !app.store.findUniversity(d.university))
          return C.result.fields({ university: "Pick it from the list, or choose Not listed." });
        return C.then(app.store.createProfile(d), function (res) {
          if (manual && res.errors && res.errors.university) res.errors.otherUni = res.errors.university;
          if (res.ok) {
            app.session.me = res.user.id; app.session.newEmail = null;
            if (next) setTimeout(function () { app.go(next, true); });
          }
          else if (res.errors.email) res.errors.form = res.errors.email;
          return res;
        });
      }, "Profile created"),
      C.ui.button("Use a different email", app.signOut, "quiet small"));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
