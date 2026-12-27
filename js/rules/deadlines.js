// When things lock. Each contest has its own deadline (seg.closes), and the whole event has one hard deadline (the final day).
//   up to the contest's deadline: people sign up, invite, join, leave and change their answers themselves
//   then, up to the final day:    only the admin changes things, for people who ask. A rejected payment can still be sent again
//   after the final day:          no more requests. The admin still can, after pressing Change it anyway
// Participants are not told the final day: the live site sends it only to the admin and to someone who has to pay again.
// Dates are YYYY-MM-DD and count to the end of that day in Dhaka. A sent file also locks when its payment is confirmed (files.js).
(function (C) {
  "use strict";
  C.now = C.now || function () { return new Date(); };

  C.rules.deadlines = function (ctx) {
    var state = ctx.state, api = ctx.api;
    function over(day) { return !!day && C.now() > new Date(day + "T23:59:59+06:00"); }
    function isDay(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + "T00:00:00+06:00")); }

    api.finalDay = function () { return state.finalDay || ctx.config.finalDay || ""; };
    // The live site only says whether it is over (config.finalOver).
    api.finalOver = function () { return ctx.config.finalOver === undefined ? over(api.finalDay()) : ctx.config.finalOver; };
    // A contest without its own date runs to the final day.
    api.deadline = function (segId) { return api.segment(segId).closes || api.finalDay(); };
    api.deadlineOver = function (segId) { return over(api.deadline(segId)); };
    // Whether this person can still sign up. Someone who was already paying gets one more hour to send the details.
    api.takes = function (me, segId, now) {
      if (api.isOpen(segId)) return true;
      var last = api.deadline(segId), t = (now || C.now()).getTime();
      return state.holds.some(function (x) { return x.userId === me && x.segId === segId && x.until > t - 86400000; }) &&
        (!last || t < new Date(last + "T23:59:59+06:00").getTime() + 3600000);
    };
    // "open", "ask" (only through the organisers) or "final".
    api.stage = function (segId) { return api.finalOver() ? "final" : api.deadlineOver(segId) ? "ask" : "open"; };
    api.lockedMessage = function (segId) {
      return api.finalOver() ? "Changes are closed." : "The deadline for this contest is over. To change something, contact the organisers.";
    };

    // Error text for a contest's deadline, or null. Empty is allowed while the contest is TBA.
    api.deadlineProblem = function (day, live) {
      if (!day) return live ? "Choose the last day for this contest." : null;
      if (!isDay(day)) return "Choose a date.";
      if (api.finalDay() && day > api.finalDay()) return "This is after the hard deadline, " + C.text.date(api.finalDay()) + ". Choose an earlier day, or move the hard deadline first.";
      return null;
    };
    api.setFinalDay = function (day) {
      if (!isDay(day)) return C.result.fields({ day: "Choose a date." });
      var late = ctx.config.segments.filter(function (s) { return s.closes && s.closes > day; });
      if (late.length) return C.result.fields({ day: late.map(function (s) { return s.name; }).join(", ") + (late.length === 1 ? " has" : " have") + " a later deadline. Change that first." });
      state.finalDay = day;
      ctx.changed();
      return C.result.ok();
    };
    // Invites nobody has answered.
    api.unanswered = function (r) { return r.members.filter(function (m) { return m.status === "invited"; }).length; };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
