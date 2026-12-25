// The call for campus ambassadors: the card on Contests and My pass, and its page (#/ambassador) with the application.
// The CV goes through a Google Form, so the site cannot tell whether it was sent.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var h = C.ui.h;
  var RESULT = "You will be notified here. If you are selected, our team will contact you.";

  function badge(state, dates) {
    return state === "open" ? h("span", { class: "status verified" }, "Open")
      : state === "soon" ? h("span", { class: "status tba" }, "Opens " + dates.first)
      : state === "review" ? h("span", { class: "status pending" }, "Closed, being reviewed")
      : h("span", { class: "status tba" }, "Closed");
  }
  function mine(app) { return app.session.me ? app.store.myCall(app.session.me) : null; }

  // The wide card. After the results are out only the people who applied still see it.
  C.views.callCard = function (app) {
    var state = app.store.callState(), dates = app.store.callDates(), a = mine(app);
    if (!state || (state === "done" && !a)) return null;
    var text = state === "done" ? "See your result." : state === "review" ? "Applications are closed. Results come soon."
      : "Represent CELENCIA at your university. Apply with your CV, " + dates.range + ".";
    return h("button", { type: "button", class: "call", onclick: function () { app.go("#/ambassador"); } },
      h("span", null, badge(state, dates), h("span", { class: "cname" }, "Call for campus ambassadors"), h("span", { class: "sub" }, text)),
      h("span", { class: "cta" }, state === "done" ? "See my result" : a ? "See my application" : state === "open" ? "Apply" : "Read more"));
  };

  function form(app, a) {
    var s = app.session;
    var year = C.ui.field("year", "Year of study", a ? { value: a.year } : null, C.callYears);
    var why = C.ui.field("why", "Why should we choose you?", { rows: 5, maxlength: 600, placeholder: "A few sentences" });
    if (a) why.querySelector("textarea").value = a.why;
    var u = app.store.user(s.me);
    return [h("h2", null, a ? "Change your application" : "Apply"),
      h("p", { class: "hint" }, "Applying as " + u.name + ", " + u.id + ", " + u.university + ". This comes from your profile."),
      app.form([year, why, a ? null : h("p", { class: "hint" }, "Next you will submit your CV in a Google Form.")], a ? "Save changes" : "Continue to CV",
        function (d) {
          return C.then(app.store.applyAmbassador(s.me, d), function (res) { if (res.ok) s.editingCall = false; return res; });
        }, a ? "Application changed" : "Saved. Now submit your CV."),
      a ? C.ui.button("Cancel", function () { s.editingCall = false; app.render(); }, "quiet small") : null];
  }

  function applied(app, a, dates) {
    var u = app.store.user(app.session.me);
    return [h("h2", null, "Your application"),
      h("p", { class: "joined-note" }, h("strong", null, "It counts only after you submit your CV."), " If you have already sent it, there is nothing more to do."),
      a.formUrl ? h("div", { class: "submit-file" },
        h("a", { class: "button", href: a.formUrl.replace(/CELID/g, encodeURIComponent(u.id)), target: "_blank", rel: "noopener" }, "Submit your CV"),
        h("p", { class: "hint" }, "Opens a Google Form. Use the same Google account you signed in with here, and do not change the ID. " +
          "You can open it again to replace your CV until " + dates.last + "."))
        : h("p", null, "The CV form will be here soon. Come back before " + dates.last + "."),
      h("dl", { class: "facts" }, h("dt", null, "Name"), h("dd", null, u.name + ", " + u.id), h("dt", null, "University"), h("dd", null, u.university),
        h("dt", null, "Year"), h("dd", null, a.year), h("dt", null, "Your answer"), h("dd", null, a.why)),
      C.ui.button("Change my answers", function () { app.session.editingCall = true; app.render(); }, "quiet small"),
      h("p", { class: "hint" }, RESULT)];
  }

  function side(app, state, dates) {
    var s = app.session, a = mine(app);
    if (state === "done") {
      if (a && a.result === "yes") return [h("h2", null, "You are selected as a campus ambassador"),
        h("p", { class: "fine" }, "Congratulations. Our team will contact you soon."),
        h("p", null, "Your own code to share is on your pass."), C.ui.button("See my code", function () { app.go("#/pass"); })];
      return a ? [h("h2", null, "Thank you for applying"), h("p", null, "You were not selected this time. We hope to see you in the contests.")]
        : [h("h2", null, "Applications are closed"), h("p", null, "The ambassadors have been chosen.")];
    }
    if (state === "review") return [h("h2", null, a ? "Your application is being reviewed" : "Applications are closed"),
      h("p", null, a ? RESULT : "Thank you to everyone who applied.")];
    if (state === "soon") return [h("h2", null, "Applications open on " + dates.first),
      h("p", null, "Get your CV ready. You can make your Celencia ID now, so you only have to apply on the day."),
      s.me ? null : C.ui.button(s.newEmail ? "Make my ID" : "Sign in", function () { app.go(s.newEmail ? "#/pass" : "#/signin"); })];
    if (!s.me) return [h("h2", null, "Apply"),
      h("p", null, s.newEmail ? "Make your Celencia ID first. The same ID works for the contests later."
        : "Sign in and make your Celencia ID first. The same ID works for the contests later."),
      C.ui.button(s.newEmail ? "Make my ID" : "Sign in to apply", function () { s.next = "#/ambassador"; app.go(s.newEmail ? "#/pass" : "#/signin"); })];
    return !a || s.editingCall ? form(app, a) : applied(app, a, dates);
  }

  // Screen: #/ambassador
  C.views.ambassador = function (app) {
    var state = app.store.callState(), dates = app.store.callDates();
    var back = h("div", null, C.ui.button("All contests", function () { app.back("#/contests"); }, "quiet small"));
    if (!state) return h("div", { class: "stack contest-page" }, back, h("section", { class: "sheet" }, h("p", null, "There is no call for ambassadors now.")));
    var facts = [["Who", "University students"], ["Apply with", "Your Celencia ID and a CV"], ["Apply", dates.range.replace(/ (\w+)$/, " $1 " + dates.closes.slice(0, 4))],
      ["Result", RESULT]];
    return h("div", { class: "stack contest-page" }, back,
      h("section", { class: "sheet" }, badge(state, dates), h("h1", { class: "title" }, "Call for campus ambassadors"),
        h("p", null, "Be the face of CELENCIA at your university and help your friends take part."),
        h("ul", { class: "callfacts" }, facts.map(function (x) { return h("li", null, h("b", null, x[0]), x[1]); }))),
      h("section", { class: "sheet callform" }, C.ui.safe("application", function () { return side(app, state, dates); })));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
