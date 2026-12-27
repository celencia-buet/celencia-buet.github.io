// Organiser, "Settings": notices, downloads, T-shirt sizes, new universities, who has access, history, errors and the backup.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function downloads(app) {
    var h = C.ui.h;
    return h("section", { class: "sheet" }, h("h2", null, "Downloads"),
      h("div", { class: "row" },
        C.ui.button("Download participants (CSV)", function () {
          C.views.downloadCsv(app, "celencia-participants.csv", function () { return app.store.csv(); });
        }),
        C.ui.button("Download code list (CSV)", function () {
          C.views.downloadCsv(app, "celencia-codes.csv", function () { return app.store.toCsv(app.store.codeRows()); });
        }, "quiet")),
      app.live ? null : h("div", { class: "row" },
        C.ui.button("Reload sample data", function () { app.resetData(C.sampleState(app.config), "Sample data loaded"); }, "quiet small"),
        C.ui.button("Start empty", function () { app.resetData(C.emptyState(), "All demo data cleared"); }, "quiet small")));
  }

  function tshirts(app) {
    var h = C.ui.h;
    return h("section", { class: "sheet" }, h("h2", null, "T-shirts"),
      C.ui.table(["Size", "Confirmed", "If pending clear"],
        app.store.stats().sizes.map(function (x) { return [x.size, x.confirmed, x.expected]; })));
  }

  // Teams with fewer people joined than their contest needs. Opened from Home, "Waiting for you".
  function smallTeams(app) {
    var h = C.ui.h, list = app.store.smallTeams();
    return h("section", { class: "sheet" }, h("h2", null, "Teams not complete"),
      h("p", { class: "hint" }, "Fewer people have joined than the contest needs. Ask the leader, or add someone under Manage."),
      list.length ? list.map(function (r) {
        var seg = app.store.segment(r.segmentId), leader = app.store.user(r.leaderId);
        return h("div", { class: "code-line", "data-team": r.id },
          h("div", null, h("strong", null, r.teamName), h("p", { class: "hint" }, seg.name)),
          h("div", null, leader.name + " ", h("span", { class: "idchip" }, leader.id), h("p", { class: "hint" }, C.text.localPhone(leader.phone))),
          h("div", null, app.store.joinedCount(r) + " of at least " + seg.minMembers + " joined"),
          C.ui.button("Manage", function () { app.go("#/manage/entry/" + r.id); }, "quiet small"));
      }) : h("p", { class: "hint" }, "Every team is complete."));
  }

  // The address and key of the script in Google. The key goes in and is never shown again.
  function driveBox(app) {
    var h = C.ui.h, store = app.store, url = store.driveUrl(), said = h("p", { role: "status" });
    if (store.state.noFiles) return h("section", { class: "sheet" }, h("h2", null, "Google Drive"), h("p", null, "Run database/23-files.sql in Supabase first."));
    var check = C.ui.button("Check the connection", function () {
      check.disabled = true;
      said.className = "hint";
      said.textContent = "Asking your Drive...";
      store.checkDrive().then(function (res) {
        check.disabled = false;
        said.className = res.ok ? "code-ok" : "error";
        said.textContent = res.ok ? "It works. Files people send reach your Drive." : Object.values(res.errors)[0];
      });
    }, "quiet");
    return h("section", { class: "sheet formbox" }, h("h2", null, "Google Drive"),
      h("p", { class: "hint" }, "Files go to the folder CELENCIA 2.0 files, with a folder inside for each contest and one for ambassador photos. The steps are in drive-upload/README.md on your computer."),
      app.form([C.ui.field("url", "Web app URL", { value: url, placeholder: "https://script.google.com/macros/s/.../exec", autocomplete: "off" }),
        C.ui.field("key", url ? "KEY (leave empty to keep the one saved)" : "KEY, from the setup log", { type: "password", autocomplete: "new-password" })],
        "Save", function (d) { return store.setDrive(d.url, d.key); }, "Saved. Now check the connection."),
      url ? h("div", { class: "row over" }, check) : null, said);
  }

  // The hard deadline, and every contest's own next to it.
  function deadlines(app) {
    var h = C.ui.h, store = app.store, field = C.ui.field("day", "Hard deadline", { type: "date", value: store.finalDay() });
    return h("div", { class: "stack" }, h("section", { class: "sheet formbox" }, h("h2", null, "Hard deadline"),
      h("p", { class: "hint" }, "One date for the whole event. Between a contest's own deadline and this one, people can ask you for a change, and you decide. Visitors do not see this date. Only someone with a rejected payment does, because they must send it again by then. After it, the site says “Changes are closed”. You can still change an entry, after a warning."),
      app.form(field, "Save", function (d) { return store.setFinalDay(d.day); }, "Hard deadline saved")),
      h("section", { class: "sheet" }, h("h2", null, "Each contest"),
        h("p", { class: "hint" }, "The last day to sign up, change the team and change answers."),
        app.config.segments.map(function (s) {
          return h("div", { class: "setrow" }, h("div", null, h("b", null, s.name), h("small", null, s.tba && !s.closes ? "TBA, no date yet" : "End of " + C.text.date(store.deadline(s.id)) + (store.deadlineOver(s.id) ? ", over" : ""))),
            C.ui.button("Change", function () { app.tab("contests", s.id + "/edit"); }, "quiet small"));
        })));
  }

  // One card on the first screen of this section.
  function card(key, title, text, button) {
    var h = C.ui.h;
    return h("section", { class: "sheet menu-card", "data-menu": key }, h("h2", null, title), h("p", { class: "hint" }, text), button);
  }

  function menu(app) {
    var h = C.ui.h, waiting = app.store.newUniversities().length;
    var open = function (part, label, cls) {
      return C.ui.button(label, function () { app.tab("more", part); }, cls);
    };
    var review = open("universities", "Review", "quiet");
    review.disabled = !waiting;
    return h("div", { class: "menus" },
      card("notices", "Notices", "Write a notice, or remove an old one. An important one is a yellow banner on every page.", open("notices", "Write a notice")),
      card("deadlines", "Deadlines", app.store.finalDay() ? "Hard deadline: " + C.text.date(app.store.finalDay()) + ". Each contest has its own before it." : "Not set yet.", open("deadlines", "Change", "quiet")),
      card("lists", "Lists and downloads", "Make a list for another organiser, participants CSV, who used which code, T-shirt sizes.",
        open("lists", "Make a list", "quiet")),
      card("universities", "New universities" + (waiting ? " (" + waiting + ")" : ""),
        waiting ? "Add to the list or merge with an existing one." : "Nothing waiting. Names typed under Not listed appear here.",
        review),
      app.live ? card("drive", "Google Drive", app.store.state.noFiles ? "Run database/23-files.sql in Supabase to switch this on."
        : app.store.driveUrl() ? "Connected. Files people send go to your Drive." : "Not connected. Nobody can send a file until it is.",
        open("drive", app.store.driveUrl() ? "Check or change" : "Connect", "quiet")) : null,
      app.live ? card("access", "Who has access", "You (admin), payment checkers, station volunteers and the help desk.",
        open("access", "Manage access", "quiet")) : null,
      app.live ? card("history", "History", "Who changed what, and when: payments, profiles, teams and the site.", open("history", "See history", "quiet")) : null,
      app.live ? card("errors", "Errors" + (app.store.state.newErrors ? " (" + app.store.state.newErrors + ")" : ""), "What broke, on which page, and who hit it.",
        open("errors", "See errors", "quiet")) : null,
      C.ui.safe("backup", function () { return C.views.backupCard(app); }));
  }

  // The first screen is cards. All but Backup open their own part, with its own address, so "back" works; Backup downloads.
  C.views.organiserLists = function (app) {
    var h = C.ui.h, open = app.session.sub;
    var part = function (name, build) { return C.ui.safe(name, function () { return build(app); }); };
    var parts = {
      lists: function () {
        return [part("list maker", C.views.exportList),
          h("div", { class: "grid2" }, part("downloads", downloads), part("T-shirt", tshirts))];
      },
      universities: function () { return [part("new universities", C.views.newUniversities)]; },
      notices: function () { return [part("notices", C.views.organiserNotices)]; },
      deadlines: function () { return [part("deadlines", deadlines)]; },
      teams: function () { return [part("teams", smallTeams)]; },
      drive: app.live ? function () { return [part("Google Drive", driveBox)]; } : null,
      access: app.live ? function () { return [part("access list", C.views.staff)]; } : null,
      history: app.live ? function () { return [part("history", C.views.historyPage)]; } : null,
      errors: app.live ? function () { return [part("errors", C.views.errorsPage)]; } : null
    };
    if (!parts[open]) return menu(app);
    return h("div", { class: "stack" },
      C.ui.button(open === "teams" || open === "errors" ? "Back" : "Back to Settings", function () { app.back("#/organiser/more"); }, "quiet small"),
      parts[open]());
  };
})(globalThis.Celenica = globalThis.Celenica || {});
