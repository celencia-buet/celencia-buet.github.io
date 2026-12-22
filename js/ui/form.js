// Inputs and forms. A field's `name` must match the error key returned by the rules.
(function (C) {
  "use strict";
  var h = function () { return C.ui.h.apply(null, arguments); };
  var count = 0;

  C.ui.field = function (name, label, attrs, options) {
    var id = "f" + (++count);
    var input;
    if (options) {
      input = h("select", Object.assign({ id: id, name: name }, attrs),
        h("option", { value: "" }, "Choose"),
        options.map(function (o) {   // text, or {value, label}
          return h("option", { value: o.value || o }, o.label || o);
        }));
      if (attrs && attrs.value) input.value = attrs.value;
    } else input = h(attrs && attrs.rows ? "textarea" : "input", Object.assign({ id: id, name: name }, attrs));   // `rows` makes it several lines
    return h("div", null, h("label", { for: id }, label), input, h("p", { class: "error", "data-for": name }));
  };

  // Two or three big buttons where one is picked. Nothing is picked at first, so nobody sends a guess.
  C.ui.choice = function (name, label, options) {
    return h("fieldset", { class: "choice" }, h("legend", null, label),
      h("div", { class: "picks" }, options.map(function (o) {
        return h("label", null, h("input", { type: "radio", name: name, value: o }), h("span", null, o));
      })),
      h("p", { class: "error", "data-for": name }));
  };

  // Reads its fields, runs `action(values)`, shows errors next to fields, calls onSuccess if ok.
  C.ui.form = function (children, submitLabel, action, onSuccess) {
    var f = h("form", { novalidate: true }, children,
      h("p", { class: "error", "data-for": "form" }),
      h("button", { type: "submit" }, submitLabel));
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var button = f.querySelector("button[type=submit]");
      if (button.disabled) return;
      button.disabled = true;   // no double submits while the server answers
      C.then(action(Object.fromEntries(new FormData(f))), function (res) {
        button.disabled = false;
        var shown = false;
        f.querySelectorAll("[data-for]").forEach(function (p) {
          var key = p.getAttribute("data-for");
          p.textContent = (res.errors && res.errors[key]) || "";
          if (p.textContent) shown = true;
          var input = f.elements[key];
          if (input && input.setAttribute) input.setAttribute("aria-invalid", p.textContent ? "true" : "false");
        });
        if (res.ok) return onSuccess();
        // an error for a field this form does not have still has to be seen
        if (!shown) f.querySelector('[data-for="form"]').textContent = Object.values(res.errors)[0];
      });
    });
    return f;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
