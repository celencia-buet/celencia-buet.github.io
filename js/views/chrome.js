// The parts around every page: the menu, the account buttons, the organiser band, the yellow notice banner and the footer.
(function (C) {
  "use strict";
  C.views = C.views || {};
  var ITEMS = [["home", "#/", "Home"], ["contests", "#/contests", "Contests"], ["schedule", "#/schedule", "Schedule"], ["notices", "#/notices", "Notices"]];

  // The bottom row on a phone also has My pass, for anyone signed in. On a computer the button at the top right is enough.
  var PASS = ["pass", "#/pass", "My pass"];

  // `waiting`: something in the contests needs the person, so that item gets a dot.
  function menu(app, el, items, here, waiting) {
    el.replaceChildren.apply(el, items.map(function (x) {
      var b = C.ui.button(x[2], function () { app.go(x[1]); });
      if (x[0] === here) b.setAttribute("aria-current", "page");
      if (x[0] === "contests" && waiting) {
        b.append(C.ui.h("span", { class: "dot", "aria-hidden": "true" }));
        b.setAttribute("aria-label", x[2] + ", something needs your attention");
      }
      return b;
    }));
  }

  // The email and the Facebook link show once they are set in config.js.
  function footer(app) {
    var h = C.ui.h, site = app.config.site || {};
    var set = function (v) { return v && v.charAt(0) !== "["; };   // a part still in brackets is not ready to show
    var mail = set(site.contactEmail) ? (C.text.isEmail(site.contactEmail)
      ? h("a", { href: "mailto:" + site.contactEmail }, site.contactEmail) : site.contactEmail) : null;
    var fb = site.facebookUrl && /^https:\/\//.test(site.facebookUrl)
      ? h("a", { href: site.facebookUrl, target: "_blank", rel: "noopener" }, "Facebook page") : null;
    return h("div", { class: "in" },
      h("div", null, h("div", { class: "name" }, "CELENCIA 2.0"), (site.department ? site.department + ", " : "") + "BUET"),
      h("div", null, mail ? ["Questions: ", mail, h("br")] : null, fb ? [fb, h("br")] : null, C.views.helpLinks(app, "Need help? ")),
      h("div", null, h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "How we use your details")));
  }

  // Who is signed in, for the account button. An organiser can be on the organiser page before opening their pass,
  // so the live store also knows them (store.self).
  function who(app) {
    var s = app.session, st = app.store;
    var id = s.me || (st.self && st.self.id) || "";
    var user = id ? st.user(id) : null;
    var name = (user && user.name) || (st.self && st.self.name) || "";
    var email = st.email || s.newEmail || "";
    return { id: id, signedIn: !!(id || s.newEmail || (app.live && st.email)), initial: ((name || email || "?").trim().charAt(0) || "?").toUpperCase() };
  }

  // Top right: "Sign in", or your ID. Anyone with a role also gets a button named after it (main.js). A filled button is where you are now.
  function account(app, organising) {
    var h = C.ui.h, s = app.session, me = who(app);
    var org = document.getElementById("tab-organiser"), pass = document.getElementById("tab-participant");
    if (organising) org.setAttribute("aria-current", "page"); else org.removeAttribute("aria-current");
    pass.classList.toggle("signin", !me.signedIn);
    pass.classList.toggle("short", !org.hidden);   // on a phone, with both buttons, the ID shrinks to the circle
    if (me.signedIn) {
      var label = me.id || "Make my ID";
      pass.setAttribute("aria-label", me.id ? "My pass, " + me.id : label);
      pass.replaceChildren(h("span", { class: "av", "aria-hidden": "true" }, me.initial), h("span", { class: "idtext" }, label));
    } else {
      pass.removeAttribute("aria-label");
      pass.replaceChildren("Sign in");
    }
    if (!organising && (s.page === "pass" || s.page === "signin")) pass.setAttribute("aria-current", "page"); else pass.removeAttribute("aria-current");
  }

  // A band under the header while in the organiser panel, so it is clear which side you are on.
  // On a phone it takes the header's place, with the short name, to leave room for the work (organiser.css).
  function band(app, organising) {
    var h = C.ui.h, el = document.getElementById("orgband");
    // short, long, and who else sees it
    var say = { payments: ["Payments", "Payment checking.", " Only the admin and payment checkers see this."],
      vol_manager: ["Volunteers", "Volunteers.", " Only the admin and volunteer managers see this."] }[app.live && app.store.role] || ["Admin", "Admin panel.", " Only the admin sees this."];
    el.replaceChildren.apply(el, organising ? [h("div", { class: "in" },
      h("strong", { class: "short" }, say[0]),
      h("span", { class: "long" }, h("strong", null, say[1]), say[2]),
      h("span", { class: "row" },
        C.ui.button("View the site", function () { app.go("#/"); }, "quiet small"),
        app.live ? C.ui.button("Sign out", app.signOut, "quiet small") : null))] : []);
  }

  C.views.chrome = function (app) {
    var s = app.session, organising = s.view === "organiser";
    if (/^(receive|desk|station|board)$/.test(s.view)) return;   // those pages hide the header and footer
    var here = organising ? null : s.page === "contest" || s.page === "ambassador" ? "contests" : s.page === "volunteer" ? "notices" : s.page;
    var waiting = false;
    try { waiting = C.views.todo(app).length > 0; }
    catch (e) { console.error(e); }   // a missing dot must not take the menu with it
    menu(app, document.getElementById("menu"), ITEMS, here, waiting);
    menu(app, document.getElementById("tabs"), who(app).signedIn ? ITEMS.slice(0, 2).concat([PASS], ITEMS.slice(2)) : ITEMS, here, waiting);

    account(app, organising);
    band(app, organising);

    // The heading only. "Read more" shows when the notice has details, which are on the Notices page.
    var urgent = organising ? null : app.store.notices().filter(function (n) { return n.important; })[0];
    var banner = document.getElementById("banner");
    banner.replaceChildren.apply(banner, urgent ? [C.ui.h("button", { type: "button", onclick: function () { app.go("#/notices"); } },
      C.ui.h("span", { class: "tag" }, "Important"), urgent.heading,
      urgent.body ? C.ui.h("span", { class: "more" }, "Read more") : null)] : []);

    var foot = document.getElementById("site-foot");
    foot.replaceChildren(footer(app));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
