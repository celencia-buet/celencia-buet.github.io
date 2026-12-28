// Organiser, "Receiving": how the handover is going, which university goes to which station, and the switches.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // One setting: its name and where it stands on the left, the button that changes it on the right.
  function setting(name, state, button) {
    var h = C.ui.h;
    return h("div", { class: "setting" }, h("div", { class: "what" }, h("strong", null, name), h("div", { class: "hint" }, state)), button);
  }
  // A short button whose full meaning is read out to screen readers.
  function named(button, label) { button.setAttribute("aria-label", label); return button; }

  C.views.organiserReceiving = function (app) {
    var h = C.ui.h, store = app.store;
    var data = store.kitData();
    if (!data) return h("section", { class: "sheet" }, h("h2", null, "Receiving"),
      h("p", null, "Run database/14-receiving.sql in Supabase first, then press Refresh."));
    var view = app.session.receivingView || "live";
    var settings = data.settings;
    var tally = C.receiving.tally(data, app.config.tshirtSizes);
    var set = function (changes, message) { app.run(store.setReceiving(changes), message); };

    function stationCards(build) {
      return h("div", { class: "stations" }, tally.stations.map(function (s) {
        return h("div", { class: "station" }, build(s));
      }));
    }

    function live() {
      var closed = !!settings.closed_at;
      return [
        h("div", { class: "headline" },
          [[tally.given, "kits received"], [tally.due - tally.given, "remaining"], [tally.desk, "given at the help desk"]]
            .map(function (x) { return h("div", null, h("b", null, x[0]), h("span", null, x[1])); })),
        h("p", { class: "hint" }, "These count only people with a confirmed payment and selected volunteers: " + tally.due + " of " + data.people.length + (data.people.length === 1 ? " person" : " people") + " with a CEL ID."),
        stationCards(function (s) {
          var share = s.due ? Math.min(100, Math.round(s.given * 100 / s.due)) : 0;
          return [h("div", { class: "head" }, h("strong", null, "Station " + s.station), h("span", null, s.given + " / " + s.due)),
            h("progress", { max: 100, value: share, "aria-label": "Station " + s.station }),
            h("div", { class: "hint" }, s.universities.join(", ") || "No university yet")];
        }),
        tally.unassigned ? h("p", { class: "hint" }, tally.unassigned +
          " due a kit are not in the station split, so they can go to any station. Propose the split again under Station split.") : null,
        h("section", { class: "sheet" }, h("h2", null, "T-shirts"),
          h("div", { class: "shirts" }, tally.sizes.map(function (x) {
            return h("div", null, h("span", { class: "hint" }, x.size + " left"), h("b", null, x.left), h("span", { class: "hint" }, "of " + x.total));
          })),
          h("div", { class: "row" },
            C.ui.button(settings.sizes_locked ? "Unlock size changes" : "Lock size changes", function () {
              set({ sizes_locked: !settings.sizes_locked }, settings.sizes_locked ? "Sizes unlocked" : "Sizes locked");
            }, "quiet small"),
            h("span", { class: "hint" }, settings.sizes_locked ? "Participants cannot change their size now." : "Participants can still change their size. Lock it before ordering."))),
        h("section", { class: "sheet" }, h("h2", null, "Passes and stations"),
          setting("QR on passes", settings.qr ? "On. Every confirmed participant sees their QR and station."
            : "Off. Switch this on in event week.",
            named(C.ui.button(settings.qr ? "Hide" : "Show", function () {
              set({ qr: !settings.qr }, settings.qr ? "QR hidden" : "QR is now on the passes");
            }, "quiet small"), settings.qr ? "Hide the QR from passes" : "Show the QR on passes")),
          setting("Stations", closed ? "Closed at " + C.views.clock(settings.closed_at) + ". Only the help desk can give kits."
            : "Open. After closing, late comers collect at the help desk. Move the leftover kits there.",
            closed ? C.ui.button("Reopen stations", function () { set({ closed: false }, "Stations reopened"); }, "quiet small")
              : C.ui.confirmButton("Close stations", function () { set({ closed: true }, "Stations closed"); })))
      ];
    }

    function split() {
      var people = data.people.filter(C.receiving.due);
      var parts = C.receiving.parts(settings.plan, people);
      var number = h("input", { type: "number", min: 1, max: 50, value: settings.stations, "aria-label": "Number of stations", class: "count" });
      var propose = function () {
        var n = Math.round(Number(number.value));
        if (!(n >= 1 && n <= 50)) return C.ui.toast("Stations can be 1 to 50.");
        if (!people.length) return C.ui.toast("Nobody is confirmed yet.");
        set({ stations: n, plan: C.receiving.propose(people, n) }, "Split proposed");
      };
      var move = function (part, station) {
        set({ plan: settings.plan.map(function (p) {
          return p.university === part.university && p.from === part.from ? { university: p.university, from: p.from, station: station } : p;
        }) }, part.university + " moved");
      };
      var label = function (p) {
        var id = function (n) { return app.config.idPrefix + n; };
        return p.university + (!p.split ? "" : p.to == null ? " (IDs " + id(p.from) + " and up)"
          : p.from ? " (IDs " + id(p.from) + " to " + id(p.to) + ")" : " (IDs up to " + id(p.to) + ")");
      };
      return [
        h("div", { class: "row" }, h("label", null, "Stations"), number,
          parts.length ? C.ui.confirmButton("Propose again", propose) : C.ui.button("Propose a split", propose, "small")),
        h("p", { class: "hint" }, "Worked out from who is due a kit now, so propose again after registration closes. " +
          "Move any university to another station. Any station can still serve anyone."),
        parts.length ? stationCards(function (s) {
          return [h("div", { class: "head" }, h("strong", null, "Station " + s.station), h("strong", null, s.due + (s.due === 1 ? " person" : " people")))]
            .concat(parts.filter(function (p) { return p.station === s.station; }).map(function (p) {
              var select = h("select", { "aria-label": "Station for " + label(p), onchange: function () { move(p, Number(select.value)); } },
                tally.stations.map(function (x) { return h("option", { value: x.station }, "At station " + x.station); }));
              select.value = String(p.station);
              return h("div", { class: "part" }, h("span", null, label(p) + ": " + p.count), select);
            }));
        }) : h("p", null, "No split yet, so everyone can go to any station.")
      ];
    }

    var root = h("div", { class: "stack receiving-tab" },
      h("div", { class: "recv-bar" },
        C.ui.chips([["live", "Live count"], ["split", "Station split"]], view, function (v) { app.session.receivingView = v; app.render(); }),
        C.ui.button("Open the scan screen", function () { app.go("#/receive"); }, "quiet scan")),
      view === "split" ? split() : live());

    // The live count refreshes by itself while it is on screen.
    if (app.live && view === "live") {
      clearTimeout(C.views.organiserReceiving.timer);
      C.views.organiserReceiving.timer = setTimeout(function () {
        if (!root.isConnected || document.hidden) return;
        store.loadKits().then(function () { if (root.isConnected) app.render(); }, function () { /* keep what is shown */ });
      }, 30000);
    }
    return root;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
