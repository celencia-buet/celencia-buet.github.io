// Starts the app, keeps track of who is signed in, and decides which screen to show.
// Live mode (served over http, with CONFIG.server set) uses the database. Opening index.html as a file,
// or adding ?demo to the address, runs the offline demo.
(function (C) {
  "use strict";
  var session = {
    view: "participant",
    me: null,        // signed-in participant ID
    newEmail: null,  // signed in, but no profile yet
    page: "home",    // participant page: home, contests, schedule, notices, signin, pass or contest
    filter: "all",   // contest filter on the home and Contests pages: all, solo or team
    contest: null,   // contest page being viewed, taken from the address (#/contest/id)
    editing: false,  // profile edit form open
    editingAnswers: false,
    manage: null,    // organiser fixing something: { type: "entry" | "person", id }
    tab: "home",     // organiser section
    next: null,      // where to go after signing in, if not to the pass
    sub: ""          // what is open inside a section: a part of "Settings", "volunteers" or "volunteers/<event>" in People, or a contest ("<id>" or "<id>/day" or "<id>/form")
  };
  // Every screen has an address, so the phone's back button works:
  // #/  #/contests  #/ambassador (the call)  #/volunteer (the form)  #/schedule  #/notices  #/signin  #/pass  #/receive (the scan screen)  #/contest/<id>  #/organiser  #/organiser/<section>  #/organiser/contests/<id>/<part>  #/organiser/more/<part>  #/manage/entry/<n>  #/manage/person/<id>
  // Truss contest: #/truss/desk  #/truss/station  #/board (the big screen, open to anyone)
  function readAddress() {
    var hash = location.hash;
    var contest = hash.match(/^#\/contest\/(.+)$/);
    var manage = hash.match(/^#\/manage\/(entry|person)\/(.+)$/);
    var tab = hash.match(/^#\/organiser\/(pay|people|contests|receive|codes|more)$/);
    var page = hash.match(/^#\/(contests|ambassador|volunteer|schedule|notices|signin|pass)$/);
    var part = hash.match(/^#\/organiser\/(more)\/(lists|universities|drive|access|teams|history|errors|notices|deadlines)$/) ||
      hash.match(/^#\/organiser\/(people)\/(volunteers(?:\/\d+)?)$/) ||
      hash.match(/^#\/organiser\/(contests)\/([A-Za-z0-9_-]+(?:\/(?:day|form|edit|numbers))?)$/);
    // Two sections that moved: the truss queues are inside their contest, notices are in Settings.
    if (hash === "#/organiser/truss") part = [hash, "contests", "@queue/day"];
    if (hash === "#/organiser/notices") part = [hash, "more", "notices"];
    session.tab = part ? part[1] : tab ? tab[1] : "home";
    session.sub = part ? part[2] : "";
    var truss = hash.match(/^#\/truss\/(desk|station)$/);
    session.view = truss ? truss[1] : hash === "#/board" ? "board"
      : hash === "#/receive" ? "receive" : /^#\/(organiser|manage)/.test(hash) ? "organiser" : "participant";
    session.page = contest ? "contest" : page ? page[1] : "home";
    session.contest = contest ? decodeURIComponent(contest[1]) : null;
    session.manage = manage ? { type: manage[1], id: decodeURIComponent(manage[2]) } : null;
    session.editing = session.editingAnswers = session.editingCall = session.editingVol = false;
    if (!/^(signin|pass)$/.test(session.page)) session.next = null;
  }
  // Truss roles have one screen each. The header button takes them there.
  // The top button names the person's job. "Organiser" is kept free for a future look-only role.
  var BUTTON = { admin: "Admin", payments: "Payments", volunteer: "Receiving", helpdesk: "Help desk", truss_desk: "Truss desk", truss_station: "Testing",
    vol_manager: "Volunteers" };
  var TRUSS_HOME = { truss_desk: "#/truss/desk", truss_station: "#/truss/station" };
  var live = !!(CONFIG.server && CONFIG.server.url) && /^https?:$/.test(location.protocol) &&
    !/[?&]demo\b/.test(location.search);
  var app = { config: CONFIG, session: session, store: null, live: live };
  // An ambassador's link is ...?ref=CODE. Keep the code: Google sign-in drops it from the address.
  var shared = location.search.match(/[?&]ref=([A-Za-z0-9_-]{3,20})(&|$)/);
  if (shared) try { localStorage.setItem("celenica2-ref", shared[1].toUpperCase()); } catch (e) { /* storage blocked */ }
  var loading = live, problem = null, loads = 0;

  function notice(text, button) {
    return C.ui.h("div", { class: "sheet narrow" }, C.ui.h("p", null, text), button);
  }
  app.render = function () {
    if (!live && session.me && !app.store.user(session.me)) session.me = null;   // profile deleted by an organiser
    var role = live && app.store.role;
    if (live) document.getElementById("tab-organiser").hidden = !role;
    var scans = role === "volunteer" || role === "helpdesk";
    document.getElementById("tab-organiser").textContent = BUTTON[role] || "Admin";
    var SCREEN = { receive: "receive", desk: "trussDesk", station: "trussStation", board: "trussBoard" };
    var name = SCREEN[session.view] ? SCREEN[session.view] : session.view === "organiser"
        ? (session.manage ? (session.manage.type === "entry" ? "manageEntry" : "managePerson") : "organiser")
      : session.newEmail && (session.page === "pass" || session.page === "signin") ? "profile"
      : session.page === "pass" || session.page === "signin" ? (session.me ? "dashboard" : "signIn")
      : session.page === "contest" ? "contest" : session.page;
    if (live && session.view === "organiser") {
      if (!app.store.email) name = "signIn";
      else if (!role) name = "noAccess";
      else if (role === "payments") name = "checker";
      else if (role === "vol_manager") name = "volunteerManager";
      else if (scans) name = "receive";
      else if (TRUSS_HOME[role]) name = SCREEN[role === "truss_desk" ? "desk" : "station"];
    }
    if (live && session.view === "receive") {
      if (!app.store.email) name = "signIn";
      else if (role !== "admin" && !scans) name = "noAccess";
    }
    if (live && (session.view === "desk" || session.view === "station")) {
      if (!app.store.email) name = "signIn";
      else if (role !== "admin" && role !== "truss_" + session.view) name = "noAccess";
    }
    var screen = problem ? notice(problem, C.ui.button("Try again", function () { location.reload(); }))
      : loading ? notice("Loading...")
      : name === "noAccess" ? notice("This account has no organiser access.")
      : C.ui.safe(name, function () { return C.views[name](app); });
    // The organiser page has a low header, to leave room for the work.
    // The desks and the big screen take the whole page, so the header and footer are put away.
    var full = !problem && !loading && /^(receive|trussDesk|trussStation)$/.test(name);
    document.body.classList.toggle("organising", session.view === "organiser" && !/^(receive|trussDesk|trussStation)$/.test(name));
    document.body.classList.toggle("receiving", full);
    document.body.classList.toggle("projector", name === "trussBoard" && !problem && !loading);
    if (!full || name !== "receive") C.scanner.stop();
    document.body.classList.toggle("home", name === "home" && !problem && !loading);
    C.views.chrome(app);
    document.getElementById("app").replaceChildren(screen);
  };

  // For buttons: show the outcome, then redraw.
  app.run = function (result, successMessage) {
    C.then(result, function (res) {
      C.ui.toast(res.ok ? successMessage : Object.values(res.errors)[0]);
      app.render();
    });
  };
  // Live site: fetch this screen's data again, then draw it. (The demo only needs to draw.)
  var QUICK = { home: 1, contests: 1, schedule: 1, notices: 1 };   // pages drawn at once from what is already here
  var loadedFor = null;
  app.refresh = function () {
    if (!live) return app.render();
    if (loadedFor === "participant" && session.view === "participant" && QUICK[session.page]) {
      // Show what we have, then quietly fetch the newest notices and contests.
      app.render();
      var redraw = function (changed) { if (changed && !loading) app.render(); }, keep = function () { /* keep what is shown */ };
      app.store.refreshPublic().then(redraw, keep);
      // The Contests page also shows the person's own entries, so look for a new invite or a checked payment.
      if (session.page === "contests" && session.me) {
        var statuses = function () { return JSON.stringify(C.views.myContests(app).map(function (x) { return x.status; })); };
        var before = statuses();
        app.store.load("participant").then(function () { redraw(statuses() !== before); }, keep);
      }
      return;
    }
    var mine = ++loads;
    loading = true; problem = null;
    app.render();
    app.store.load(session.view).then(function (me) {
      if (mine !== loads) return;   // the person has already moved on
      if (session.view === "participant") {
        session.me = me ? me.id : null;
        session.newEmail = me ? null : app.store.email;
      }
      loading = false;
      loadedFor = session.view;
      app.render();
    }).catch(function (e) {
      if (mine !== loads) return;
      console.error(e);
      if (!(e && e.rpc && e.code)) C.report("The page could not load", "Could not load. Check your internet and try again.", e);   // the rest is reported by remote.js
      loading = false;
      problem = "Could not load. " + (e && e.code ? e.message : "Check your internet and try again.");
      app.render();
    });
  };
  // For forms: errors stay next to the fields; success shows a message and redraws.
  app.form = function (children, submitLabel, action, successMessage) {
    return C.ui.form(children, submitLabel, action, function () { C.ui.toast(successMessage); app.render(); });
  };
  app.signIn = function (email) {
    var user = app.store.findUserByEmail(email);
    session.me = user ? user.id : null;
    session.newEmail = user ? null : C.text.email(email);
    app.go(user && session.next || "#/pass", true);
  };
  // Google takes the person away from the site and back to its front page, so remember to open their pass then.
  app.signInGoogle = function () {
    if (session.view === "participant") try { sessionStorage.setItem("celencia-after-signin", session.next || "#/pass"); } catch (e) { /* storage blocked */ }
    return app.store.signIn();
  };
  // The only way to change screen. `replace` swaps the current history entry instead of adding one.
  app.go = function (hash, replace) {
    try { history[replace ? "replaceState" : "pushState"]({ inApp: !replace }, "", hash); }
    catch (e) { console.warn("Address not updated", e); }
    readAddress();
    app.refresh();
    window.scrollTo(0, 0);
  };
  // Another section of the organiser page. The data is already loaded, so only redraw.
  app.tab = function (name, part) {
    var hash = name === "home" ? "#/organiser" : "#/organiser/" + name + (part ? "/" + part : "");
    try { history.pushState({ inApp: true }, "", hash); }
    catch (e) { console.warn("Address not updated", e); }
    readAddress();
    session.tab = name;
    session.sub = part || "";
    app.render();
    window.scrollTo(0, 0);
  };
  // Back to the previous screen, or to `fallback` if this screen was opened directly.
  app.back = function (fallback) {
    if (history.state && history.state.inApp) history.back(); else app.go(fallback, true);
  };
  app.openContest = function (id) { app.go("#/contest/" + encodeURIComponent(id)); };
  app.goHome = function () { app.back("#/"); };
  function leave() {
    C.draft.removeAll();
    session.me = session.newEmail = null;
    app.go(session.view === "organiser" ? "#/organiser" : "#/", true);
  }
  app.signOut = function () {
    if (!live) return leave();
    var reload = function () { location.replace(location.pathname); };
    app.store.signOut().then(reload, reload);
  };
  app.resetData = function (state, message) {
    app.store = C.createStore(CONFIG, state, C.storage.save);
    C.storage.save(state);
    session.org = null;
    leave();
    C.ui.toast(message);
  };

  function listen() {
    document.getElementById("brand").addEventListener("click", function () { app.go("#/"); });
    document.getElementById("tab-organiser").addEventListener("click", function () {
      if (session.org) session.org.q = "";   // a fresh visit starts without the last search
      app.go(live && TRUSS_HOME[app.store.role] ||
        (live && (app.store.role === "volunteer" || app.store.role === "helpdesk") ? "#/receive" : "#/organiser"));
    });
    document.getElementById("tab-participant").addEventListener("click", function () {
      app.go(session.me || session.newEmail || (live && app.store.email) ? "#/pass" : "#/signin");
    });
    // Coming back to the signal: send what was saved on the phone.
    window.addEventListener("online", function () { if (app.store.flushKits) app.store.flushKits(); });
    // The camera goes off with the screen, and the receiving page starts it again on a tap.
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && C.scanner.on()) { C.scanner.stop(); if (session.view === "receive") app.render(); }
    });
    window.addEventListener("popstate", function () {
      readAddress();
      app.refresh();
      window.scrollTo(0, 0);
    });
  }
  function broken(e) {
    console.error(e);
    C.report("The site could not start", "The site could not start. Please tell the organisers.", e);
    document.getElementById("app").textContent = "The site could not start. Please tell the organisers.";
  }

  function startDemo() {
    app.store = C.createStore(CONFIG, C.storage.load(CONFIG), C.storage.save);
    listen();
    readAddress();
    app.render();
  }

  function startLive() {
    var strip = document.querySelector(".demo-strip");
    strip.hidden = true;
    var client = supabase.createClient(CONFIG.server.url, CONFIG.server.key, { auth: { flowType: "pkce" } });
    C.report.connect(function (problem) { return client.rpc("report_error", { problem: problem }); });
    app.store = C.createRemoteStore(CONFIG, client);
    // Google sends people back with an error in the address if sign-in was cancelled or refused.
    var failed = (location.search + location.hash).match(/error_description=([^&]+)/);
    readAddress();
    app.render();
    // A phone can lose its signal for a moment: try once more before saying so. An answer from the database is not tried again.
    app.store.start().catch(function (e) {
      if (e && e.rpc && e.code) throw e;
      return new Promise(function (done) { setTimeout(done, 2000); }).then(app.store.start);
    }).then(function () {
      if (failed) {
        var reason = decodeURIComponent(failed[1].replace(/\+/g, " "));
        C.ui.toast(/state/i.test(reason) ? "Sign-in did not finish. Please try again." : "Sign-in failed: " + reason);
        C.report("Sign in with Google failed", "Sign-in failed: " + reason, { message: reason });
      }
      var fresh = "";   // just back from Google: where to go
      try { fresh = sessionStorage.getItem("celencia-after-signin") || ""; sessionStorage.removeItem("celencia-after-signin"); } catch (e) { /* storage blocked */ }
      if (fresh && app.store.email && session.view === "participant" && session.page === "home") {
        try { history.replaceState({ inApp: false }, "", /^#\/(ambassador|volunteer)$/.test(fresh) ? fresh : "#/pass"); } catch (e) { /* address not updated */ }
        readAddress();
      }
      listen();
      app.refresh();
    }).catch(function (e) {
      console.error(e);
      if (!(e && e.rpc && e.code)) C.report("The site could not load", "Could not reach the server. Check your internet and try again.", e);
      loading = false;
      problem = "Could not reach the server. Check your internet and try again.";
      app.render();
    });
  }

  try {
    if (live) startLive(); else startDemo();
  } catch (e) { broken(e); }
})(globalThis.Celenica = globalThis.Celenica || {});
