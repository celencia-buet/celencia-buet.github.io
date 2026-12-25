// Organiser, the "Test queue" part of a contest's page: set up the contest, give IDs, watch and change the queues, pause and correct results.
(function (C) {
  "use strict";
  C.views = C.views || {};

  C.views.organiserTruss = function (app) {
    var h = C.ui.h, store = app.store, T = C.truss, ask = C.views.ask;
    var s = app.session.truss || (app.session.truss = { data: null, pick: null, edit: null, preview: null, carry: null, pages: { page: 0 } });
    var painted = null;
    var root = h("div", { class: "stack truss-tab" }, h("section", { class: "sheet" }, h("p", null, "Loading...")));

    // `force` after the organiser's own change. Otherwise nothing is redrawn under their hands.
    function fetch(force) {
      ask(store.trussAdmin(), function (data) {
        s.data = data;
        var busy = s.edit !== null || (root.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName));
        if (force || (!busy && JSON.stringify(data) !== painted)) paint();
      }, function (e) {
        if (!s.data) root.replaceChildren(h("section", { class: "sheet" }, h("h2", null, "Truss contest"), h("p", null, C.views.trussProblem(e))));
      });
    }
    // Sends a change, says how it went, and shows what is there now.
    function send(result, message, after) {
      C.then(result, function (res) {
        C.ui.toast(res.ok ? (typeof message === "function" ? message(res) : message) : Object.values(res.errors)[0]);
        if (res.ok && after) after(res);
        fetch(true);
      });
    }
    var set = function (changes, message, after) { send(store.trussSet(changes), message, after); };

    function setting(name, state, control) {
      return h("div", { class: "setting" }, h("div", { class: "what" }, h("strong", null, name), h("div", { class: "hint" }, state)), control);
    }

    function choose(d) {
      var select = h("select", { "aria-label": "Truss contest" }, h("option", { value: "" }, "Choose"),
        d.contests.map(function (c) { return h("option", { value: c.id }, c.name); }));
      return h("section", { class: "sheet" }, h("h2", null, "Truss contest"),
        h("p", null, "Which contest is the truss one? Its confirmed teams get the truss IDs."),
        h("div", { class: "row" }, select, C.ui.button("Use this contest", function () {
          if (!select.value) return C.ui.toast("Choose a contest.");
          var id = select.value;
          set({ contest: id }, "Truss contest set", function () {
            // The site has to hear which contest it is before that contest's page can show the queues.
            var open = function () { app.tab("contests", id + "/day"); };
            if (app.live) app.store.refreshPublic().then(open, open); else open();
          });
        }, "small")));
    }

    function download() {
      ask(store.trussAdmin(), function (d) {
        var when = function (iso) { return iso ? C.views.clock(iso) : ""; };
        var rows = [["Truss", "Team", "University", "Members", "Station", "Weight g", "Load kg", "Deformation mm", "Received", "Tested"]]
          .concat(d.trusses.map(function (t) {
            return [T.code(t.number), t.team, t.university, t.members.join(", "), t.station, t.weight, t.kg, t.mm, when(t.received_at), when(t.tested_at)];
          }));
        var a = h("a", { href: URL.createObjectURL(new Blob(["\ufeff" + store.toCsv(rows)], { type: "text/csv;charset=utf-8" })), download: "celencia-trusses.csv" });
        a.click();
        URL.revokeObjectURL(a.href);
      }, function (e) { C.ui.toast(C.views.trussProblem(e)); });
    }

    function setUp(d, received) {
      var contest = d.contests.filter(function (c) { return c.id === d.setup.contest; })[0];
      var have = d.confirmed - d.without_id;
      var stations = h("select", { "aria-label": "Number of test stations", class: "count", onchange: function () {
        set({ stations: Number(stations.value) }, "Stations changed");
      } }, Array.from({ length: Math.max(12, d.setup.stations) }, function (_, i) { return h("option", { value: i + 1 }, String(i + 1)); }));
      stations.value = String(d.setup.stations);
      var give = C.ui.button(d.without_id ? "Give truss IDs" : "Given", function () {
        give.disabled = true;
        send(store.trussGiveIds(), function (r) { return r.made + (r.made === 1 ? " team got an ID" : " teams got an ID"); });
      }, "small");
      give.disabled = !d.without_id;
      var paused = d.setup.paused_at;
      return h("section", { class: "sheet" }, h("h2", null, "Set up"),
        setting("Truss contest", (contest ? contest.name : d.setup.contest) +
          (!received && d.trusses.length ? ". Changing it removes the IDs already given." : ""),
          received ? null : C.ui.confirmButton("Change", function () { set({ contest: null }, "Choose the contest again"); })),
        setting("Truss IDs", have + " of " + d.confirmed + " confirmed teams have one. Teams see it on My pass. Teams confirmed later get the next number.", give),
        setting("Test stations", "How many there are.", stations),
        setting("Results", paused ? "Paused at " + C.views.clock(paused) + ". Queues still move; newer results stay off the big screen."
          : "Live on the big screen.",
          C.ui.button(paused ? "Show results again" : "Pause results", function () {
            set({ paused: !paused }, paused ? "Results are live again" : "Results paused");
          }, paused ? "small" : "quiet small")),
        setting("Screens", "The same ones the truss desk and the test stations use.",
          h("div", { class: "row" },
            C.ui.button("Truss desk", function () { app.go("#/truss/desk"); }, "quiet small"),
            C.ui.button("Test station", function () { app.go("#/truss/station"); }, "quiet small"),
            C.ui.button("Big screen", function () { app.go("#/board"); }, "quiet small"))),
        setting("Truss list", "Every team with its ID, station and result. Keep a printed copy on the day.",
          C.ui.button("Download", download, "quiet small")));
    }

    function waiting(d, n) {
      return d.trusses.filter(function (t) { return t.station === n && !t.tested_at; })
        .sort(function (a, b) { return a.place - b.place || a.number - b.number; });
    }
    function moveList(moves, word) {
      return h("ol", { class: "upnext" }, moves.map(function (m) {
        return h("li", null, h("b", null, T.code(m.number)), h("span", null, word + " " + m.from + " to " + word + " " + m.to));
      }));
    }
    function preview() {
      C.then(store.trussShare(false), function (res) {
        if (!res.ok) return C.ui.toast(Object.values(res.errors)[0]);
        s.preview = res.moves;
        s.pick = null;
        paint();
      });
    }

    function picked(d, open) {
      var t = d.trusses.filter(function (x) { return x.number === s.pick && x.station && !x.tested_at; })[0];
      if (!t) { s.pick = null; return null; }
      var line = waiting(d, t.station), at = line.map(function (x) { return x.number; }).indexOf(t.number);
      var close = function () { s.pick = null; paint(); };
      var parts = [h("b", null, T.code(t.number) + " · " + t.team + ", " + t.university),
        h("div", { class: "hint" }, "Station " + t.station + ", number " + (at + 1) + " in line. " + t.members.join(", "))];
      if (t.called) parts.push(h("div", { class: "row" }, h("span", null, "Being called or tested now, so it cannot be moved."), C.ui.button("Close", close, "quiet small")));
      else {
        var to = h("select", { "aria-label": "Station to move to", class: "count" }, open.map(function (n) { return h("option", { value: n }, "Station " + n); }));
        to.value = String(open.indexOf(t.station) >= 0 ? t.station : open[0]);
        var move = function (asNext) {
          var station = Number(to.value);
          to.blur();
          send(store.trussMove(t.number, station, asNext), T.code(t.number) + " moved to station " + station, function () { s.pick = null; });
        };
        parts.push(h("div", { class: "row" }, "Move to", to,
          C.ui.button("As next up", function () { move(true); }, "small"),
          C.ui.button("To the end", function () { move(false); }, "quiet small"),
          C.ui.confirmButton("Take out of the queue", function () {
            send(store.trussUndo(t.number), T.code(t.number) + " is out of the queue", function () { s.pick = null; });
          }),
          C.ui.button("Cancel", close, "quiet small")));
      }
      return h("div", { class: "panel strong" }, parts);
    }

    function queues(d) {
      var closed = d.setup.closed, open = [], lanes = [];
      for (var n = 1; n <= d.setup.stations; n++) if (closed.indexOf(n) < 0) open.push(n);
      var lane = function (n) {
        var line = waiting(d, n), isOpen = closed.indexOf(n) < 0;
        return h("div", { class: isOpen ? "lane" : "lane shut" },
          h("div", { class: "head" }, h("strong", null, "Station " + n), C.ui.button(isOpen ? "Close" : "Open", function () {
            set({ closed: isOpen ? closed.concat(n) : closed.filter(function (x) { return x !== n; }) },
              "Station " + n + (isOpen ? " closed" : " opened"), function () {
                if (isOpen && line.length) preview();
              });
          }, "quiet small")),
          h("div", { class: "hint" }, line.length + " in line" + (isOpen ? "" : " · closed")),
          h("div", { class: "tchips" }, line.map(function (t, i) {
            var b = C.ui.button(String(t.number).padStart(3, "0"), function () {
              s.pick = s.pick === t.number ? null : t.number;
              s.preview = null;
              paint();
            }, t.called ? "tchip called" : i === 0 ? "tchip first" : "tchip");
            b.setAttribute("aria-label", T.code(t.number) + ", " + t.team);
            b.setAttribute("aria-pressed", s.pick === t.number ? "true" : "false");
            return b;
          })));
      };
      for (var i = 1; i <= d.setup.stations; i++) lanes.push(lane(i));

      var shown = null;
      if (s.preview) {
        shown = h("div", { class: "panel" }, s.preview.length
          ? [h("b", null, s.preview.length + (s.preview.length === 1 ? " truss" : " trusses") + " would move. Teams near the front stay where they are."),
             moveList(s.preview, "station"),
             h("div", { class: "row" }, C.ui.button("Apply", function () {
               send(store.trussShare(true), function (r) { return r.moves.length + " moved"; }, function (r) { s.carry = r.moves; s.preview = null; });
             }), C.ui.button("Cancel", function () { s.preview = null; paint(); }, "quiet"))]
          : h("div", { class: "row between" }, h("span", null, "The queues are already even."),
              C.ui.button("Close", function () { s.preview = null; paint(); }, "quiet small")));
      }
      var carry = s.carry && s.carry.length ? h("div", { class: "panel strong" },
        h("div", { class: "row between" }, h("b", null, "Carry these trusses"),
          C.ui.button("Done", function () { s.carry = null; paint(); }, "quiet small")), moveList(s.carry, "rack")) : null;

      return h("section", { class: "sheet" },
        h("div", { class: "sheet-head" }, h("h2", null, "Queues"), C.ui.button("Share out the rest", preview, "small")),
        h("p", { class: "hint" }, "Tap a truss number to move it. Nothing moves unless you say so."),
        shown, carry, picked(d, open), h("div", { class: "lanes" }, lanes));
    }

    function results(d) {
      var done = d.trusses.filter(function (t) { return t.tested_at; })
        .sort(function (a, b) { return b.tested_at.localeCompare(a.tested_at) || a.number - b.number; });
      var page = C.ui.paged(done, s.pages, paint);
      // One small box: its label above, the number and its unit below.
      var tile = function (label, value, unit) {
        return h("div", null, h("dt", null, label), h("dd", null, value, unit ? h("small", null, unit) : null));
      };
      var cards = page.items.map(function (t) {
        var editing = s.edit === t.number;
        var load = editing ? h("input", { class: "cell", inputmode: "decimal", "aria-label": "Load in kg", value: String(t.kg) }) : String(t.kg);
        var mm = editing ? h("input", { class: "cell", inputmode: "decimal", "aria-label": "Deformation in mm", value: t.mm == null ? "" : String(t.mm) })
          : t.mm == null ? "\u2013" : String(t.mm);
        var act = !editing ? C.ui.button("Edit", function () { s.edit = t.number; paint(); }, "quiet small")
          : h("div", { class: "row" }, C.ui.button("Save", function () {
              var kg = T.amount(load.value), deform = T.amount(mm.value);
              if (kg === null) return C.ui.toast("Enter the failure load in kg.");
              if (mm.value.trim() && deform === null) return C.ui.toast("Enter the deformation in mm, or leave it empty.");
              send(store.trussFix(t.number, kg, deform), T.code(t.number) + " corrected", function () { s.edit = null; });
            }, "small"), C.ui.button("Cancel", function () { s.edit = null; paint(); }, "quiet small"));
        // The truss ID is the headline, Edit stays at the top right, the final score (when there is one) closes the card.
        return h("article", { class: "res", "data-truss": t.number },
          h("div", { class: "res-head" }, h("span", { class: "res-code" }, T.code(t.number)), act),
          h("div", { class: "res-team" }, h("b", null, t.team), h("span", null, t.university)),
          h("dl", { class: "res-nums" }, tile("Station", String(t.station)), tile("Weight", String(t.weight), "g"),
            tile("Load", load, editing ? null : "kg"), tile("Deform.", mm, editing || t.mm == null ? null : "mm")),
          t.score == null ? null : h("div", { class: "res-score" }, h("span", null, "Final score"), h("b", null, String(t.score))));
      });
      return h("section", { class: "sheet" }, h("h2", null, "Results"),
        cards.length ? cards : h("p", { class: "hint" }, "No results yet."), page.nav);
    }

    function paint() {
      var d = s.data;
      if (!d) return;
      painted = JSON.stringify(d);
      if (!d.setup.contest) return root.replaceChildren(choose(d));
      var received = d.trusses.filter(function (t) { return t.received_at; }).length;
      var tested = d.trusses.filter(function (t) { return t.tested_at; }).length;
      root.replaceChildren(
        h("div", { class: "headline" },
          [[d.trusses.length, "teams with an ID"], [received, "received"], [received - tested, "waiting"], [tested, "tested"]]
            .map(function (x) { return h("div", null, h("b", null, x[0]), h("span", null, x[1])); })),
        setUp(d, received), queues(d), results(d));
    }

    if (s.data) paint();
    fetch(true);
    C.views.keepFresh(app, root, 10000, function () { fetch(false); });
    return root;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
