// The only door to the data. Screens call these functions and never edit `state` themselves.
// To move to Supabase, replace this file (and storage.js) and keep the same function names.
(function (C) {
  "use strict";
  C.emptyState = function () { return { users: [], regs: [], nextUser: 1, nextReg: 1 }; };

  C.createStore = function (config, state, onChange) {
    state = state || C.emptyState();
    var ctx = {
      config: config, state: state, api: { state: state },
      changed: function () { if (onChange) onChange(state); }
    };
    ["queries", "universities", "profiles", "deadlines", "contestInfo", "ambassadors", "call", "payments", "checkout", "contestEdit", "files", "solo", "teams", "organiser", "notices", "reports", "receiving", "truss", "volunteers"].forEach(function (name) {
      C.rules[name](ctx);
    });
    return ctx.api;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
