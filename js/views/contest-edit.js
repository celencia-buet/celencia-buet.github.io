// Admin, a contest, "Details and form": its text, team size, fee and sign-up questions, with a live preview.
// And the switch for what an ambassador or club code does.
(function (C) {
  "use strict";
  C.views = C.views || {};
  function people(n) { return n + (n === 1 ? " person" : " people"); }
  function entries(n) { return n + (n === 1 ? " entry" : " entries"); }

  function read(seg) {
    return { name: seg.name, date: seg.date || "", venue: seg.venue || "", about: seg.about || "", closes: seg.closes || "", rules: (seg.rules || []).join("\n"),
      type: seg.type, maxMembers: seg.type === "team" ? String(seg.maxMembers) : "3", fee: seg.fee ? String(seg.fee) : "", seats: seg.seats ? String(seg.seats) : "",
      fields: (seg.fields || []).map(function (f) {
        return { id: f.id, label: f.label, required: !!f.required, list: !!f.options, file: !!f.file, options: (f.options || []).join("\n"), off: !!f.off, placeholder: f.placeholder || "" };
      }) };
  }

  C.views.contestEditor = function (app, seg) {
    var h = C.ui.h, store = app.store, org = C.views.organiserState(app), use = store.contestUse(seg.id);
    org.drafts = org.drafts || {};
    var saved = JSON.stringify(read(seg)), d = org.drafts[seg.id] || (org.drafts[seg.id] = JSON.parse(saved)), errors = {};
    var form = h("div", { class: "stack" }), look = h("div", { class: "ce-look" }), bar = h("div", { class: "ce-bar" }), box = h("div", { class: "ce" });
    function changed() { return JSON.stringify(d) !== saved; }
    function touch() { preview(); foot(); }

    // One input tied to one value of the draft.
    function input(obj, key, label, attrs, help, err) {
      var wrap = C.ui.field(err || key, label, Object.assign({ value: obj[key], autocomplete: "off" }, attrs)), el = wrap.querySelector("input,textarea"), p = wrap.querySelector(".error");
      el.value = obj[key];
      el.addEventListener("input", function () { obj[key] = el.value; p.textContent = ""; el.removeAttribute("aria-invalid"); touch(); });
      if (errors[err || key]) { p.textContent = errors[err || key]; el.setAttribute("aria-invalid", "true"); }
      if (help) p.before(h("p", { class: "hint" }, help));
      return wrap;
    }

    function basics() {
      return h("section", { class: "sheet formbox" }, h("h2", null, "What visitors read"),
        input(d, "name", "Name", { maxlength: 80 }),
        h("div", { class: "ce-two" }, input(d, "date", "Date and time", { maxlength: 120 }), input(d, "venue", "Place", { maxlength: 120 })),
        input(d, "about", "About", { rows: 2, maxlength: 600 }),
        input(d, "rules", "Rules", { rows: 4 }, "One rule on each line."));
    }
    function entry() {
      var locked = use.entries > 0;
      var kinds = locked ? h("p", { class: "ce-lock" }, h("b", null, d.type === "team" ? "Team" : "Solo"), ". Locked, because people have registered.")
        : C.ui.chips([["solo", "Solo"], ["team", "Team"]], d.type, function (v) { d.type = v; draw(); });
      return h("section", { class: "sheet formbox" }, h("h2", null, "Who can enter, and the fee"),
        h("p", { class: "ce-label" }, "Solo or team"), kinds,
        h("div", { class: "ce-three" },
          d.type === "team" ? input(d, "maxMembers", "Most people in a team", { inputmode: "numeric" }) : null,
          input(d, "fee", d.type === "team" ? "Fee for a team, ৳" : "Fee, ৳", { inputmode: "numeric", placeholder: "Not decided" }),
          input(d, "seats", d.type === "team" ? "Team limit" : "Seat limit", { inputmode: "numeric", placeholder: "No limit" })),
        input(d, "closes", "Deadline of this contest", { type: "date", max: store.finalDay() }, "The last day, up to 11:59 PM, to sign up, invite, join, leave and change answers. After it, people have to ask you, up to the hard deadline" + (store.finalDay() ? ", " + C.text.date(store.finalDay()) : "") + "."));
    }

    function question(f, i) {
      var n = use.answers[f.id] || 0;
      var move = function (by) { d.fields.splice(i + by, 0, d.fields.splice(i, 1)[0]); draw(); };
      if (f.off) return h("div", { class: "ce-q off" }, h("div", { class: "ce-qh" }, h("b", null, f.label), C.ui.button("Ask again", function () { f.off = false; draw(); }, "quiet small")),
        h("p", { class: "hint" }, "Not asked any more. " + (n === 1 ? "1 answer is" : n + " answers are") + " kept, and stay in your lists."));
      var up = C.ui.button("↑", function () { move(-1); }, "quiet small"), down = C.ui.button("↓", function () { move(1); }, "quiet small");
      up.disabled = !i; down.disabled = i === d.fields.length - 1;
      up.setAttribute("aria-label", "Move question " + (i + 1) + " up"); down.setAttribute("aria-label", "Move question " + (i + 1) + " down");
      var must = h("input", { type: "checkbox", checked: f.required, onchange: function () { f.required = must.checked; touch(); } });
      return h("div", { class: "ce-q" },
        h("div", { class: "ce-qh" }, h("b", null, "Question " + (i + 1)), h("div", { class: "row" }, up, down,
          C.ui.button(n ? "Stop asking" : "Remove", function () { if (n) f.off = true; else d.fields.splice(i, 1); draw(); }, "quiet small danger"))),
        input(f, "label", "Question", { placeholder: "Poster title", maxlength: 150 }, null, "q" + i),
        h("p", { class: "ce-label" }, "They answer by"),
        C.ui.chips([["text", "Typing"], ["list", "Choosing from a list"], ["file", "Sending a file"]].filter(function (k) { return !n || (k[0] === "file") === f.file; }), f.file ? "file" : f.list ? "list" : "text", function (v) { f.list = v === "list"; f.file = v === "file"; draw(); }),
        f.file ? h("p", { class: "ce-lock" }, "PDF, JPG or PNG, up to 30 MB. It goes to your Drive, in the folder ", h("b", null, seg.name), ".", store.driveUrl() ? "" : " Your Drive is not connected yet: Settings, Google Drive.") : null,
        f.file ? input(f, "placeholder", "Note under the question (optional)", { placeholder: "A1 poster as one PDF", maxlength: 100 }, null, "n" + i) : null,
        f.list ? input(f, "options", "Choices", { rows: Math.max(3, f.options.split("\n").length) }, "One choice on each line.", "o" + i) : null,
        h("label", { class: "ce-must" }, must, "They must answer this"),
        n ? h("p", { class: "hint" }, people(n) + (n === 1 ? " has" : " have") + " answered this.") : null);
    }
    function questions() {
      return h("section", { class: "sheet formbox" }, h("h2", null, "Sign-up questions"),
        h("p", { class: "hint" }, "Name, phone, university, student ID and T-shirt size are already on everyone's CEL ID. Ask only what this contest needs."),
        d.fields.map(question),
        C.ui.button("Add a question", function () {
          var n = 1, taken = function (x) { return x.id === "q" + n; };
          while (d.fields.some(taken) || use.answers["q" + n]) n++;
          d.fields.push({ id: "q" + n, label: "", required: true, list: false, options: "", off: false, file: false, placeholder: "" });
          draw();
          var all = form.querySelectorAll(".ce-q input:not([type=checkbox])");
          if (all.length) all[all.length - 1].focus();
        }, "quiet ce-add"));
    }

    function preview() {
      var rules = d.rules.split("\n").filter(function (x) { return x.trim(); }), team = d.type === "team", fee = Number(d.fee) || 0;
      var meta = (team ? "Team of up to " + (d.maxMembers || "?") : "Solo") + ", " + (fee ? C.ui.money(fee) : "fee not set");
      var asked = d.fields.filter(function (f) { return !f.off && f.label.trim(); }).map(function (f) {
        return { id: f.id, label: f.label, required: f.required, placeholder: f.placeholder, file: f.file, options: f.list ? f.options.split("\n").filter(function (x) { return x.trim(); }) : null };
      });
      var facts = [["When", d.date], ["Where", d.venue], ["Entry", meta], ["Deadline", d.closes ? "End of " + C.text.date(d.closes) : ""], ["Seats", d.seats ? d.seats + " in all" : ""]].filter(function (x) { return x[1]; });
      look.replaceChildren(h("p", { class: "ce-label" }, seg.tba ? "Preview, once it is no longer TBA" : "Preview, what people will see"),
        h("section", { class: "sheet" }, h("h2", null, d.name || "No name"), d.about ? h("p", null, d.about) : null,
          h("dl", { class: "facts" }, facts.map(function (x) { return [h("dt", null, x[0]), h("dd", null, x[1])]; })),
          rules.length ? [h("h3", null, "Rules"), h("ul", null, rules.map(function (r) { return h("li", null, r); }))] : null),
        h("section", { class: "sheet", inert: true }, h("h2", null, "Register"),
          team ? C.ui.field("p1", "Team name") : null, C.views.infoFields({ fields: asked }),
          team ? h("p", { class: "hint" }, "Then " + Math.max(0, (Number(d.maxMembers) || 1) - 1) + " boxes for teammates' IDs, and the code box.") : h("p", { class: "hint" }, asked.length ? "Then the code box and the payment." : "No extra questions. Only the code box and the payment.")));
    }

    // What a save does to people who are already in.
    function effects() {
      if (!use.entries) return [];
      var out = [], before = JSON.parse(saved), was = {};
      before.fields.forEach(function (f) { was[f.id] = f; });
      if (Number(d.fee) !== Number(before.fee)) out.push("The new fee, " + C.ui.money(d.fee) + ", is for new people only. The " + entries(use.entries) + " already in stay at what they were asked to pay.");
      d.fields.forEach(function (f) {
        if (!was[f.id]) out.push("“" + f.label + "” is new. The " + entries(use.entries) + " already in will have no answer until they add it under Edit answers.");
        else if (f.off && !was[f.id].off) out.push("“" + f.label + "” will not be asked any more. Answers already given are kept.");
        else if (f.label !== was[f.id].label) out.push("The words of a question change to “" + f.label + "”. Old answers stay under it.");
      });
      if (d.closes !== before.closes && d.closes) out.push("The deadline moves to " + C.text.date(d.closes) + ". " + (d.closes < before.closes ? "People have less time than they were told, so post a notice." : "Teams, answers and files not confirmed yet can change until then."));
      if (d.date !== before.date || d.venue !== before.venue) out.push("The time or place changes. Nobody is messaged, so post a notice too.");
      return out;
    }
    function save(ready, sure) {
      var list = effects();
      if (list.length && !sure) {
        bar.replaceChildren(h("div", { class: "ce-sure", role: "alertdialog", "aria-label": "Before you save" }, h("h3", null, entries(use.entries) + " already in this contest"),
          h("ul", null, list.map(function (x) { return h("li", null, x); })),
          h("div", { class: "row" }, C.ui.button("Save anyway", function () { save(ready, true); }), C.ui.button("Keep editing", foot, "quiet"))));
        return;
      }
      bar.querySelectorAll("button").forEach(function (b) { b.disabled = true; });   // no double saves while the server answers
      C.then(store.saveContest(seg.id, d, ready), function (res) {
        if (!res.ok) {
          errors = res.errors;
          var form0 = errors.form || errors.type;
          draw();
          var bad = form.querySelector("[aria-invalid=true]");
          if (bad) { bad.scrollIntoView({ block: "center" }); bad.focus({ preventScroll: true }); }
          return C.ui.toast(form0 || "Not saved. Check the parts marked in red.");
        }
        delete org.drafts[seg.id];
        C.ui.toast(ready ? "Saved. It is no longer TBA." : "Saved");
        if (ready) app.tab("contests", seg.id); else app.render();
      });
    }
    function foot() {
      var dirty = changed(), main = C.ui.button(seg.tba ? "Save, keep TBA" : "Save changes", function () { save(false); }, seg.tba ? "quiet" : "");
      main.disabled = !dirty;
      bar.replaceChildren(h("div", { class: "row" }, seg.tba ? C.ui.button("Save and take off TBA", function () { save(true); }) : null, main,
        dirty ? C.ui.button("Undo changes", function () { delete org.drafts[seg.id]; app.render(); }, "quiet") : null,
        h("span", { class: "hint" }, dirty ? "Not saved yet." : seg.tba ? "Visitors see only the name, time and place while it is TBA." : "Everything is saved.")));
    }
    function draw() {
      form.replaceChildren(basics(), entry(), questions());
      touch();
      errors = {};
    }
    var tabs = h("div", { class: "ce-tabs" });
    function side(v) { box.classList.toggle("looking", v === "look"); tabs.replaceChildren(C.ui.chips([["edit", "Edit"], ["look", "Preview"]], v, side)); }
    side("edit");
    draw();
    box.append(tabs, form, look, bar);
    return box;
  };

  // Admin, Ambassadors, Codes: the switch.
  C.views.codeModeBox = function (app) {
    var h = C.ui.h, store = app.store, org = C.views.organiserState(app), mode = org.codeMode || store.codeMode(), live = store.codeMode();
    if (store.state.noNumbers) return null;   // 20-payments.sql has not been run
    var used = store.state.regs.filter(function (r) { return r.hasToken; });
    var off = used.filter(function (r) { return r.payment.discount; }).length, later = used.length - off;
    var words = C.ui.field("text", "What people read after their code is accepted", { rows: 2, maxlength: 200 });
    words.querySelector("textarea").value = store.laterText();
    var pick = function (v, title, text) {
      return h("label", { class: "cm" + (mode === v ? " on" : "") }, h("input", { type: "radio", name: "codemode", value: v, checked: mode === v, onchange: function () { org.codeMode = v; app.render(); } }),
        h("span", null, h("b", null, title, live === v ? h("em", null, "In use") : null), h("small", null, text)));
    };
    return h("section", { class: "sheet formbox codemode" }, h("h2", null, "What does a code do?"),
      h("div", { class: "cms" },
        pick("now", "Money off now", "The fee drops at once. The place is held for 10 minutes while they pay."),
        pick("later", "Money back later", "They pay the full fee. The code is saved, and you decide who gets money back after the event. No timer, except in a contest with a seat limit.")),
      app.form(mode === "now" ? C.ui.field("amount", "Taka off with a code", { type: "number", min: 1, value: store.usualDiscount() || "" })
        : [words, h("p", { class: "hint" }, "No amount is shown anywhere. Change the words if you have not promised money back.")],
      live === mode ? "Save" : mode === "now" ? "Switch to money off now" : "Switch to money back later",
      function (d) {
        return C.then(store.setCodeMode(mode, d.amount, d.text), function (res) { if (res.ok) org.codeMode = null; return res; });
      },
      mode === "now" ? "Codes take money off now" : "Codes are only saved now"),
      used.length ? h("p", { class: "hint" }, "So far: " + people(off) + " had money off, " + people(later) + " paid in full and " + (later === 1 ? "is" : "are") + " on the money back list. " +
        (live === mode ? "" : "A switch counts for people who start to pay from now on. Nobody already in is changed.")) : null);
  };
})(globalThis.Celenica = globalThis.Celenica || {});
