// For someone who is stuck: who to message (config.js, site.help), and what to do inside the Facebook app.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // "Message A" or "Message A or Message B". Nothing if config.js has no one.
  C.views.helpLinks = function (app, before) {
    var h = C.ui.h, list = ((app.config.site || {}).help || []).filter(function (x) { return /^https:\/\//.test(x.url); });
    if (!list.length) return null;
    return [before || null, list.map(function (x, i) {
      return [i ? " or " : null, h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.text)];
    })];
  };

  C.views.helpNote = function (app) {
    var links = C.views.helpLinks(app);
    return links ? C.ui.h("p", { class: "helpnote" }, "Something wrong or stuck? Please do not make a second account. ", links, " and we will fix it.") : null;
  };

  // Google often refuses to sign people in inside the small browser of another app. The site cannot see that refusal,
  // so it warns before. Returns { name, android } or null.
  C.insideApp = function (ua) {
    var name = /Instagram/.test(ua) ? "Instagram" : /Messenger|Orca/i.test(ua) ? "Messenger" : /FBAN|FBAV|FB_IAB/.test(ua) ? "Facebook"
      : /LinkedInApp/.test(ua) ? "LinkedIn" : "";
    return name ? { name: name, android: /Android/.test(ua) } : null;
  };

  // Android can be told to open a link in the phone's own browser. No browser is named: not everyone has Chrome.
  // An iPhone cannot, so it gets the steps.
  C.browserLink = function (link) {
    return link.replace(/^https?:/, "intent:") + "#Intent;scheme=" + link.split(":")[0] + ";action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end";
  };

  C.views.openInBrowser = function (app, inside) {
    var h = C.ui.h, ref = "";
    try { ref = localStorage.getItem("celenica2-ref") || ""; } catch (e) { /* storage blocked */ }
    // The other browser starts from nothing: send the page they wanted and an ambassador's code along.
    var link = C.siteLink((ref ? "?ref=" + encodeURIComponent(ref) : "") + (app.session.next || "#/signin"));
    var why = h("p", null, "You are inside the " + inside.name + " app. Google often refuses to sign people in from here.");
    var copy = C.ui.button("Copy the link", function () {
      var failed = function () { C.ui.toast("Could not copy. Type " + location.host + " in your browser."); };
      try { navigator.clipboard.writeText(link).then(function () { C.ui.toast("Copied. Paste it in your browser."); }, failed); } catch (e) { failed(); }
    }, "quiet");
    return h("div", null,
      h("div", { class: "warnbox" }, h("h3", null, "Open this page in " + (inside.android ? "your browser" : "Safari") + " first"), why,
        inside.android ? h("a", { class: "button", href: C.browserLink(link) }, "Open in my browser")
          : h("ol", null, h("li", null, "Tap the three dots on the edge of the screen."), h("li", null, "Choose Open in browser."))),
      inside.android ? h("p", { class: "hint" }, "Button not working? Tap the three dots at the top and choose Open in browser.") : null,
      copy);
  };
})(globalThis.Celenica = globalThis.Celenica || {});
