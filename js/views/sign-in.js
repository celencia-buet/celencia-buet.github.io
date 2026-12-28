// Screen: Google sign-in on the live site, pretend sign-in in the offline demo.
(function (C) {
  "use strict";
  C.views = C.views || {};
  C.views.signIn = function (app) {
    var h = C.ui.h;
    var inside = app.live ? C.insideApp(navigator.userAgent) : null;
    if (inside) return h("div", { class: "sheet narrow" },
      h("h2", null, "Sign in"),
      C.ui.safe("open in browser", function () { return C.views.openInBrowser(app, inside); }),
      C.ui.privacyNote(),
      C.ui.button("Try Google sign-in here anyway", function () { app.signInGoogle(); }, "quiet"));
    if (app.live) return h("div", { class: "sheet narrow" },
      h("h2", null, "Sign in"),
      h("p", null, "Use your Google account. You get one Celencia ID for every contest."),
      C.ui.privacyNote(),
      C.ui.button("Continue with Google", function () { app.signInGoogle(); }));
    return h("div", { class: "sheet narrow" },
      h("h2", null, "Sign in"),
      h("p", { class: "hint" }, "The real site will use a Google sign-in button. In this demo, type any email."),
      C.ui.form(C.ui.field("email", "Email", { type: "email", placeholder: "you@example.com", autocomplete: "off" }),
        "Continue",
        function (d) {
          return C.text.isEmail(d.email.trim()) ? { ok: true } : C.result.fields({ email: "Enter a valid email address." });
        },
        function () { app.signIn(document.querySelector("[name=email]").value); }),
      C.ui.privacyNote(),
      h("label", null, "Or open a sample account"),
      h("div", { class: "row" }, app.store.state.users.map(function (u) {
        return C.ui.button(u.id + " " + u.name.split(" ")[0], function () { app.signIn(u.email); }, "quiet small");
      })));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
