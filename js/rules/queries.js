// Read-only lookups used by the other rule files.
// Every rule file receives `ctx` = { config, state, changed, api } and adds functions to ctx.api.
(function (C) {
  "use strict";
  C.rules = C.rules || {};
  C.result = {
    ok: function (extra) { return Object.assign({ ok: true }, extra); },
    fields: function (errors) { return { ok: false, errors: errors }; },   // errors next to inputs
    message: function (msg) { return { ok: false, errors: { form: msg } }; }  // one general error
  };

  C.rules.queries = function (ctx) {
    var config = ctx.config, state = ctx.state, api = ctx.api;

    api.user = function (id) { return state.users.find(function (u) { return u.id === id; }); };
    api.reg = function (id) { return state.regs.find(function (r) { return r.id === id; }); };
    // Saved data can point at a segment that has since been removed from config.js.
    api.segment = function (id) {
      return config.segments.find(function (s) { return s.id === id; }) ||
        { id: id, name: "Removed segment (" + id + ")", type: "removed", fee: 0, maxMembers: 1 };
    };
    // Demo: closed contests are in state.closed. Live: the database sends `open` with the contest.
    api.isOpen = function (segId) {
      var seg = api.segment(segId);
      return !seg.tba && seg.open !== false && !(state.closed || {})[segId] && !api.deadlineOver(segId);
    };
    api.findUserByEmail = function (email) {
      var e = C.text.email(email);
      return state.users.find(function (u) { return u.email === e; });
    };
    // Lets a leader type "4" or "cel-0004".
    api.normId = function (s) {
      var t = C.text.ascii(s).toUpperCase().replace(/\s/g, "");
      if (/^\d+$/.test(t)) t = config.idPrefix + t.padStart(4, "0");
      return t;
    };
    // The registration a person has actually joined in a segment.
    api.joined = function (userId, segId) {
      return state.regs.find(function (r) {
        return r.segmentId === segId && r.members.some(function (m) {
          return m.userId === userId && m.status === "accepted";
        });
      });
    };
    api.invitesFor = function (userId, segId) {
      return state.regs.filter(function (r) {
        return r.segmentId === segId && !api.deadlineOver(segId) && r.members.some(function (m) {
          return m.userId === userId && m.status === "invited";
        });
      });
    };
    // What a person sees next to a contest: verified | pending | rejected | invited | null (not registered).
    api.statusFor = function (userId, segId) {
      var r = api.joined(userId, segId);
      if (r) return r.payment.status;
      return api.invitesFor(userId, segId).length ? "invited" : null;
    };
    // Every registration a person is in or invited to.
    api.regsOf = function (userId) {
      return state.regs.filter(function (r) {
        return r.members.some(function (m) { return m.userId === userId && m.status !== "declined"; });
      });
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
