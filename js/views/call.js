// The call for campus ambassadors: the card on Contests and My pass, and its page (#/ambassador) with the application.
// Only selected people are asked for a photo, after the results. It goes through a Google Form, so the site cannot tell whether it was sent.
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
      : "Represent CELENCIA at your university. Apply from " + dates.range + ".";
    return h("button", { type: "button", class: "call", onclick: function () { app.go("#/ambassador"); } },
      h("span", null, badge(state, dates), h("span", { class: "cname" }, "Call for campus ambassadors"), h("span", { class: "sub" }, text)),
      h("span", { class: "cta" }, state === "done" ? "See my result" : a ? "See my application" : state === "open" ? "Apply" : "Read more"));
  };

  function form(app, a) {
    var s = app.session, x = a ? a.answers : {}, field = C.ui.field;
    var val = function (v, more) { return Object.assign(v ? { value: v } : {}, more); };
    var area = function (name, label, v, attrs) {
      var f = field(name, label, attrs);
      if (v) f.querySelector("textarea").value = v;
      return f;
    };
    var other = x.department && C.callDepartments.indexOf(x.department) < 0;
    var department = field("department", "Department", val(other ? "Other" : x.department), C.callDepartments.concat("Other"));
    var typed = field("department_other", "Your department", val(other ? x.department : "", { maxlength: 80 }));
    var role = field("role", "Your role in a club or chapter", val(x.role), C.callRoles);
    var post = field("post", "Your post there", val(x.post, { maxlength: 80, placeholder: "As your club calls it, like Joint Secretary" }));
    var club = field("club", "Name of the club or chapter", val(x.club, { maxlength: 100 }));
    var before = field("before", "Have you been a campus ambassador before?", val(x.before), ["No", "Yes"]);
    var beforeText = area("before_text", "Where, and what did you achieve?", x.before_text, { rows: 2, maxlength: 300 });
    var same = h("input", { type: "checkbox", name: "same_whatsapp", value: "yes" });
    same.checked = !x.whatsapp;
    var whatsapp = field("whatsapp", "WhatsApp number", val(x.whatsapp ? C.text.localPhone(x.whatsapp) : "", { inputmode: "tel", placeholder: "01XXXXXXXXX" }));
    // Some questions show only when they are needed. Nothing typed is lost when they hide.
    function say() {
      var value = function (f) { return f.querySelector("select").value; };
      typed.hidden = value(department) !== "Other";
      club.hidden = !value(role) || value(role) === "None";
      post.hidden = !C.callHasPost(value(role));
      beforeText.hidden = value(before) !== "Yes";
      whatsapp.hidden = same.checked;
    }
    [department, role, before, same].forEach(function (f) { f.addEventListener("change", say); });
    say();
    var u = app.store.user(s.me);
    return [h("h2", null, a ? "Change your application" : "Apply"),
      h("p", { class: "hint" }, "Applying as " + u.name + ", " + u.id + ", " + u.university + ". This comes from your profile."),
      app.form([h("div", { class: "pair" }, department, field("year", "Year of study", val(a && a.year), C.callYears)), typed,
        field("facebook", "Facebook profile link", val(x.facebook, { inputmode: "url", placeholder: "facebook.com/your.name", maxlength: 300 })),
        field("linkedin", "LinkedIn link (optional)", val(x.linkedin, { inputmode: "url", maxlength: 300 })),
        h("label", { class: "check" }, same, h("span", null, "My WhatsApp is the phone number on my profile")), whatsapp,
        h("div", { class: "pair" }, role, field("reach", "Students you can reach", val(x.reach), C.callReach)), post, club, before, beforeText,
        area("why", "Why should we choose you?", a && a.why, { rows: 5, maxlength: 600, placeholder: "A few sentences" }),
        a ? null : h("p", { class: "hint" }, "If you are selected, we will ask you for a photo later.")], a ? "Save changes" : "Apply",
        function (d) {
          return C.then(app.store.applyAmbassador(s.me, d), function (res) { if (res.ok) s.editingCall = false; return res; });
        }, a ? "Application changed" : "Your application is in"),
      a ? C.ui.button("Cancel", function () { s.editingCall = false; app.render(); }, "quiet small") : null];
  }

  function applied(app, a, dates) {
    var u = app.store.user(app.session.me), x = a.answers;
    var bare = function (url) { return String(url || "").replace(/^https:\/\/(www\.)?/, ""); };
    var facts = [["Name", u.name + ", " + u.id], ["University", u.university], ["Department", x.department], ["Year", a.year],
      ["Facebook", bare(x.facebook)], ["LinkedIn", bare(x.linkedin)], ["WhatsApp", x.facebook && C.text.localPhone(x.whatsapp || u.phone)],
      ["Club role", x.role && (x.role === "None" ? "None" : (x.post || x.role) + ", " + x.club)], ["Experience", x.before === "Yes" ? x.before_text : x.before && "Not an ambassador before"],
      ["Can reach", x.reach && x.reach + " students"], ["Why you", a.why]].filter(function (f) { return f[1]; });
    return [h("h2", null, "Your application is in"),
      h("p", { class: "fine" }, "Nothing more to do now. " + RESULT),
      h("dl", { class: "facts" }, facts.map(function (f) { return [h("dt", null, f[0]), h("dd", null, f[1])]; })),
      C.ui.button("Change my answers", function () { app.session.editingCall = true; app.render(); }, "quiet small"),
      h("p", { class: "hint" }, "You can change them until " + dates.last + ".")];
  }

  // For a selected person.
  function photo(app, a) {
    return h("div", { class: "submit-file" }, h("h3", null, "Send us your photo"),
      h("p", null, "We will use it to introduce you as an ambassador. Choose a clear photo of your face."),
      a.formUrl ? [h("a", { class: "button", href: a.formUrl.replace(/CELID/g, encodeURIComponent(app.session.me)), target: "_blank", rel: "noopener" }, "Submit your photo"),
        h("p", { class: "hint" }, "Opens a Google Form. Use the same Google account you signed in with here, and do not change the ID. If you have already sent it, there is nothing more to do.")]
        : h("p", { class: "hint" }, "The photo form will be here soon."));
  }

  // What you get, what you will do, and who to ask. Parts the admin has not written stay hidden.
  function about(app) {
    var p = app.store.callPage(), lines = function (t) { return String(t || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); };
    var part = function (title, text) {
      var l = lines(text);
      return l.length ? h("div", null, h("h2", null, title), h("ul", null, l.map(function (x) { return h("li", null, x); }))) : null;
    };
    var ask = [];
    if (p.email) ask.push(h("dt", null, "Email"), h("dd", null, h("a", { href: "mailto:" + p.email }, p.email)));
    if (/^https:\/\//.test(p.fb || "")) ask.push(h("dt", null, "Facebook"), h("dd", null, h("a", { href: p.fb, target: "_blank", rel: "noopener" }, "Our page")));
    lines(p.phones).forEach(function (x) { ask.push(h("dt", null, "Call"), h("dd", null, x)); });
    var parts = [part("What you get", p.get), part("What you will do", p.todo),
      ask.length ? h("div", null, h("h2", null, "Questions?"), h("dl", { class: "facts" }, ask)) : null].filter(Boolean);
    return parts.length ? h("div", { class: "callabout" }, parts) : null;
  }

  function side(app, state, dates) {
    var s = app.session, a = mine(app);
    if (state === "done") {
      if (a && a.result === "yes") return [h("h2", null, "You are selected as a campus ambassador"),
        h("p", { class: "fine" }, "Congratulations. Our team will contact you soon."), photo(app, a),
        h("h3", null, "Your code"), h("p", null, "Your own code to share is on your pass."), C.ui.button("See my code", function () { app.go("#/pass"); })];
      return a ? [h("h2", null, "Thank you for applying"), h("p", null, "You were not selected this time. We hope to see you in the contests.")]
        : [h("h2", null, "Applications are closed"), h("p", null, "The ambassadors have been chosen.")];
    }
    if (state === "review") return [h("h2", null, a ? "Your application is being reviewed" : "Applications are closed"),
      h("p", null, a ? RESULT : "Thank you to everyone who applied.")];
    if (state === "soon") return [h("h2", null, "Applications open on " + dates.first),
      h("p", null, "You can make your Celencia ID now, so you only have to answer a few questions on the day."),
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
    var facts = [["Who", "University students"], ["Apply with", "Your Celencia ID and a few short answers"], ["Apply", dates.range.replace(/ (\w+)$/, " $1 " + dates.closes.slice(0, 4))],
      ["Result", RESULT]];
    return h("div", { class: "stack contest-page" }, back,
      h("section", { class: "sheet" }, badge(state, dates), h("h1", { class: "title" }, "Call for campus ambassadors"),
        h("p", null, "Be the face of CELENCIA at your university and help your friends take part."),
        h("ul", { class: "callfacts" }, facts.map(function (x) { return h("li", null, h("b", null, x[0]), x[1]); })), about(app)),
      h("section", { class: "sheet callform" }, C.ui.safe("application", function () { return side(app, state, dates); })));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
