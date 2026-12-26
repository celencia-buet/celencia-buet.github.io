// Inputs for a contest's own questions. Input names are "info_<id>" so they never clash with others.
(function (C) {
  "use strict";
  C.views = C.views || {};

  C.views.infoFields = function (seg, values) {
    return (seg.fields || []).filter(function (f) { return !f.off; }).map(function (f) {
      var label = f.label + (f.required ? "" : " (optional)");
      var attrs = { value: (values && values[f.id]) || "", placeholder: f.options ? null : f.placeholder };
      return C.ui.field("info_" + f.id, label, attrs, f.options);
    });
  };
  C.views.infoValues = function (seg, formData) {
    var info = {};
    (seg.fields || []).filter(function (f) { return !f.off; }).forEach(function (f) { info[f.id] = formData["info_" + f.id]; });
    return info;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
