// Organiser, "Ambassadors": the people who applied, choosing them, publishing, the dates and the CV form.
// Also the box for a Google Form link, which contest pages use too.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // key: "call" for the CV form, or a contest's id.
  C.views.formBox = function (app, key, text) {
    var h = C.ui.h, url = app.store.formUrl(key), state = h("p", { class: "hint", role: "status" });
    var field = C.ui.field("form_url", "Pre-filled link, with CELID in the CEL ID box", { value: url, placeholder: "https://docs.google.com/forms/...", autocomplete: "off" });
    var box = field.querySelector("input");
    function say() {
      var typed = box.value.trim(), problem = C.formProblem(typed);
      state.className = problem ? "error" : typed ? "hint good" : "hint";
      state.textContent = problem || (typed ? "This link works. The CEL ID fills in by itself." : "No form yet, so no button is shown.");
    }
    box.addEventListener("input", say);
    say();
    return h("section", { class: "sheet formbox" }, h("h2", null, "Google Form"), h("p", { class: "hint" }, text),
      app.form([field, state], "Save link", function (d) { return app.store.setForm(key, d.form_url); }, "Form link saved"));
  };

  function publishBox(app, d, chosen) {
    var h = C.ui.h, store = app.store, state = store.callState(), dates = store.callDates();
    var waiting = d.list.filter(function (a) { return !a.choice; }).length;
    var places = h("input", { type: "number", min: 1, value: C.views.organiserState(app).codes.places || 50, class: "uses", "aria-label": "Places on each code" });
    places.addEventListener("input", function () { C.views.organiserState(app).codes.places = places.value; });
    return h("section", { class: "sheet" }, h("h2", null, "Publish results"),
      h("p", { class: "hint" }, "Nobody sees your choices until you publish. Then everyone sees their own result, and each selected person gets a code."),
      state !== "review" ? h("p", { class: "joined-note" }, "You can publish after the last day, " + dates.last + ".")
        : [h("p", null, h("b", null, chosen), " selected" + (waiting ? ". " + waiting + " not decided yet, they will see that they were not selected." : ".")),
          h("label", null, "Places on each code"),
          h("div", { class: "row" }, places, C.ui.confirmButton("Publish the results", function () {
            C.then(store.publishCall(places.value), function (res) {
              if (res.ok) C.views.organiserState(app).codes.part = "apply";   // stay here, to see it worked
              C.ui.toast(res.ok ? "Published. " + res.selected + (res.selected === 1 ? " ambassador" : " ambassadors") : Object.values(res.errors)[0]);
              app.render();
            });
          }))]);
  }

  function datesBox(app) {
    var h = C.ui.h, dates = app.store.callDates() || { opens: "", closes: "" };
    return h("section", { class: "sheet" }, h("h2", null, "Dates"), h("p", { class: "hint" }, "The call opens and closes by itself. The last day counts until midnight."),
      app.form(h("div", { class: "grid-pair" }, C.ui.field("opens", "First day", { type: "date", value: dates.opens }), C.ui.field("closes", "Last day", { type: "date", value: dates.closes })),
        "Save dates", function (d) { return app.store.setCallDates(d.opens, d.closes); }, "Dates saved"));
  }

  function person(app, a, published, redraw) {
    var h = C.ui.h;
    var choose = function (choice) {
      C.then(app.store.chooseApplicant(a.id, a.choice === choice ? null : choice), function (res) {
        if (!res.ok) return C.ui.toast(Object.values(res.errors)[0]);
        redraw();
      });
    };
    var pick = function (choice, label, cls) {
      var b = C.ui.button(label, function () { choose(choice); }, a.choice === choice ? cls : "quiet");
      b.setAttribute("aria-pressed", String(a.choice === choice));
      return b;
    };
    return h("article", { class: "applicant", "data-applicant": a.id },
      h("div", { class: "ap-head" },
        h("div", null, h("b", null, a.name), " ", h("span", { class: "idchip" }, a.id),
          h("p", { class: "hint" }, a.university + ", " + a.year + (a.year === "Masters" ? "" : " year")), h("p", { class: "hint" }, C.text.localPhone(a.phone) + ", " + a.email)),
        a.choice ? h("span", { class: "status " + (a.choice === "yes" ? "verified" : "rejected") }, a.choice === "yes" ? "Selected" : "Not selected")
          : h("span", { class: "status pending" }, "To read")),
      h("p", { class: "ap-why" }, a.why),
      published ? null : h("div", { class: "row" }, pick("yes", "Select", "ok"), pick("no", "Not this time", "no")));
  }

  C.views.applications = function (app) {
    var h = C.ui.h, store = app.store, d = store.callAdmin();
    if (!d) return h("section", { class: "sheet" }, h("h2", null, "Applications"), h("p", null, "Run database/18-ambassador-call.sql in Supabase first."));
    var at = C.views.organiserState(app).codes, published = store.callState() === "done";
    var pages = at.applicants || (at.applicants = { page: 0, filter: "all" });
    var numbers = h("div"), publish = h("div"), list = h("section", { class: "sheet" });
    // Marking someone redraws only these three, so the page does not jump.
    function draw() {
      d = store.callAdmin();
      var count = function (c) { return d.list.filter(function (a) { return a.choice === c; }).length; };
      numbers.replaceChildren(h("div", { class: "headline" }, [[d.list.length, "applied"], [count("yes"), "selected"], [count("no"), "not selected"]]
        .map(function (x) { return h("div", null, h("b", null, x[0]), h("span", null, x[1])); })));
      publish.replaceChildren(published ? h("section", { class: "sheet" }, h("h2", null, "Results are published"),
        h("p", null, "To include someone else, add a code for them under Codes. They then see that they are selected.")) : publishBox(app, d, count("yes")));
      var shown = d.list.filter(function (a) { return pages.filter === "all" || (pages.filter === "none" ? !a.choice : a.choice === pages.filter); });
      var page = C.ui.paged(shown, pages, draw);
      list.replaceChildren(h("div", { class: "sheet-head" }, h("h2", null, "People"),
        d.list.length ? C.ui.button("Download list", function () {
          C.views.downloadCsv(app, "celencia-ambassador-applications.csv", function () {
            return store.toCsv([["CEL ID", "Name", "University", "Year", "Phone", "Email", "Why", "Choice"]].concat(d.list.map(function (a) {
              return [a.id, a.name, a.university, a.year, C.text.localPhone(a.phone), a.email, a.why, a.choice === "yes" ? "Selected" : a.choice === "no" ? "Not selected" : ""];
            })));
          });
        }, "quiet small") : null),
        h("p", { class: "hint" }, "The CVs are in the Google Form's responses. Match them by CEL ID, and by email if an ID looks wrong."),
        d.list.length ? C.ui.chips([["all", "All"], ["none", "To read"], ["yes", "Selected"], ["no", "Not selected"]], pages.filter,
          function (v) { pages.filter = v; pages.page = 0; draw(); }) : "",
        h("div", null, page.items.length ? page.items.map(function (a) { return person(app, a, published, draw); })
          : h("p", { class: "hint" }, d.list.length ? "Nobody here." : "Nobody has applied yet."), page.nav));
    }
    draw();
    return h("div", { class: "stack" }, numbers, publish, list,
      C.views.formBox(app, "call", "Where people send their CV."), published ? null : datesBox(app));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
