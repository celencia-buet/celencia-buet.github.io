// Organiser, "Ambassadors", the codes of ambassadors and clubs: give out codes, set the discount, watch the counters, see who used each code.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function download(app, code) {
    C.views.downloadCsv(app, "celencia-codes" + (code ? "-" + code : "") + ".csv",
      function () { return app.store.toCsv(app.store.codeRows(code)); });
  }

  // The club field shows only for a club. Switching kinds keeps what is already typed.
  function addForm(app, at) {
    var h = C.ui.h, field = C.ui.field;
    var id = field("memberId", "Ambassador's participant ID", { placeholder: "CEL-0004", autocomplete: "off" });
    var club = field("club", "Club and university", { placeholder: "ASCE, RUET", autocomplete: "off" });
    var uses = field("uses", "Places on the code", { type: "number", min: 1, placeholder: "50" });
    var note = h("p", { class: "hint" }, "The president holds the code and sees its counter.");
    var kinds = h("div");
    function show() {
      var isClub = at.newKind === "club";
      id.querySelector("label").textContent = isClub ? "President's participant ID" : "Ambassador's participant ID";
      uses.querySelector("label").textContent = isClub ? "Places (optional)" : "Places on the code";
      uses.querySelector("input").placeholder = isClub ? "No limit" : "50";
      club.hidden = note.hidden = !isClub;
      kinds.replaceChildren(C.ui.chips([["amb", "Ambassador"], ["club", "Club"]], at.newKind,
        function (v) { at.newKind = v; show(); }));
    }
    var form = app.form([kinds, id, club, uses,
      field("code", "Code", { placeholder: "Made for you if empty", autocomplete: "off" }), note],
    "Save code", function (d) {
      return C.then(app.store.addAmbassador(d.memberId, d.uses, d.code, at.newKind, d.club), function (res) {
        if (res.ok) { at.adding = false; at.kind = "all"; }
        return res;
      });
    }, "Code added");
    show();
    return h("div", { class: "add-code" }, h("p", { class: "hint" }, "They sign up like anyone else and send you their ID."), form);
  }

  function lines(app, a) {
    var h = C.ui.h, all = app.store.codeLines(a.code);
    return h("div", { class: "code-lines" },
      all.length ? all.slice(0, C.ui.PAGE).map(function (x) {
        return h("div", { class: "code-line" },
          h("div", null, h("b", null, x.user.name), " " + x.user.id),
          h("div", null, app.store.segment(x.reg.segmentId).name + (x.reg.teamName ? ", " + x.reg.teamName : "")),
          h("div", null, C.ui.money(app.store.sent(x.reg))),
          h("div", null, C.ui.badge(x.reg.payment.status)),
          h("div", { class: "hint" }, x.kind + (x.reg.payment.discount ? ", " + C.ui.money(x.reg.payment.discount) + " off" : "")));
      }) : h("p", { class: "hint" }, "Nobody has used this code yet."),
      all.length > C.ui.PAGE ? h("p", { class: "hint" }, "Showing " + C.ui.PAGE + " of " + all.length + ". Download for the full list.") : null,
      all.length ? C.ui.button("Download this list", function () { download(app, a.code); }, "quiet small") : null);
  }

  function editor(app, a) {
    var h = C.ui.h, store = app.store, usual = store.usualDiscount();
    var box = function (label, value, placeholder) {
      return h("label", null, label, h("input", { type: "number", min: 0, value: value === null ? "" : value, class: "uses", placeholder: placeholder, "aria-label": label + " for " + a.code }));
    };
    var uses = box("Places", a.limit, a.kind === "club" ? "No limit" : ""), off = box("Taka off", a.discount, "Usual, " + usual);
    var read = function (x) { return x.querySelector("input").value; };
    return h("div", { class: "code-edit" },
      h("div", { class: "row" }, uses, off,
        C.ui.button("Save", function () { app.run(store.updateAmbassador(a.code, read(uses), a.active, read(off)), "Code changed"); }, "small"),
        C.ui.button(a.active ? "Switch off" : "Switch on", function () {
          app.run(store.updateAmbassador(a.code, a.limit === null ? "" : a.limit, !a.active, a.discount), a.active ? "Code switched off" : "Code switched on");
        }, "quiet small"),
        C.ui.confirmButton("Remove", function () { app.run(store.removeAmbassador(a.code), "Code removed"); })),
      h("p", { class: "hint" }, "Leave Taka off empty for the usual discount. A change counts for people who start to pay from now on."));
  }

  function discountBox(app) {
    var h = C.ui.h, usual = app.store.usualDiscount();
    if (app.store.state.noNumbers) return null;
    return h("section", { class: "sheet formbox" }, h("h2", null, "Discount"),
      h("p", { class: "hint" }, "What a code takes off the fee, in taka. It counts for every code that has no amount of its own. Each person can use one code, for one contest. " +
        (usual ? "" : "It is 0 now, so codes only count people.")),
      app.form(C.ui.field("amount", "Taka off with a code", { type: "number", min: 0, value: usual }), "Save discount",
        function (d) { return app.store.setDiscount(d.amount); }, "Discount saved"));
  }

  function row(app, a, at) {
    var h = C.ui.h, club = a.kind === "club";
    var toggle = function (key) { at[key] = at[key] === a.code ? null : a.code; app.render(); };
    var who = (club ? "Club, president " + a.name : "Ambassador") + ", " + a.id + ", " + a.university + ", " +
      C.text.localPhone(a.phone);
    var limited = a.limit !== null;
    return h("div", { class: "code-row", "data-code": a.code },
      h("div", { class: "code-main" },
        h("div", { class: "code-name" }, a.code),
        h("div", { class: "code-who" }, h("b", null, club ? a.club : a.name), h("div", { class: "hint" }, who),
          a.active ? null : h("span", { class: "status rejected" }, "Switched off")),
        h("div", { class: "code-used" },
          h("b", null, limited ? C.views.counter(a.used, a.limit) + " used" : a.used + " used, no limit"),
          limited ? h("meter", { min: 0, max: Math.max(a.limit, 1), value: Math.min(a.used, a.limit), "aria-label": "Places used" }) : null,
          h("div", { class: "hint" }, C.ui.money(a.discount === null || a.discount === undefined ? app.store.usualDiscount() : a.discount) + " off, " + a.confirmed + " with confirmed payment")),
        h("div", { class: "row" },
          C.ui.button(at.open === a.code ? "Hide list" : "Show list", function () { toggle("open"); }, "quiet small"),
          C.ui.button("Edit", function () { toggle("editing"); }, "quiet small"))),
      at.editing === a.code ? editor(app, a) : null,
      at.open === a.code ? lines(app, a) : null);
  }

  // The section: the applications while there is a call to look after, its page and photo form, and the codes.
  C.views.organiserAmbassadors = function (app) {
    var h = C.ui.h, at = C.views.organiserState(app).codes, state = app.store.callState();
    var d = app.store.callAdmin();
    if (!state && !d) return C.views.ambassadors(app);
    var part = at.part || (state === "open" || state === "review" ? "apply" : "codes");
    var many = d && d.list.length;
    return h("div", { class: "stack" },
      C.ui.chips([["apply", "Applications" + (many ? " (" + many + ")" : "")], ["page", "Page and photo form"], ["codes", "Codes"]], part, function (v) { at.part = v; app.render(); }),
      part === "apply" ? C.ui.safe("applications", function () { return C.views.applications(app); })
        : part === "page" ? C.ui.safe("ambassador page", function () { return C.views.callSettings(app); }) : C.ui.safe("codes", function () { return C.views.ambassadors(app); }));
  };

  C.views.ambassadors = function (app) {
    var h = C.ui.h, at = C.views.organiserState(app).codes, list = app.store.ambassadorList();
    if (!list) return h("section", { class: "sheet" }, h("h2", null, "Ambassadors and clubs"),
      h("p", { class: "hint" }, "To use this, run database/8-ambassadors.sql and then database/9-clubs.sql in Supabase."));
    var shown = list.filter(function (a) { return at.kind === "all" || a.kind === at.kind; });
    return h("div", { class: "stack" }, discountBox(app), h("section", { class: "sheet" },
      h("div", { class: "sheet-head" }, h("h2", null, "Ambassadors and clubs"),
        h("div", { class: "row" },
          C.ui.button(at.adding ? "Cancel" : "Add a code", function () { at.adding = !at.adding; app.render(); }, "small"),
          C.ui.button("Download list (all codes)", function () { download(app, ""); }, "quiet small"))),
      h("p", { class: "hint" }, "The discount comes off when someone registers. A place is taken then, and given back if the payment is rejected."),
      at.adding ? addForm(app, at) : null,
      C.ui.chips([["all", "All"], ["amb", "Ambassadors"], ["club", "Clubs"]], at.kind,
        function (v) { at.kind = v; app.render(); }),
      shown.length ? shown.map(function (a) { return row(app, a, at); }) : h("p", { class: "hint" }, "No codes yet.")));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
