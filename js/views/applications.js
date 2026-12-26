// Organiser, "Ambassadors": the people who applied, finding and choosing them, publishing; and the page's text, photo form and dates.
// Also the box for a Google Form link, which contest pages use too.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // key: "call" for the ambassadors' photo form, or a contest's id.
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
    return h("section", { class: "sheet formbox" }, h("h2", null, "Google Form link"), h("p", { class: "hint" }, text),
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

  // What the admin can narrow the list by: [key, label, value of one applicant].
  var ans = function (key) { return function (a) { return (a.answers || {})[key] || ""; }; };
  var FILTERS = [["university", "University", function (a) { return a.university; }], ["department", "Department", ans("department")],
    ["year", "Year", function (a) { return a.year; }], ["role", "Club role", ans("role")], ["before", "Ambassador before", ans("before")], ["reach", "Can reach", ans("reach")]];

  function filterBox(d, at, redraw) {
    var h = C.ui.h;
    return h("div", { class: "ap-filters" }, FILTERS.map(function (f) {
      var values = d.list.map(f[2]).filter(function (v, i, all) { return v && all.indexOf(v) === i; });
      var order = { year: C.callYears, role: C.callRoles, reach: C.callReach }[f[0]];
      values.sort(order ? function (a, b) { return order.indexOf(a) - order.indexOf(b); } : undefined);
      var select = h("select", { name: "by_" + f[0], onchange: function () { at.by[f[0]] = select.value; at.page = 0; redraw(); } },
        h("option", { value: "" }, "All"), values.map(function (v) { return h("option", { value: v }, v); }));
      select.value = at.by[f[0]] || "";
      return h("div", null, h("label", null, f[1], select));
    }));
  }

  function person(app, a, published, redraw) {
    var h = C.ui.h, x = a.answers || {}, photo = app.store.myFile(a.id, "call", "photo");
    var link = function (href, label) {
      return /^https:\/\//.test(href || "") ? h("a", { class: "button quiet small", href: href, target: "_blank", rel: "noopener" }, label) : null;
    };
    var tags = [(x.department ? x.department + ", " : "") + a.year + (a.year === "Masters" ? "" : " year"),
      x.role && (x.role === "None" ? "No club role" : x.role + (x.post ? " (" + x.post + ")" : "") + ", " + x.club), x.reach && "Reaches " + x.reach.toLowerCase()].filter(Boolean);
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
      h("div", { class: "ap-head" }, photo && photo.thumb ? h("img", { class: "ap-photo", src: photo.thumb, alt: "Photo of " + a.name }) : null,
        h("div", null, h("b", null, a.name), " ", h("span", { class: "idchip" }, a.id),
          h("p", { class: "hint" }, a.university), h("p", { class: "hint" }, C.text.localPhone(a.phone) + ", " + a.email)),
        a.choice ? h("span", { class: "status " + (a.choice === "yes" ? "verified" : "rejected") }, a.choice === "yes" ? "Selected" : "Not selected")
          : h("span", { class: "status pending" }, "To read")),
      h("ul", { class: "tags" }, tags.map(function (t) { return h("li", null, t); }), x.before === "Yes" ? h("li", { class: "on" }, "Ambassador before") : null),
      x.before === "Yes" ? h("p", { class: "hint" }, "Before: " + x.before_text) : null,
      h("p", { class: "ap-why" }, a.why),
      h("div", { class: "row ap-links" }, link("https://wa.me/" + (x.whatsapp || a.phone).replace("+", ""), "WhatsApp"), link(x.facebook, "Facebook"), link(x.linkedin, "LinkedIn"), link(C.driveLink(photo), "Photo in Drive")),
      published ? null : h("div", { class: "row" }, pick("yes", "Select", "ok"), pick("no", "Not this time", "no")));
  }

  // The people who were not selected were promised that their photo is deleted.
  function sparePhotos(app, redraw) {
    var h = C.ui.h, n = app.store.spare().length;
    if (!n) return null;
    var b = C.ui.confirmButton("Delete " + n + (n === 1 ? " photo" : " photos"), function () {
      b.disabled = true;
      b.textContent = "Deleting...";
      C.then(app.store.dropPhotos(), function (res) { C.ui.toast(res.ok ? "Deleted. They are in the Drive's trash for 30 days." : Object.values(res.errors)[0]); redraw(); });
    });
    return h("div", { class: "joined-note" }, h("p", null, "Photos of people who were not selected: ", h("b", null, n), ". The form promises to delete them. First add a code for anyone you still want to include."), b);
  }

  C.views.applications = function (app) {
    var h = C.ui.h, store = app.store, d = store.callAdmin();
    if (!d) return h("section", { class: "sheet" }, h("h2", null, "Applications"), h("p", null, "Run database/18-ambassador-call.sql and then 19-ambassador-questions.sql in Supabase first."));
    var at = C.views.organiserState(app).codes, published = store.callState() === "done";
    var pages = at.applicants || (at.applicants = { page: 0, filter: "all", by: {} });
    var numbers = h("div"), publish = h("div"), list = h("section", { class: "sheet" });
    // Marking someone redraws only these three, so the page does not jump.
    function draw() {
      d = store.callAdmin();
      var count = function (c) { return d.list.filter(function (a) { return a.choice === c; }).length; };
      numbers.replaceChildren(h("div", { class: "headline" }, [[d.list.length, "applied"], [count("yes"), "selected"], [count("no"), "not selected"]]
        .map(function (x) { return h("div", null, h("b", null, x[0]), h("span", null, x[1])); })));
      publish.replaceChildren(published ? h("section", { class: "sheet" }, h("h2", null, "Results are published"),
        h("p", null, "To include someone else, add a code for them under Codes. If they applied, they then see that they are selected."),
        sparePhotos(app, draw)) : publishBox(app, d, count("yes")));
      var shown = d.list.filter(function (a) { return pages.filter === "all" || (pages.filter === "none" ? !a.choice : a.choice === pages.filter); });
      shown = shown.filter(function (a) { return FILTERS.every(function (f) { return !pages.by[f[0]] || f[2](a) === pages.by[f[0]]; }); });
      var narrowed = FILTERS.some(function (f) { return pages.by[f[0]]; });
      var page = C.ui.paged(shown, pages, draw);
      list.replaceChildren(h("div", { class: "sheet-head" }, h("h2", null, "People"),
        d.list.length ? C.ui.button("Download list", function () {
          C.views.downloadCsv(app, "celencia-ambassador-applications.csv", function () {
            return store.toCsv([["CEL ID", "Name", "University", "Department", "Year", "Phone", "WhatsApp", "Email", "Facebook", "LinkedIn", "Club role", "Post", "Club",
              "Ambassador before", "Where", "Can reach", "Why", "Photo", "Choice"]].concat(d.list.map(function (a) {
              var x = a.answers || {};
              return [a.id, a.name, a.university, x.department || "", a.year, C.text.localPhone(a.phone), C.text.localPhone(x.whatsapp || a.phone), a.email,
                x.facebook || "", x.linkedin || "", x.role || "", x.post || "", x.club || "", x.before || "", x.before_text || "", x.reach || "", a.why, C.driveLink(store.myFile(a.id, "call", "photo")), a.choice === "yes" ? "Selected" : a.choice === "no" ? "Not selected" : ""];
            })));
          });
        }, "quiet small") : null),
        d.list.length ? C.ui.chips([["all", "All"], ["none", "To read"], ["yes", "Selected"], ["no", "Not selected"]], pages.filter,
          function (v) { pages.filter = v; pages.page = 0; draw(); }) : "",
        d.list.length ? filterBox(d, pages, draw) : "",
        d.list.length ? h("div", { class: "row shown" }, h("b", { role: "status" }, shown.length + " of " + d.list.length + " shown"),
          narrowed ? C.ui.button("Clear filters", function () { pages.by = {}; pages.page = 0; draw(); }, "quiet small") : null) : "",
        h("div", null, page.items.length ? page.items.map(function (a) { return person(app, a, published, draw); })
          : h("p", { class: "hint" }, d.list.length ? "Nobody matches." : "Nobody has applied yet."), page.nav));
    }
    draw();
    return h("div", { class: "stack" }, numbers, list, publish);
  };

  // What the public page says, the photo form and the dates.
  C.views.callSettings = function (app) {
    var h = C.ui.h, p = app.store.callPage(), field = C.ui.field;
    if (!app.store.callAdmin()) return C.views.applications(app);
    var area = function (key, label, hint, rows) {
      var f = field("page_" + key, label, { rows: rows, maxlength: 1000 });
      f.querySelector("textarea").value = p[key] || "";
      f.append(h("p", { class: "hint" }, hint));
      return f;
    };
    return h("div", { class: "stack" },
      h("section", { class: "sheet formbox" }, h("h2", null, "What the page says"),
        h("p", { class: "hint" }, "Leave a box empty and that part stays hidden. You can change it any time. "),
        app.form([area("get", "What you get", "One on each line.", 4), area("todo", "What you will do", "One on each line.", 4),
          field("page_email", "Contact email", { value: p.email, inputmode: "email", autocomplete: "off" }), field("page_fb", "Facebook page link", { value: p.fb, inputmode: "url", autocomplete: "off" }),
          area("phones", "Contact people", "Name and number, one on each line. Everyone who opens the page can see these.", 3)],
          "Save the page", function (d) { return app.store.setCallPage(d); }, "Page saved"),
        h("div", { class: "row" }, C.ui.button("See the page", function () { app.go("#/ambassador"); }, "quiet small"))),
      app.store.callState() === "done" ? null : datesBox(app));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
