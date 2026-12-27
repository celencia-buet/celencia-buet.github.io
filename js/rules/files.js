// Files people send with a registration or an application. The lookups are used by both; sending and unlocking are the demo's copy
// of database/23-files.sql (nothing is really sent), and js/data/remote.js has the live ones.
// state.files: { id: { id, userId, place (a contest's id, or "call"), field, name, size, driveName, driveId, thumb } }, only the newest of each.
(function (C) {
  "use strict";
  C.driveLink = function (f) { return f && f.driveId ? "https://drive.google.com/file/d/" + encodeURIComponent(f.driveId) + "/view" : ""; };

  C.rules.files = function (ctx) {
    var state = ctx.state, api = ctx.api;
    state.files = state.files || {};
    function all() { return Object.keys(state.files).map(function (k) { return state.files[k]; }); }

    api.file = function (id) { return state.files[id] || null; };
    api.myFile = function (me, place, field) { return all().find(function (f) { return f.userId === me && f.place === place && f.field === field; }) || null; };
    // The answers to file questions, whatever the form says: always the newest file.
    api.withFiles = function (me, seg, info) {
      var out = Object.assign({}, info);
      (seg.fields || []).filter(function (f) { return f.file && !f.off; }).forEach(function (f) { out[f.id] = (api.myFile(me, seg.id, f.id) || {}).id || ""; });
      return out;
    };
    // Confirmed, or past the contest's deadline, means locked, until the admin unlocks it for one replacement.
    api.fileLocked = function (r) { return !!r && !r.filesOpen && (r.payment.status === "verified" || api.deadlineOver(r.segmentId)); };

    api.sendFile = function (me, place, field, label, file) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var r = state.regs.find(function (x) { return x.leaderId === me && x.segmentId === place; }), old = api.myFile(me, place, field);
          if (api.fileLocked(r)) return resolve(C.result.message(r.payment.status === "verified" ? "Your payment is confirmed, so this file is locked. If it is the wrong one, contact the organisers." : api.lockedMessage(place)));
          state.nextFile = (state.nextFile || 0) + 1;
          var id = "file" + state.nextFile, end = file.type === "application/pdf" ? ".pdf" : file.type === "image/png" ? ".png" : ".jpg";
          if (old) delete state.files[old.id];
          state.files[id] = { id: id, userId: me, place: place, field: field, name: file.name, size: file.size, driveName: me + " " + api.user(me).name + ", " + label + end };
          if (r) { r.info = Object.assign({}, r.info); r.info[field] = id; r.filesOpen = false; }
          var a = place === "call" && (state.applicants || []).find(function (x) { return x.userId === me; });
          if (a) a.answers.photo = id;
          ctx.changed();
          resolve(C.result.ok({ file: state.files[id] }));
        }, C.FAKE_SEND === undefined ? 1200 : C.FAKE_SEND);
      });
    };
    api.unlockFiles = function (regId, open) {
      var r = api.reg(regId);
      if (!r) return C.result.message("This entry no longer exists.");
      r.filesOpen = !!open;
      ctx.changed();
      return C.result.ok();
    };

    // One contest's files with who sent them, for the admin. status: the payment's, or "none" before they register.
    api.filesOf = function (place) {
      return all().filter(function (f) { return f.place === place && api.user(f.userId); }).map(function (f) {
        var r = state.regs.find(function (x) { return x.leaderId === f.userId && x.segmentId === place; });
        return Object.assign({ user: api.user(f.userId), reg: r || null, status: r ? r.payment.status : "none" }, f);
      });
    };
    // The list for the checking team, headings first. Everyone who registered is on it, also those without a file.
    api.fileRows = function (segId) {
      var fields = (api.segment(segId).fields || []), files = fields.filter(function (f) { return f.file; }), others = fields.filter(function (f) { return !f.file; });
      var STATUS = { verified: "Confirmed", pending: "Being checked", rejected: "Rejected" };
      return [["CEL ID", "Name", "Team", "University", "Payment"].concat(others.map(function (f) { return f.label; }), files.map(function (f) { return f.label; }))]
        .concat(state.regs.filter(function (r) { return r.segmentId === segId; }).sort(function (a, b) { return (b.payment.status === "verified") - (a.payment.status === "verified"); }).map(function (r) {
          var u = api.user(r.leaderId), info = r.info || {};
          return [u.id, u.name, r.teamName || "", u.university, STATUS[r.payment.status]].concat(others.map(function (f) { return info[f.id] || ""; }),
            files.map(function (f) { var x = api.file(info[f.id]); return x ? C.driveLink(x) || x.driveName : "No file"; }));
        }));
    };
    // Photos of people who are not ambassadors, to be deleted once the results are out. The database decides again.
    api.spare = function () {
      return all().filter(function (f) {
        var a = (state.applicants || (state.callAdmin || {}).list || []).find(function (x) { return (x.userId || x.id) === f.userId; }), code = (api.ambassadorList() || []).find(function (c) { return c.id === f.userId; });
        return f.place === "call" && !(a && a.choice === "yes") && !(code && code.kind === "amb");
      });
    };
    api.dropPhotos = function () {
      var list = api.spare();
      list.forEach(function (f) { delete state.files[f.id]; });
      ctx.changed();
      return C.result.ok({ count: list.length });
    };
    api.driveUrl = function () { return state.driveUrl === undefined ? "demo" : state.driveUrl; };   // "" when the Drive is not connected
  };
})(globalThis.Celenica = globalThis.Celenica || {});
