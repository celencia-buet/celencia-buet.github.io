// Registering for a contest, in two steps: the details are checked and a place is held, then the person pays before the
// time ends. Whoever pays later than that can still send the details, and is told if anything is left to pay.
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
          if (!d.hold) d.step = "details";
          return d;
        }
      } catch (e) { /* unreadable or blocked storage */ }
      return { values: {}, step: "details" };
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

    var draft = C.draft.get(app, seg), card = h("section", { class: "sheet signup" }), clock = null;
    function keep() { C.draft.set(app, seg, draft); }
    // Puts back what was typed, and saves every change.
    function remember(form) {
      Object.keys(draft.values).forEach(function (name) {
        var el = form.elements[name];
        if (!el) return;
        if (name === "paidTo") form.querySelectorAll("[name=paidTo]").forEach(function (x) { x.checked = x.value === draft.values.paidTo; });
        else el.value = draft.values[name];
      });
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
    function due() { return draft.hold.fee - draft.hold.discount; }
    function over() { return draft.hold.until <= Date.now(); }
    function go(step) { draft.step = step; keep(); show(true); }
    function show(focus) {
      clearInterval(clock);
      var body = draft.step === "late" ? late() : draft.step !== "pay" ? details() : over() ? timeOver() : pay();
      card.replaceChildren(h("h2", { tabindex: "-1" }, draft.step === "late" ? "Your payment details" : draft.step === "pay" && over() ? "Your time is over" : "Register"),
        draft.step === "late" || (draft.step === "pay" && over()) ? "" : steps(draft.step === "pay"), body);
      if (focus) { card.scrollIntoView({ block: "start" }); card.querySelector("h2").focus({ preventScroll: true }); }
    }

    // The box for a code, with a button to try it before going on.
    function codeBox() {
      var box = C.ui.field("refCode", "Ambassador or club code (optional)", { placeholder: "Only if you were given one", autocomplete: "off", maxlength: 20 });
      var input = box.querySelector("input"), error = box.querySelector(".error"), said = h("p", { class: "code-ok", role: "status", hidden: true });
      var button = C.ui.button("Check", function () {
        button.disabled = true;
        C.then(app.store.checkCode(me, seg.id, input.value), function (res) {
          button.disabled = false;
          error.textContent = res.ok ? "" : Object.values(res.errors)[0];
          said.hidden = !res.ok;
          if (!res.ok) return;
          var places = res.left === null || res.left === undefined ? "" : " " + res.left + (res.left === 1 ? " place" : " places") + " left.";
          said.textContent = res.discount ? "Code accepted. You pay " + C.ui.money(res.fee - res.discount) + " instead of " + C.ui.money(res.fee) + "." + places
            : "Code accepted." + places;
        });
      }, "quiet");
      input.addEventListener("input", function () { said.hidden = true; error.textContent = ""; });
      var row = h("div", { class: "coderow" }, button);
      box.insertBefore(row, input);
      row.prepend(input);
      box.append(said);
      return box;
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
      fields.push(codeBox(), h("p", { class: "hint" }, "Each person can use one code, for one contest."));
      var form = remember(C.ui.form(fields, "Continue to payment", function (d) {
        Object.assign(draft.values, d);
        keep();
        return C.then(app.store.holdRegistration(me, seg.id, entry()), function (res) {
          if (res.ok) draft.hold = res.hold;
          return res;
        });
      }, function () { go("pay"); }));
      return h("div", null, form, h("p", { class: "hint" }, "We check your details first. Then your place is held for " + C.HOLD_MINUTES + " minutes while you pay."));
    }

    // Sends everything. Used in time and late: the store knows which it was.
    function send(d) {
      Object.assign(draft.values, d);
      keep();
      return C.then(app.store.registerHeld(me, seg.id, entry(), d), function (res) {
        if (res.ok) { clearInterval(clock); C.draft.remove(app, seg); }
        return res;
      });
    }
    function rows() {
      return draft.hold.discount ? [["Registration fee", C.ui.money(draft.hold.fee)], ["Code " + draft.hold.code, "- " + C.ui.money(draft.hold.discount), "off"]] : [];
    }

    function timer() {
      var left = h("span", { class: "clock" }), bar = h("i"), box = h("div", { class: "timer", role: "timer" },
        h("div", { class: "line" }, h("span", null, h("b", null, draft.hold.discount ? "Your place and discount are held for you" : "Your place is held for you"), h("br"),
          h("small", null, "Pay and press Register before the time ends.")), left), h("div", { class: "track" }, bar));
      var tick = function () {
        var s = Math.ceil((draft.hold.until - Date.now()) / 1000);
        if (!card.isConnected && clock) return clearInterval(clock);
        if (s <= 0) return show(false);
        left.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
        bar.style.width = Math.min(100, s / C.HOLD_MINUTES / 0.6) + "%";
        box.classList.toggle("low", s <= 120);
      };
      tick();
      setTimeout(function () { if (card.isConnected && draft.step === "pay" && !over()) { clearInterval(clock); clock = setInterval(tick, 500); } });   // once it is on the page
      return box;
    }

    function pay() {
      var form = remember(app.form([
        h("p", { class: "fine", role: "status" }, "Your details are fine."), timer(),
        C.views.paymentFields(app, { amount: due(), rows: rows(), numbers: draft.hold.numbers, kept: true })
      ], "Register", send, "Registered. The organisers will check your payment."));
      return h("div", null, form, C.ui.button("Back to details", function () { go("details"); }, "quiet small back"));
    }

    function timeOver() {
      return h("div", null,
        h("p", { class: "joined-note" }, "The place went back so others can use it. Nothing you typed is lost."),
        h("h3", null, "Did you already send the " + C.ui.money(due()) + "?"),
        h("div", { class: "row over" }, C.ui.button("Yes, I have paid", function () { go("late"); }),
          C.ui.button("No, start again", function () { go("details"); }, "quiet")));
    }

    function late() {
      var form = remember(app.form([
        h("p", null, "Tell us about the " + C.ui.money(due()) + " you sent. Anything you already typed is still here."),
        C.views.paymentFields(app, { amount: due(), numbers: draft.hold.numbers, late: true })
      ], "Send for checking", send, "Payment details received"));
      return h("div", null, form, C.ui.button("I have not paid, start again", function () { go("details"); }, "quiet small back"));
    }

    show(false);
    return card;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
