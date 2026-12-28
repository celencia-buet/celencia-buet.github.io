// Screen: the notice board. An important notice is yellow, here and as a banner on every page.
// A notice has a heading and, if wanted, details. Web addresses in the details are links.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // A full address of a page of this site, and back: "https://.../#/volunteer" gives "#/volunteer".
  var HOME = "https://celencia-buet.github.io/";
  function here() { return /^http/.test(location.protocol) ? location.href.split(/[?#]/)[0] : HOME; }
  C.siteLink = function (hash) { return here() + hash; };
  C.pageOfLink = function (href) {
    var base = [here(), HOME].filter(function (b) { return href.indexOf(b + "#/") === 0; })[0];
    return base ? href.slice(base.length) : null;
  };

  C.views.noticeDate = function (n) {
    return new Date(n.madeAt).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" });
  };

  // The details as lines of text, with links. Only http and https addresses are links, and they open in a new tab.
  C.views.noticeBody = function (text) {
    var h = C.ui.h;
    return h("div", { class: "nbody" }, C.text.links(text).map(function (p) {
      var inside = p.href && C.pageOfLink(p.href);   // a page of this site: a button when it has its own words
      if (inside) return h("a", { href: inside, class: p.text !== p.href ? "button" : null }, p.text);
      return p.href ? h("a", { href: p.href, target: "_blank", rel: "noopener noreferrer" }, p.text) : p.text;
    }));
  };

  // One notice as a card. `when` is the small line above the heading. Also used for the organiser's preview.
  C.views.noticeCard = function (n, when) {
    var h = C.ui.h;
    return h("article", { class: "notice" + (n.important ? " important" : "") },
      h("div", { class: "when" }, when), h("h2", null, n.heading), n.body ? C.views.noticeBody(n.body) : null);
  };

  C.views.notices = function (app) {
    var h = C.ui.h, list = app.store.notices();
    return h("div", { class: "stack page" },
      h("h1", { class: "page-title" }, "Notices"),
      list.map(function (n) { return C.views.noticeCard(n, (n.important ? "Important, " : "") + C.views.noticeDate(n)); }),
      list.length ? null : h("p", { class: "hint" }, "No notices yet."));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
