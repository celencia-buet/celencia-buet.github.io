// Registering for a contest, in two steps: the details are checked first, then the person pays.
// What they type is kept on the device (C.draft), because they leave for the bKash app in between.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var HOUR = 3600 * 1000;

  // One unfinished registration per person and contest. Forgotten after a day, when registered, and when signing out.
  C.draft = {
    prefix: "celencia-draft-",
    key: function (app, seg) { return C.draft.prefix + app.session.me + "-" + seg.id; },
    get: function (app, seg) {
      try {
        var d = JSON.parse(localStorage.getItem(C.draft.key(app, seg)));
        if (d && Date.now() - d.at < 24 * HOUR) {
          // Seats and team names may have changed since, so check the details again after an hour.
          if (Date.now() - d.at > HOUR) d.checked = false;
          return d;
        }
      } catch (e) { /* unreadable or blocked storage */ }
      return { values: {}, checked: false };
    },
    set: function (app, seg, d) {
      d.at = Date.now();
      try { localStorage.setItem(C.draft.key(app, seg), JSON.stringify(d)); } catch (e) { /* storage blocked or full */ }
    },
    remove: function (app, seg) { try { localStorage.removeItem(C.draft.key(app, seg)); } catch (e) { /* storage blocked */ } },
    removeAll: function () {
      try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(C.draft.prefix) === 0) localStorage.removeItem(k); }); }
      catch (e) { /* storage blocked */ }
    }
  };

  // The database (or the demo rules) refuses too. This just says so before someone fills in the form.
  function closedReason(app, seg) {
    var now = new Date(), c = app.config;
    if (!app.store.isOpen(seg.id)) return "This contest is not open for registration.";
    if (c.opens && now < c.opens) return "Registration has not opened yet.";
    if (c.closes && now > c.closes) return "Registration is closed.";
    if (C.views.seatsLeft(seg) === 0) return "All seats for this contest are taken.";
    return null;
  }

  function steps(paying) {
    var h = C.ui.h;
    return h("ol", { class: "steps" },
      h("li", { class: "on", "aria-current": paying ? null : "step" }, "1. Details"),
      h("li", { class: paying ? "on" : "", "aria-current": paying ? "step" : null }, "2. Pay"));
  }

  C.views.signupCard = function (app, seg) {
    var h = C.ui.h, me = app.session.me, team = seg.type === "team";
    var closed = closedReason(app, seg);
    if (closed) return h("section", { class: "sheet" }, h("h2", null, "Register"), h("p", null, closed));

    var draft = C.draft.get(app, seg), card = h("section", { class: "sheet signup" });
    function keep() { C.draft.set(app, seg, draft); }
    // Puts back what was typed, and saves every change.
    function remember(form) {
      Object.keys(draft.values).forEach(function (name) { if (form.elements[name]) form.elements[name].value = draft.values[name]; });
      var save = function () { Object.assign(draft.values, Object.fromEntries(new FormData(form))); keep(); };
      form.addEventListener("input", save);
      form.addEventListener("change", save);
      return form;
    }
    function entry() {
      var v = draft.values, ids = [];
      for (var i = 1; i < seg.maxMembers; i++) ids.push(v["member" + i] || "");
      return { teamName: v.teamName, memberIds: ids, info: C.views.infoValues(seg, v), refCode: v.refCode || "" };
    }
    function show(focus) {
      card.replaceChildren(h("h2", { tabindex: "-1" }, "Register"), steps(draft.checked), draft.checked ? pay() : details());
      if (focus) { card.scrollIntoView({ block: "start" }); card.querySelector("h2").focus({ preventScroll: true }); }
    }

    function details() {
      var fields = [C.views.infoFields(seg)];
      if (team) {
        fields.unshift(h("p", { class: "hint" }, "The team leader registers and pays once for the team."), C.ui.field("teamName", "Team name"));
        for (var i = 1; i < seg.maxMembers; i++)
          fields.push(C.ui.field("member" + i, "Teammate " + i + " ID (optional)", { placeholder: "CEL-0004" }));
        fields.push(h("p", { class: "error", "data-for": "members" }));
      }
      // A code from an ambassador's link fills the box once, so a person who clears it is not given it again.
      var link = C.views.savedCode(app);
      if (link && draft.link !== link) { draft.link = link; draft.values.refCode = link; }
      fields.push(C.ui.field("refCode", "Ambassador or club code (optional)", { placeholder: "Only if you were given one", autocomplete: "off" }),
        h("p", { class: "hint" }, "With a valid code, part of this fee is paid back after the contest."));
      var form = remember(C.ui.form(fields, "Check and continue to pay", function (d) {
        Object.assign(draft.values, d);
        keep();
        return app.store.checkRegistration(me, seg.id, entry());
      }, function () { draft.checked = true; keep(); show(true); }));
      return h("div", null, form, h("p", { class: "hint" }, team
        ? "We check the seat, team name, IDs and code now, before you send any money."
        : "We check your details now, before you send any money."));
    }

    function pay() {
      var form = remember(app.form([
        h("p", { class: "fine", role: "status" }, "Your details are fine."),
        C.views.paymentFields(app, seg.fee, true)
      ], "Register", function (d) {
        Object.assign(draft.values, d);
        keep();
        var e = entry(), payment = Object.assign({ refCode: e.refCode }, d);
        return C.then(team ? app.store.registerTeam(me, seg.id, { teamName: e.teamName, memberIds: e.memberIds, payment: payment, info: e.info })
          : app.store.registerSolo(me, seg.id, payment, e.info), function (res) {
          if (res.ok) C.draft.remove(app, seg);
          return res;
        });
      }, "Registered. The organisers will check your payment."));
      return h("div", null, form, C.ui.button("Back to details", function () { draft.checked = false; keep(); show(true); }, "quiet small back"));
    }

    show(false);
    return card;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
