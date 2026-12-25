// Admin only, live site: who else has a role (payment checker, station volunteer, help desk, truss desk, test station).
// There can be dozens of people, so it shows how many have each role, and names only for a role or a search.
(function (C) {
  "use strict";
  C.views = C.views || {};

  var ROLES = { admin: "Admin", payments: "Payment checker", volunteer: "Station volunteer", helpdesk: "Help desk",
    truss_desk: "Truss desk", truss_station: "Test station" };
  var SEES = "A station volunteer sees only name, university, CEL ID, T-shirt size and whether the person may collect. " +
    "The help desk sees the same, and can still give kits after the stations close. " +
    "A payment checker sees only the payment details of the contests you tick, and can only confirm or reject. " +
    "A truss desk sees team names and members, and accepts trusses with their weight. A test station calls teams and enters results. " +
    "One account has one role.";
  var MOST = 5;

  function contestName(app, id) { return app.store.segment(id).name; }
  function jobs(app, s) { return s.role !== "payments" ? "" : s.contests ? s.contests.map(function (id) { return contestName(app, id); }).join(", ") : "every contest"; }

  // Role, and for a payment checker the contests.
  function addForm(app, at) {
    var h = C.ui.h;
    var role = C.ui.field("role", "Role", null, ["volunteer", "helpdesk", "payments", "truss_desk", "truss_station"].map(function (r) { return { value: r, label: ROLES[r] }; }));
    var ticks = app.config.segments.map(function (x) { return h("input", { type: "checkbox", value: x.id, "data-contest": x.id }); });
    var which = h("fieldset", { class: "choice", hidden: true }, h("legend", null, "Which contests do they check?"),
      h("div", { class: "ticks" }, app.config.segments.map(function (x, i) { return h("label", null, ticks[i], x.name); })), h("p", { class: "error", "data-for": "contests" }));
    role.addEventListener("change", function () { which.hidden = role.querySelector("select").value !== "payments"; });
    return h("div", { class: "addbox" }, app.form([C.ui.field("email", "Gmail address", { type: "email", placeholder: "name@gmail.com", autocomplete: "off" }), role, which],
      "Give access", function (d) {
        return C.then(app.store.addStaff(d.email, d.role, ticks.filter(function (t) { return t.checked; }).map(function (t) { return t.value; })), function (res) {
          if (res.ok) { at.adding = false; at.role = ""; at.q = C.text.email(d.email); }
          return res;
        });
      }, "Access given"), h("p", { class: "hint" }, "To change someone's contests, add them again. " + SEES));
  }

  C.views.staff = function (app) {
    var h = C.ui.h, org = C.views.organiserState(app);
    var at = org.access || (org.access = { q: "", role: "", adding: false });
    var all = app.store.staff, list = h("div", { class: "found" }), chips = h("div");

    function draw() {
      var q = at.q.trim().toLowerCase();
      chips.replaceChildren(C.ui.chips(Object.keys(ROLES).map(function (r) {
        return [r, ROLES[r] + " " + all.filter(function (s) { return s.role === r; }).length];
      }).filter(function (x) { return !/ 0$/.test(x[1]); }), at.role, function (v) { at.role = at.role === v ? "" : v; draw(); }));
      if (!q && !at.role) return list.replaceChildren();
      var found = all.filter(function (s) { return (!at.role || s.role === at.role) && (s.email + " " + jobs(app, s).toLowerCase()).indexOf(q) >= 0; });
      var rest = found.length - MOST;
      list.replaceChildren.apply(list, (found.length ? found.slice(0, MOST).map(function (s) {
        return h("div", { class: "setrow", "data-staff": s.email }, h("div", null, h("b", null, s.email), h("small", null, (ROLES[s.role] || s.role) + (jobs(app, s) ? ": " + jobs(app, s) : ""))),
          s.email === app.store.email ? h("span", { class: "hint" }, "You") : C.ui.confirmButton("Remove", function () {
            app.run(app.store.removeStaff(s.email), "Access removed");
          }));
      }) : [h("p", { class: "hint" }, "Nobody matches.")]).concat(rest > 0 ? [h("p", { class: "hint" }, rest + " more. Type an address or a contest to narrow it down.")] : []));
    }
    var box = h("input", { type: "search", name: "staff", value: at.q, placeholder: "Find by address or contest", "aria-label": "Find a person", autocomplete: "off",
      oninput: function () { at.q = box.value; draw(); } });
    draw();

    return h("section", { class: "sheet" },
      h("div", { class: "sheet-head" }, h("h2", null, "Who has access"),
        C.ui.button(at.adding ? "Cancel" : "Add a person", function () { at.adding = !at.adding; app.render(); }, at.adding ? "quiet small" : "small")),
      at.adding ? addForm(app, at) : null,
      h("p", null, all.length + (all.length === 1 ? " person." : " people.") + " Tap a role to see who has it."),
      chips, box, list);
  };
})(globalThis.Celenica = globalThis.Celenica || {});
