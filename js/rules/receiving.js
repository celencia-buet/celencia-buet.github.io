// Event day receiving: who may collect, which station they go to, and marking a kit as given.
// The pure helpers at the top are used by the screens in both modes. The functions below them are
// the offline demo; on the live site remote.js asks the database (database/14-receiving.sql).
(function (C) {
  "use strict";

  function digits(id) { return Number(String(id).replace(/\D/g, "")) || 0; }

  // plan: [{ university, from, station }]. A large university is split by the number in the ID:
  // the line with the highest "from" that is not above the number wins. Null means any station.
  function stationOf(plan, university, id) {
    var n = digits(id), best = null;
    (plan || []).forEach(function (p) {
      if (p.university === university && (p.from || 0) <= n && (!best || (p.from || 0) >= (best.from || 0))) best = p;
    });
    return best ? best.station : null;
  }

  // Splits the people due a kit evenly. A university stays together unless it is bigger than a station's
  // share (and than 20 people); then it is cut into equal parts by ID number. Biggest part first, to the
  // emptiest station.
  function propose(people, stations) {
    var byUni = {};
    people.forEach(function (p) { (byUni[p.university] = byUni[p.university] || []).push(digits(p.id)); });
    var share = people.length / stations, parts = [];
    Object.keys(byUni).sort().forEach(function (uni) {
      var ids = byUni[uni].sort(function (a, b) { return a - b; });
      var k = ids.length > Math.max(20, share * 1.15) ? Math.min(stations, Math.ceil(ids.length / share)) : 1;
      for (var i = 0; i < k; i++) {
        var start = Math.round(i * ids.length / k), end = Math.round((i + 1) * ids.length / k);
        parts.push({ university: uni, from: i ? ids[start] : 0, count: end - start });
      }
    });
    var load = [];
    for (var s = 0; s < stations; s++) load.push(0);
    return parts.sort(function (a, b) { return b.count - a.count; }).map(function (part) {
      var at = load.indexOf(Math.min.apply(null, load));
      load[at] += part.count;
      return { university: part.university, from: part.from, station: at + 1 };
    });
  }

  // People due a kit: may collect, or already collected.
  function due(p) { return p.paid === "yes" || !!p.at; }

  // The plan's lines with how many people each one covers, for the organiser's split view.
  function parts(plan, people) {
    return (plan || []).map(function (line) {
      var next = plan.filter(function (x) { return x.university === line.university && x.from > line.from; })
        .sort(function (a, b) { return a.from - b.from; })[0];
      var count = people.filter(function (p) {
        var n = digits(p.id);
        return due(p) && p.university === line.university && n >= line.from && (!next || n < next.from);
      }).length;
      return { university: line.university, from: line.from, to: next ? next.from - 1 : null, station: line.station,
               count: count, split: line.from > 0 || !!next };
    }).sort(function (a, b) { return a.university.localeCompare(b.university) || a.from - b.from; });
  }

  // Everything the counters show. data = { settings: { stations, plan }, people: [...] }.
  function tally(data, sizes) {
    var people = data.people, stations = [];
    for (var n = 1; n <= data.settings.stations; n++) stations.push({ station: n, due: 0, given: 0, universities: [] });
    var out = { stations: stations, due: 0, given: 0, desk: 0, unassigned: 0,
                sizes: sizes.map(function (s) { return { size: s, total: 0, left: 0 }; }) };
    people.forEach(function (p) {
      if (!due(p)) return;
      out.due++;
      var home = stations[p.assigned - 1];
      if (home) home.due++; else out.unassigned++;
      var shirt = out.sizes[sizes.indexOf(p.tshirt)];
      if (shirt) { shirt.total++; if (!p.at) shirt.left++; }
      if (!p.at) return;
      out.given++;
      if (p.station === 0) out.desk++;
      else if (stations[p.station - 1]) stations[p.station - 1].given++;
    });
    (data.settings.plan || []).forEach(function (line) {
      var s = stations[line.station - 1];
      if (s && s.universities.indexOf(line.university) < 0) s.universities.push(line.university);
    });
    return out;
  }

  // Kits left on a volunteer's desk: those sent to the station, less those given there.
  // The help desk (0) sees all that remain.
  function left(data, station) {
    var t = tally(data, []);
    if (!station) return t.due - t.given;
    var s = t.stations[station - 1];
    return s ? Math.max(0, s.due - s.given) : 0;
  }

  C.receiving = { stationOf: stationOf, propose: propose, parts: parts, tally: tally, left: left, due: due };

  C.rules.receiving = function (ctx) {
    var state = ctx.state, api = ctx.api;

    function settings() {
      return Object.assign({ stations: 10, plan: [], qr: false, sizes_locked: false, closed_at: null }, state.receiving);
    }
    function kits() { return state.kits || (state.kits = {}); }
    function paid(id) {
      if (api.volunteerIds().indexOf(id) >= 0) return "yes";   // a selected volunteer
      var mine = state.regs.filter(function (r) {
        return r.members.some(function (m) { return m.userId === id && m.status === "accepted"; });
      });
      return mine.some(function (r) { return r.payment.status === "verified"; }) ? "yes" : mine.length ? "pending" : "no";
    }
    function person(u) {
      var kit = kits()[u.id];
      return { id: u.id, name: u.name, university: u.university, tshirt: u.tshirt, paid: paid(u.id),
               assigned: stationOf(settings().plan, u.university, u.id),
               station: kit ? kit.station : null, at: kit ? kit.at : null, mine: !!kit };
    }
    function find(code) {
      var u = api.user(api.normId(code));
      return u ? person(u) : null;
    }

    api.sizesLocked = function () { return settings().sizes_locked; };
    // The demo has no signal to lose, so nothing ever waits.
    api.kitQueue = function () { return { waiting: 0, online: true, stopped: "", problems: [] }; };
    api.flushKits = api.dismissKitProblem = api.onKits = function () {};
    api.kitData = function () {
      return { role: "admin", settings: settings(),
               people: state.users.map(person).sort(function (a, b) { return a.name.localeCompare(b.name); }) };
    };
    api.loadKits = function () { return api.kitData(); };
    api.kitCheck = function (code) { return { settings: settings(), person: find(code) }; };
    api.giveKit = function (code, station, at) {
      var p = find(code), s = settings();
      var no = function (why) { return { result: "refused", why: why, person: p }; };
      if (!p) return no("unknown");
      if (p.at) return { result: "again", person: p };
      at = at || new Date().toISOString();
      if (s.closed_at && station !== 0 && at >= s.closed_at) return no("closed");
      if (p.paid !== "yes") return no("unpaid");
      kits()[p.id] = { station: station, at: at };
      ctx.changed();
      return { result: "given", person: find(code) };
    };
    api.undoKit = function (code) {
      var p = find(code);
      if (!p) return C.result.message("This ID does not exist.");
      delete kits()[p.id];
      ctx.changed();
      return C.result.ok({ person: find(code) });
    };
    api.setReceiving = function (changes) {
      var next = settings();
      ["stations", "plan", "qr", "sizes_locked"].forEach(function (k) { if (changes[k] !== undefined) next[k] = changes[k]; });
      if (!(next.stations >= 1 && next.stations <= 50)) return C.result.message("Stations can be 1 to 50.");
      next.plan = next.plan.filter(function (p) { return p.station >= 1 && p.station <= next.stations; });
      if (changes.closed !== undefined) next.closed_at = changes.closed ? next.closed_at || new Date().toISOString() : null;
      state.receiving = next;
      ctx.changed();
      return C.result.ok();
    };
    api.myKit = function (id) {
      var u = api.user(id);
      if (!u) return null;
      var p = person(u), s = settings();
      return { qr: s.qr, paid: p.paid, assigned: p.assigned, station: p.station, at: p.at,
               closed: !!s.closed_at, sizes_locked: s.sizes_locked };
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
