// Volunteers, for the people themselves: the page with the form (#/volunteer, reached from a notice) and the card on My pass.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var h = C.ui.h;

  function eventName(v) { return (v.events.find(function (e) { return e.id === v.mine.event; }) || { name: "" }).name; }

  // From config.js, by the event's name: { short, text } or null.
  function warning(app, name) { return ((app.config.site || {}).volunteerWarnings || {})[name] || null; }
  function warnBox(w, hidden) { return w ? h("p", { class: "volwarn", role: "status", hidden: !!hidden }, h("b", null, "Please note: "), w.text) : null; }

  // The card on My pass. Nothing for someone who has not applied.
  C.views.volunteerCard = function (app) {
    var v = app.session.me ? app.store.volunteer(app.session.me) : null, m = v && v.mine;
    if (!m) return null;
    var ready = m.selected && /^https:\/\//.test(m.link || "");
    return h("section", { class: "volcard" },
      h("div", { class: "band" }, h("h2", null, "Volunteer"), h("span", { class: "status " + (m.selected ? "verified" : "pending") }, m.selected ? "Selected" : "Applied")),
      h("div", { class: "ev" },
        h("div", null, h("b", null, eventName(v)), h("small", null, !m.selected ? "Your group link will show here if you are selected."
          : ready ? "Join your group. Everything else is shared there." : "You are selected. Your group link will show here soon.")),
        ready ? h("a", { class: "button", href: m.link, target: "_blank", rel: "noopener" }, /^https:\/\/[^/]*(facebook|fb)\./i.test(m.link) ? "Join the Facebook group" : "Join the Messenger group") : null),
      warnBox(warning(app, eventName(v))), m.selected ? details(app) : null);
  };

  // What a selected volunteer has not given yet: ["section", "Facebook link"], or fewer.
  C.views.volunteerGaps = function (app) {
    var v = app.session.me ? app.store.volunteer(app.session.me) : null, m = v && v.mine;
    if (!m || !m.selected) return [];
    return [!m.section && C.isBuetCivil(app.store.user(app.session.me)) ? "section" : "", m.facebook ? "" : "Facebook link"].filter(Boolean);
  };

  // On the card of a selected volunteer: asks for what the organisers do not have yet. Nothing once it is all there.
  function details(app) {
    var field = C.ui.field, parts = [], gaps = C.views.volunteerGaps(app);
    if (gaps.indexOf("section") >= 0) parts.push(field("section", "Section", {}, C.volSections));
    if (gaps.indexOf("Facebook link") >= 0) parts.push(field("facebook", "Facebook profile link", { inputmode: "url", placeholder: "facebook.com/your.name", maxlength: 300, autocomplete: "off" }));
    if (!parts.length) return null;
    return h("div", { class: "volinfo", id: "volinfo" }, h("b", null, "Help us reach you"), h("p", { class: "hint" }, "You are already in the team. This helps your team leaders find you."),
      app.form(parts, "Save", function (d) { return app.store.volunteerDetails(app.session.me, d); }, "Saved, thank you"));
  }

  function form(app, u, v) {
    var a = v.mine || {}, field = C.ui.field, notes = [];   // notes: shows or hides each warning
    var own = C.volBatchOf(u.studentId);   // from the student ID
    return [h("p", { class: "hint" }, "Applying as ", h("b", null, u.name), ", " + u.id + ", student ID " + u.studentId),
      app.form([
        h("div", { class: "pair" }, field("batch", "Batch", { value: a.batch || own }, C.volBatches), field("section", "Section", a.section ? { value: a.section } : {}, C.volSections)),
        field("facebook", "Facebook profile link", Object.assign(a.facebook ? { value: a.facebook } : {}, { inputmode: "url", placeholder: "facebook.com/your.name", maxlength: 300 })),
        h("fieldset", { class: "wants" }, h("legend", null, "Event you are interested in"),
          h("ol", { class: "volrules" },
            h("li", null, "If you worked in a Celencia event last year, we highly recommend joining the same event this year."),
            h("li", null, "If you plan to take part in an event yourself, please avoid choosing it here.")),
          h("p", { class: "hint" }, "Choose one."),
          h("div", { class: "opts", onchange: function () { notes.forEach(function (f) { f(); }); } }, v.events.map(function (e) {
            var box = h("input", { type: "radio", name: "event", value: e.id });
            box.checked = a.event === e.id;
            var w = warning(app, e.name), note = warnBox(w, !box.checked);
            if (note) notes.push(function () { note.hidden = !box.checked; });
            return [h("label", null, box, h("span", null, e.name, w ? h("small", null, w.short) : null)), note];
          })),
          h("p", { class: "error", "data-for": "event" }))
      ], v.mine ? "Save changes" : "Apply", function (d) {
        return C.then(app.store.applyVolunteer(app.session.me, d), function (res) { if (res.ok) app.session.editingVol = false; return res; });
      }, v.mine ? "Application changed" : "Your application is in"),
      v.mine ? C.ui.button("Cancel", function () { app.session.editingVol = false; app.render(); }, "quiet small") : null];
  }

  function side(app, open) {
    var s = app.session, u = s.me ? app.store.user(s.me) : null, v = u ? app.store.volunteer(s.me) : null, m = v && v.mine;
    if (m && !(open && s.editingVol && !m.selected)) return [h("h2", null, m.selected ? "You are selected" : "Your application is in"),
      h("p", { class: "fine" }, m.selected ? "Your group is on My pass." : "If you are selected, your Messenger group link will show on My pass."),
      h("dl", { class: "facts" }, [["Event", eventName(v)], ["Batch", m.batch], ["Section", m.section], ["Facebook", m.facebook.replace(/^https:\/\/(www\.)?/, "")]]
        .filter(function (f) { return f[1]; })   // someone added by the admin has only the event
        .map(function (f) { return [h("dt", null, f[0]), h("dd", null, f[1])]; })),
      warnBox(warning(app, eventName(v))),
      h("div", { class: "row" }, C.ui.button("Open my pass", function () { app.go("#/pass"); }),
        open && !m.selected ? C.ui.button("Change my answers", function () { s.editingVol = true; app.render(); }, "quiet") : null)];
    if (!open) return [h("h2", null, "Applications are closed"), h("p", null, "Thank you to everyone who applied.")];
    if (!u) return [h("h2", null, s.newEmail ? "Make your ID first" : "Sign in first"),
      h("p", null, (s.newEmail ? "Make" : "Sign in with Google and make") + " your Celencia ID. Choose BUET as your university and type your BUET student ID. Then you come back here."),
      C.ui.button(s.newEmail ? "Make my ID" : "Sign in to apply", function () { s.next = "#/volunteer"; app.go(s.newEmail ? "#/pass" : "#/signin"); })];
    if (!C.isBuetCivil(u)) return [h("h2", null, "Only for BUET Civil students"),
      h("p", null, (/BUET\)?$/.test(u.university) ? "Your student ID is " + u.studentId + ", which is not a BUET Civil Engineering ID like 2104018 or 202104018."
        : "Your profile says you are from " + u.university + ".") + " You can still join the contests with your Celencia ID."),
      h("p", null, "Typed it wrong? You can correct it yourself."),
      C.ui.button("Edit my student ID", function () { C.views.editProfile(app, "#/volunteer"); }),
      C.views.helpNote(app)];
    if (!v) return [h("p", null, "The form could not load. Reload the page.")];
    return form(app, u, v);
  }

  // Screen: #/volunteer
  C.views.volunteer = function (app) {
    var open = app.store.volunteersOpen();
    return h("div", { class: "stack page" },
      h("div", null, C.ui.button("All notices", function () { app.back("#/notices"); }, "quiet small")),
      h("section", { class: "sheet callform" },
        h("div", { class: "sheet-head" }, h("h1", null, "Volunteers wanted"), h("span", { class: "status " + (open ? "verified" : "tba") }, open ? "Open" : "Closed")),
        C.ui.safe("volunteer form", function () { return h("div", null, side(app, open)); })));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
