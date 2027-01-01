// Organiser, "People", Volunteers: opening the form, the notice, and a page for each event with its Messenger group and its people.
// A volunteer manager sees the list and the group link of their own events, and can change nothing (volunteerManager at the end).
// Addresses: #/organiser/people/volunteers, and .../volunteers/<event number>.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var h = C.ui.h, LINK = "#/volunteer";

  function count(n, word) { return n + " " + word; }
  function picked(list) { return list.filter(function (v) { return v.selected; }).length; }

  // The form can be open with a notice on the front page, or for people with the link only.
  function noticesUp(app) { return app.store.notices().filter(function (n) { return n.body.indexOf(LINK) >= 0; }); }

  function takeDown(app, up) {
    return C.ui.confirmButton("Take down the notice", function () { app.run(app.store.removeNotice(up[0].id), "Notice removed"); });
  }

  function copyLink(box) {
    var byHand = function () { box.focus(); box.select(); C.ui.toast("Press and hold the link to copy it"); };
    try { navigator.clipboard.writeText(box.value).then(function () { C.ui.toast("Link copied"); }, byHand); } catch (e) { byHand(); }
  }

  function formBox(app, d, up) {
    if (!d.open) return up.length ? [h("p", null, "The form is closed, but its notice is still on the site. To open the form for people with the link only, take the notice down first."), takeDown(app, up)]
      : h("p", { class: "hint" }, "Open it any time. Nobody is told: it works only for people you send the link to, until you put up the notice.");
    var box = h("input", { id: "vol-link", readonly: true, value: C.siteLink(LINK), "aria-label": "Link to the form", onfocus: function () { box.select(); } });
    return [h("p", null, up.length ? "The notice is on the front page, so everyone can find the form." : "Link only: nothing on the site leads to the form. Send this link to the people you want."),
      h("div", { class: "vollink" }, box, C.ui.button("Copy link", function () { copyLink(box); })),
      h("p", { class: "hint" }, "Anyone who has the link can pass it on or use it again. They still need to be BUET Civil, batch 21 to 25, and you still select each person."),
      up.length ? takeDown(app, up) : C.ui.button("Put up the notice for everyone", function () {
        app.run(app.store.addNotice("Volunteers wanted for CELENCIA 2.0",
          "Help run one of our events. Only for BUET Civil students, batch 21 to 25.\n\n[Apply as a volunteer](" + C.siteLink(LINK) + ")", true), "Notice published");
      }, "quiet small")];
  }

  function download(app) {
    C.views.downloadCsv(app, "celencia-volunteers.csv", function () {
      var d = app.store.volunteerAdmin(), rows = [["Event", "Selected", "CEL ID", "Name", "Student ID", "Batch", "Section", "Phone", "Email", "Facebook"]];
      d.events.forEach(function (e) {
        d.list.forEach(function (v) {
          if (v.event === e.id) rows.push([e.name, v.selected ? "Yes" : "No", v.id, v.name, v.studentId, v.batch, v.section, C.text.localPhone(v.phone), v.email, v.facebook]);
        });
      });
      return app.store.toCsv(rows);
    });
  }

  function overview(app, d, manager) {
    var up = manager ? [] : noticesUp(app);
    return h("div", { class: "stack" },
      manager ? h("section", { class: "sheet" }, h("h2", null, "Volunteers"),
        h("p", null, count(d.list.length, "applied") + ", " + count(picked(d.list), "selected") + ". Open an event to see its people and group link."))
      : h("section", { class: "sheet" },
        h("div", { class: "sheet-head" }, h("h2", null, "Volunteers"), h("span", { class: "status " + (d.open ? "verified" : "tba") }, !d.open ? "Form closed" : up.length ? "Open to everyone" : "Open, link only")),
        h("p", null, count(d.list.length, "applied") + ", " + count(picked(d.list), "selected") + ". Open an event to add its group link and select people. Everyone selected gets a kit and a T-shirt."),
        h("div", { class: "volform" }, formBox(app, d, up)),
        h("div", { class: "row over" },
          C.ui.button(d.open ? "Close the form" : up.length ? "Open the form" : "Open for people with the link", function () { app.run(app.store.openVolunteers(!d.open), d.open ? "Form closed" : "Form opened"); }, d.open ? "quiet small" : ""),
          C.ui.button("See the page", function () { app.go(LINK); }, "quiet small"),
          d.list.length ? C.ui.button("Download list", function () { download(app); }, "quiet small") : null)),
      h("div", { class: "clist" }, d.events.map(function (e) {
        var list = d.list.filter(function (v) { return v.event === e.id; });
        return h("button", { type: "button", class: "crow", "data-event": e.id, onclick: function () { app.tab("people", "volunteers/" + e.id); } },
          h("span", { class: "cr-text" }, h("b", null, e.name), h("small", null, count(list.length, "applied") + ", " + count(picked(list), "selected"))),
          h("span", { class: "cr-side" }, h("span", { class: "status " + (e.link ? "verified" : "pending") }, e.link ? "Link added" : "No link yet"), h("i", { "aria-hidden": "true" }, "\u203A")));
      })));
  }

  // `look`: a manager, who can only look. `alone`: a manager with one event has no list to go back to.
  function eventPage(app, e, look, alone) {
    var store = app.store, org = C.views.organiserState(app);
    var at = org.vol && org.vol.event === e.id ? org.vol : (org.vol = { event: e.id, batch: "", page: 0 });
    var people = h("section", { class: "sheet" });

    function pick(list, on) {
      C.then(store.selectVolunteers(e.id, list.map(function (v) { return v.id; }), on), function (res) {
        C.ui.toast(res.ok ? (list.length > 1 ? list.length + " people" : list[0].name) + (on ? " selected" : " no longer selected") : Object.values(res.errors)[0]);
        if (res.ok) draw();
      });
    }
    function person(v) {
      var b = C.ui.button(v.selected ? "Selected" : "Select", function () { b.disabled = true; pick([v], !v.selected); }, v.selected ? "ok small" : "quiet small");
      b.setAttribute("aria-pressed", String(v.selected));
      b.setAttribute("aria-label", (v.selected ? "Selected: " : "Select ") + v.name);
      if (look) b = v.selected ? h("span", { class: "status verified" }, "Selected") : null;
      var facts = [v.batch ? "batch " + v.batch : "", v.section ? "section " + v.section : "", "student ID " + v.studentId].filter(Boolean).join(", ");
      return h("div", { class: "volrow" + (look ? " look" : ""), "data-volunteer": v.id },
        h("div", null, h("b", null, v.name), " ", h("span", { class: "idchip" }, v.id),
          h("p", { class: "hint" }, facts.charAt(0).toUpperCase() + facts.slice(1)), h("p", { class: "hint" }, C.text.localPhone(v.phone))),
        h("div", { class: "row" }, v.facebook ? h("a", { class: "button quiet small", href: v.facebook, target: "_blank", rel: "noopener" }, "Facebook") : null, b));
    }
    // Selecting redraws the people only, so the page does not jump and a half typed link stays.
    function draw() {
      var all = store.volunteerAdmin().list.filter(function (v) { return v.event === e.id; });
      var shown = all.filter(function (v) { return !at.batch || v.batch === at.batch; }), left = shown.filter(function (v) { return !v.selected; });
      var page = C.ui.paged(shown, at, draw);
      var batch = h("select", { name: "vol_batch", "aria-label": "Batch", onchange: function () { at.batch = batch.value; at.page = 0; draw(); } },
        h("option", { value: "" }, "All batches"), C.volBatches.map(function (b) { return h("option", { value: b }, "Batch " + b); }));
      batch.value = at.batch;
      people.replaceChildren(h("div", { class: "sheet-head" }, h("h2", null, "People"), all.length ? h("div", { class: "row volfilter" }, batch,
          left.length > 1 && !look ? C.ui.button("Select all below (" + left.length + ")", function () { pick(left, true); }, "quiet small") : null) : ""),
        h("p", { class: "hint", role: "status" }, count(all.length, "applied") + ", " + count(picked(all), "selected") + (picked(all) && !look ? ". Tap Selected to undo." : ".")),
        h("div", null, page.items.length ? page.items.map(person) : h("p", { class: "hint" }, all.length ? "Nobody from this batch." : "Nobody has applied for this event yet.")), page.nav || "");
    }
    draw();
    return h("div", { class: "stack" },
      h("div", { class: "volhead" }, alone ? null : C.ui.button("All events", function () { app.tab("people", "volunteers"); }, "quiet small"), h("h1", { class: "page-title" }, e.name)),
      look ? h("section", { class: "sheet" }, h("h2", null, "Messenger group"),
        h("p", null, e.link ? h("a", { class: "grouplink", href: e.link, target: "_blank", rel: "noopener" }, e.link) : "The admin has not added the group link yet."),
        h("p", { class: "hint" }, "The selected volunteers of this event see it on My pass. To change the link or who is selected, ask the admin."))
      : h("section", { class: "sheet formbox" }, h("h2", null, "Messenger group"),
        h("p", { class: "hint" }, "Only the selected volunteers of this event see it, on My pass. You can add or change it any time. Paste the group's invite link from Messenger."),
        app.form([C.ui.field("link", "Group link", { value: e.link || null, inputmode: "url", placeholder: "https://m.me/j/...", autocomplete: "off", maxlength: 300 })],
          "Save link", function (x) { return store.setGroup(e.id, x.link); }, "Group link saved")),
      people);
  }

  C.views.volunteersAdmin = function (app) {
    var d = app.store.volunteerAdmin(), id = Number(app.session.sub.split("/")[1]);
    if (!d) return h("section", { class: "sheet" }, h("h2", null, "Volunteers"), h("p", null, "Run database/25-volunteers.sql in Supabase first."));
    var event = d.events.find(function (e) { return e.id === id; });
    return event ? eventPage(app, event) : overview(app, d);
  };

  // The whole screen of a volunteer manager.
  C.views.volunteerManager = function (app) {
    var d = app.store.volunteerAdmin(), id = Number(app.session.sub.split("/")[1]);
    if (!d || !d.events.length) return h("section", { class: "sheet" }, h("h2", null, "Volunteers"), h("p", null, "No event is set for you yet. Ask the admin."));
    var alone = d.events.length === 1, event = alone ? d.events[0] : d.events.find(function (e) { return e.id === id; });
    return h("div", { class: "stack page organiser" }, event ? eventPage(app, event, true, alone) : overview(app, d, true),
      h("div", { class: "row" }, C.ui.button("Refresh", app.refresh, "quiet small")));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
