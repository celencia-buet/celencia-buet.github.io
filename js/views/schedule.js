// Screen: the event day, the whole festival, and the buses with a stop search. All of it is text in config.js, `site`.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var h = C.ui.h;

  function rows(list) {
    return h("section", { class: "sheet day" }, list.map(function (r) {
      return h("div", { class: r.special ? "special" : null }, h("div", { class: "time" }, r.time),
        h("div", { class: "what" }, h("strong", null, r.name), r.where ? h("small", null, r.where) : null));
    }));
  }

  function venueCard(venue) {
    return h("section", { class: "sheet venue" }, h("h2", null, "Venue"),
      h("p", { class: "plain-p" }, venue.name || "BUET, Dhaka", venue.detail ? [h("br"), h("span", { class: "hint" }, venue.detail)] : null),
      venue.mapImage ? h("img", { src: venue.mapImage, alt: "Campus map" }) : null,
      venue.mapUrl && /^https:\/\//.test(venue.mapUrl)
        ? h("a", { class: "button quiet", href: venue.mapUrl, target: "_blank", rel: "noopener" }, "Open in Google Maps") : null,
      venue.bring ? h("p", { class: "hint" }, venue.bring) : null);
  }

  function buses(app, site) {
    var s = app.session, list = h("div", { class: "buses" });
    function draw() {
      var q = (s.stop || "").trim().toLowerCase();
      var hit = function (stop) { return !!q && stop[0].toLowerCase().indexOf(q) >= 0; };
      var shown = site.buses.filter(function (b) { return !q || b.stops.some(hit); });
      list.replaceChildren.apply(list, shown.length ? shown.map(function (b) {
        return h("section", { class: "bus" }, h("h3", null, b.name),
          h("ol", null, b.stops.map(function (x) { return h("li", { class: hit(x) ? "hit" : null }, h("span", null, x[0]), h("b", null, x[1])); }),
            h("li", null, h("span", null, "BUET main campus"))),
          b.contact ? h("p", { class: "hint" }, "Contact: " + b.contact) : null);
      }) : [h("p", null, "No stop with that name. Try a nearby area.")]);
    }
    var box = h("input", { type: "search", name: "stop", value: s.stop || "", placeholder: "Find your stop, like Farmgate", "aria-label": "Find your stop",
      autocomplete: "off", oninput: function () { s.stop = box.value; draw(); } });
    draw();
    return [h("p", null, site.busNote), h("div", { class: "stopbox" }, box), list];
  }

  C.views.schedule = function (app) {
    var site = app.config.site || {}, s = app.session;
    var parts = [["day", "Event day", site.day], ["fest", "Whole festival", site.festival], ["bus", "Buses", site.buses]].filter(function (p) { return (p[2] || []).length; });
    var open = parts.some(function (p) { return p[0] === s.sched; }) ? s.sched : "day";
    return h("div", { class: "stack" },
      h("h1", { class: "page-title" }, "Schedule and venue"),
      C.ui.chips(parts, open, function (v) { s.sched = v; app.render(); }),
      open === "bus" ? buses(app, site) : open === "fest" ? rows(site.festival)
        : [h("p", null, h("b", null, app.config.eventDay + ".")), h("div", { class: "cols" }, h("div", { class: "daycol" }, rows(site.day || []), site.dayNote ? h("p", { class: "hint" }, site.dayNote) : null),
            venueCard(site.venue || {}))]);
  };
})(globalThis.Celenica = globalThis.Celenica || {});
