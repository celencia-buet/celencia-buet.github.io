// Screen: the home page, for everyone. Banner, key dates, sponsors and common questions. The contests have their own page.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var h = C.ui.h;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // Dates come as a database time, "2027-02-05" or "19 February 2027". All become { y, m, d } (month from 0).
  // Real times are read in Dhaka, so the day shown does not depend on where the visitor is.
  function parts(v, year) {
    if (!v) return null;
    if (v instanceof Date) {
      if (isNaN(v)) return null;
      var p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(v).split("-");
      return { y: +p[0], m: p[1] - 1, d: +p[2] };
    }
    var iso = /^(\d{4})-(\d\d)-(\d\d)/.exec(v);
    if (iso) return { y: +iso[1], m: iso[2] - 1, d: +iso[3] };
    var t = /^(\d{1,2}) ([A-Za-z]+)(?: (\d{4}))?$/.exec(String(v).trim());
    if (!t) return null;
    var m = MONTHS.findIndex(function (x) { return x.toLowerCase() === t[2].slice(0, 3).toLowerCase(); });
    return m < 0 ? null : { y: +(t[3] || year), m: m, d: +t[1] };
  }
  var utc = function (p) { return Date.UTC(p.y, p.m, p.d); };

  function daysToEvent(config) {
    var event = parts(config.eventDay);
    var today = parts(C.now());
    return event ? Math.max(0, Math.round((utc(event) - utc(today)) / 86400000)) : null;
  }

  // The dates people plan around, oldest first. A date that is not set is left out, but while contests are
  // still TBA, so is the opening of their registration.
  function keyDates(app) {
    var config = app.config;
    var event = parts(config.eventDay);
    var year = event ? event.y : new Date().getFullYear();
    var window = /^(\d{1,2} [A-Za-z]+) to (\d{1,2} [A-Za-z]+ \d{4})$/.exec(config.registrationWindow || "");   // the offline demo
    var list = [
      [config.opens ? parts(config.opens) : window && parts(window[1], year), "Registration opens"],
      [event, "Event day"]
    ].filter(function (x) { return x[0]; });
    // Contests that close on the same day share a line.
    var days = {}, live = config.segments.filter(function (s) { return !s.tba && app.store.deadline(s.id); });
    live.forEach(function (s) { var d = app.store.deadline(s.id); (days[d] = days[d] || []).push(s.name); });
    Object.keys(days).forEach(function (d) { list.push([parts(d), days[d].length === config.segments.length ? "Last day to register" : "Last day for " + days[d].join(", ")]); });
    list = list.sort(function (a, b) { return utc(a[0]) - utc(b[0]); }).map(function (x) {
      return { date: x[0].d + " " + MONTHS[x[0].m], what: x[1], event: x[1] === "Event day" };
    });
    if (!config.opens && config.segments.length && config.segments.every(function (s) { return s.tba; }))
      list.unshift({ date: "TBA", what: "Contest registration opens" });
    var call = app.store.callState();
    if (call === "soon" || call === "open") list.unshift({ date: app.store.callDates().range, what: "Apply as a campus ambassador" });
    return list;
  }

  var WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function tagline(cfg) {
    var n = cfg.segments.length, event = parts(cfg.eventDay);
    var day = event ? DAYS[new Date(utc(event)).getUTCDay()] + " " : "";
    return (n ? (WORDS[n] || n) + (n === 1 ? " contest" : " contests") + ", one ID. " : "") + day + cfg.eventDay + " at BUET.";
  }

  function hero(app) {
    var cfg = app.config, s = app.session, days = daysToEvent(cfg), site = cfg.site || {};
    var closes = cfg.registrationWindow ? "Registration " + cfg.registrationWindow : "";
    var go = function () { app.go(s.me || s.newEmail ? "#/pass" : "#/signin"); };
    return h("section", { class: "hero" },
      h("div", { class: "hero-text" },
        h("p", { class: "eyebrow" }, "National civil engineering fest" + (site.department ? " by the " + site.department + ", BUET" : ", hosted by BUET")),
        h("h2", { class: "big" }, "CELENCIA", h("br"), "2.0"),
        h("p", { class: "lead" }, tagline(cfg)),
        h("div", { class: "row" },
          app.store.callState() === "open" ? C.ui.button("Become a campus ambassador", function () { app.go("#/ambassador"); }, "light")
            : C.ui.button(s.me ? "Open my pass" : s.newEmail ? "Make my ID" : "Get your Celencia ID", go, "light"),
          C.ui.button("See the contests", function () { app.go("#/contests"); }, "ghost"))),
      h("div", { class: "idcard-wrap" }, h("div", { class: "idcard" },
        h("div", { class: "slot" }),
        days === null ? null : [h("div", { class: "days" }, String(days)), h("div", { class: "days-text" }, days === 1 ? "day to the event" : "days to the event")],
        h("div", { class: "code" }, s.me || cfg.idPrefix + "?????"),
        closes ? h("div", { class: "foot" }, closes) : null)));
  }

  function latest(app) {
    var n = app.store.notices().filter(function (x) { return !x.important; })[0];
    if (!n) return null;
    return h("button", { type: "button", class: "latest", onclick: function () { app.go("#/notices"); } },
      h("strong", null, "Latest notice:"), " " + n.heading, h("u", null, "All notices"));
  }

  function dates(app) {
    var list = keyDates(app);
    if (!list.length) return null;
    return h("section", null, h("h2", null, "Dates to remember"),
      h("div", { class: "keydates" }, list.map(function (d) {
        return h("div", { class: d.event ? "event" : null }, h("b", null, d.date), h("span", null, d.what));
      })),
      h("div", { class: "row" },
        C.ui.button("Full schedule and venue", function () { app.session.sched = "day"; app.go("#/schedule"); }, "quiet"),
        ((app.config.site || {}).buses || []).length ? C.ui.button("Bus routes", function () { app.session.sched = "bus"; app.go("#/schedule"); }, "quiet") : null));
  }

  // Each is a name, or { name, logo, url }.
  function sponsors(app) {
    var list = (app.config.site || {}).sponsors || [];
    if (!list.length) return null;
    return h("section", null, h("h2", null, "Sponsors and partners"),
      h("div", { class: "sponsors" }, list.map(function (x) {
        var item = typeof x === "string" ? { name: x } : x;
        if (item.logo && /^https:\/\//.test(item.logo)) {
          var img = h("img", { src: item.logo, alt: item.name || "Sponsor" });
          return item.url && /^https:\/\//.test(item.url)
            ? h("a", { class: "logo", href: item.url, target: "_blank", rel: "noopener" }, img) : h("div", { class: "logo" }, img);
        }
        return h("div", null, item.name);
      })));
  }

  function faq(app) {
    var list = (app.config.site || {}).faqs || [];
    if (!list.length) return null;
    var open = -1, box = h("div", { class: "faq" });
    function draw() {
      box.replaceChildren.apply(box, list.map(function (x, i) {
        return h("div", null,
          h("button", { type: "button", "aria-expanded": String(open === i), onclick: function () { open = open === i ? -1 : i; draw(); } },
            h("span", null, x[0]), h("span", { "aria-hidden": "true" }, open === i ? "-" : "+")),
          open === i ? h("p", null, x[1]) : null);
      }));
    }
    draw();
    return h("section", null, h("h2", null, "Common questions"), box);
  }

  C.views.home = function (app) {
    var safe = C.ui.safe;
    return h("div", null,
      safe("banner", function () { return hero(app); }),
      safe("latest notice", function () { return latest(app); }),
      h("div", { class: "wrap" },
        safe("key dates", function () { return dates(app); }),
        safe("sponsors", function () { return sponsors(app); }),
        safe("common questions", function () { return faq(app); })));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
