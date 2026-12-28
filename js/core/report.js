// Tells the admin when the site breaks for someone (17-history-errors.sql). Loaded early, so it also hears
// problems in the files after it. Live site only: the demo never connects it, so nothing is saved or sent.
// Ordinary refusals ("Enter a valid number", "This contest is full") are not errors and never come here.
(function (C) {
  "use strict";
  var KEY = "celencia-errors", MAX = 10;   // MAX: waiting to be sent, and also sent from one page load
  var send = null, waiting = [], seen = {}, count = 0, busy = false;

  // Database answers that are part of normal use: a rule said no, no access, already used, or a file not run yet.
  var NORMAL = { P0001: 1, "42501": 1, "23505": 1, PGRST202: 1, "42883": 1 };
  var ACTIONS = { register: "Registering did not go through", register_with_code: "Registering did not go through",
    check_registration: "Registration details could not be checked", create_profile: "The profile could not be made",
    update_profile: "The profile could not be saved", resubmit_payment: "Payment details could not be sent",
    cancel_rejected: "A registration could not be cancelled", invite: "A team invite could not be sent",
    withdraw_invite: "An invite could not be withdrawn", respond_invite: "A team invite could not be answered",
    leave_team: "Leaving a team did not work", update_answers: "Contest answers could not be saved",
    set_payment_status: "A payment could not be confirmed or rejected", public_info: "The site could not load its details",
    my_page: "My pass could not load", my_role: "The site could not check who signed in", kit_list: "The receiving list could not load",
    give_kit: "A kit could not be marked as given", truss_accept: "A truss could not be accepted", truss_result: "A truss result could not be saved",
    admin_data: "The admin page could not load", apply_ambassador: "An ambassador application could not be saved",
    apply_volunteer: "A volunteer application could not be saved", admin_select_volunteers: "A volunteer could not be selected",
    admin_save_contest: "A contest could not be saved", admin_set_code_mode: "The code switch could not be saved",
    hold_registration: "Registration details could not be checked", register_held: "Registering did not go through",
    file_ticket: "A file could not be sent", file_received: "A file reached the Drive but was not saved here",
    admin_publish_call: "The ambassador results could not be published", admin_backup: "The backup could not be made" };
  var PAGES = { "": "Home", contests: "Contests", ambassador: "Call for ambassadors", volunteer: "Volunteer form", schedule: "Schedule", notices: "Notices", signin: "Sign in", pass: "My pass",
    receive: "Scan screen", "truss/desk": "Truss desk", "truss/station": "Test station", board: "Big screen", organiser: "Admin, Home" };
  var TABS = { pay: "Payments", people: "People", contests: "Contests", receive: "Receiving", truss: "Truss", codes: "Ambassadors",
    notices: "Notices", more: "Settings" };

  function action(rpc) { return ACTIONS[rpc] || "The site's request \"" + String(rpc || "unknown").replace(/_/g, " ") + "\" failed"; }

  // The page in words. IDs in the address are left out.
  function page(hash, config) {
    var path = String(hash || "").replace(/^#\/?/, "").split("?")[0];
    var contest = path.match(/^contest\/(.+)$/), tab = path.match(/^organiser\/([a-z]+)/);
    if (contest) {
      var seg = ((config && config.segments) || []).filter(function (s) { return s.id === contest[1]; })[0];
      return "Contest page" + (seg ? ", " + seg.name : "");
    }
    if (tab) return "Admin, " + (TABS[tab[1]] || tab[1]);
    if (/^manage\//.test(path)) return "Admin, Manage " + (/^manage\/entry/.test(path) ? "entry" : "person");
    return PAGES[path] || "Home";
  }

  // "Chrome, Android". Only the kind of browser and system, no version or model.
  function device(ua) {
    ua = String(ua || "");
    var os = /iPhone|iPod/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
      : /CrOS/.test(ua) ? "Chromebook" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "unknown system";
    var browser = /FBAN|FBAV|FB_IAB/.test(ua) ? "Facebook app" : /Instagram/.test(ua) ? "Instagram app" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
      : /Edg/.test(ua) ? "Edge" : /OPR|Opera/.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome"
      : /Safari/.test(ua) ? "Safari" : "unknown browser";
    return browser + ", " + os;
  }

  function normal(error) { return !!(error && NORMAL[error.code]); }

  // For whoever fixes it: the message, the code, the place in the files, and which copy of the site it was.
  function detail(error) {
    error = error || {};
    var home = typeof location === "undefined" ? "" : location.origin + "/";
    var stack = String(error.stack || "").split("\n").filter(function (l) { return /:\d+/.test(l); }).slice(0, 5)
      .map(function (l) { return l.split(home).join("").replace(/\?[^:)\s]*/g, "").trim(); });
    var made = typeof document === "undefined" ? NaN : Date.parse(document.lastModified);
    return [(error.name && error.name !== "Error" ? error.name + ": " : "") + (error.message || "No message"), error.code ? "code " + error.code : "", error.rpc ? "database function " + error.rpc : ""]
      .concat(stack, made ? "Site files from " + new Date(made).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "")
      .filter(Boolean).join("\n").slice(0, 1500);
  }

  function stored() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function keep() {
    try { if (waiting.length) localStorage.setItem(KEY, JSON.stringify(waiting)); else localStorage.removeItem(KEY); }
    catch (e) { /* storage blocked or full: they are sent if the page stays open */ }
  }

  // One at a time. Without signal they wait on the device until there is some.
  function flush() {
    if (!send || busy || !waiting.length) return;
    busy = true;
    var item = waiting[0], body = Object.assign({}, item, { ago: Math.max(0, Math.round((Date.now() - item.at) / 1000)) });
    delete body.at;
    var done = function (sent) {
      busy = false;
      if (!sent) return;
      waiting.shift();
      keep();
      flush();
    };
    send(body).then(function (r) { done(!r || !r.error || !!r.error.code); }, function () { done(false); });
  }

  // title: what went wrong, in plain words. saw: what the person was shown. error: what was caught.
  // It must never throw, because it is called while something else is already failing.
  C.report = function (title, saw, error) {
    try {
      if (normal(error)) return;
      var message = String((error && (error.message || error.name)) || "").slice(0, 300);
      var where = page(C.report.hash ? C.report.hash() : "", typeof CONFIG === "undefined" ? null : CONFIG);
      var key = title + "|" + where + "|" + message;
      if (seen[key] || count >= MAX || waiting.length >= MAX) return;   // once per page load is enough
      seen[key] = true;
      count++;
      waiting.push({ title: title, page: where, saw: saw || "", message: message, detail: detail(error),
        device: device(typeof navigator === "undefined" ? "" : navigator.userAgent), at: Date.now() });
      if (send) keep();
      flush();
    } catch (e) { console.error("Could not report", e); }
  };
  C.report.connect = function (sender) {
    send = sender;
    waiting = stored().concat(waiting).slice(0, MAX);
    keep();
    flush();
    if (typeof window !== "undefined") window.addEventListener("online", flush);
    setInterval(flush, 60000);
  };
  C.report.normal = normal;
  C.report.action = action;
  C.report.page = page;
  C.report.device = device;

  // Whatever nobody caught, if it came from the site's own files (browser add-ons cause errors too).
  if (typeof window === "undefined" || !window.addEventListener) return;
  C.report.hash = function () { return location.hash; };
  var ours = function (text) { return !!text && String(text).indexOf(location.origin + "/") >= 0; };
  window.addEventListener("error", function (e) {
    if (e.error && (ours(e.filename) || ours(e.error.stack))) C.report("Something on the page stopped working", "Nothing was shown. A button or part of the page may not have responded.", e.error);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    if (r && !/^(AbortError|NotAllowedError)$/.test(r.name) && ours(r.stack))
      C.report("Something on the page stopped working", "Nothing was shown. A button or part of the page may not have responded.", r);
  });
})(globalThis.Celenica = globalThis.Celenica || {});
