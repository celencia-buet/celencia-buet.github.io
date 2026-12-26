// Inputs for a contest's own questions. Input names are "info_<id>" so they never clash with others.
(function (C) {
  "use strict";
  C.views = C.views || {};

  // The box for one file question. Without `app` it is only a picture of it, for the editor's preview.
  C.views.sendBox = function (app, seg, f, onSent) {
    return C.ui.fileField("info_" + f.id, f.label + (f.required ? "" : " (optional)"), { hint: f.placeholder, onSent: onSent,
      current: function () { return app ? app.store.myFile(app.session.me, seg.id, f.id) : null; },
      send: function (file) { return app.store.sendFile(app.session.me, seg.id, f.id, f.label, file); } });
  };

  // noFiles: leave out the file questions, for forms that change only the other answers.
  C.views.infoFields = function (seg, values, app, noFiles) {
    return (seg.fields || []).filter(function (f) { return !f.off && !(f.file && noFiles); }).map(function (f) {
      var label = f.label + (f.required ? "" : " (optional)");
      if (f.file) return C.views.sendBox(app, seg, f);
      var attrs = { value: (values && values[f.id]) || "", placeholder: f.options ? null : f.placeholder };
      return C.ui.field("info_" + f.id, label, attrs, f.options);
    });
  };
  C.views.infoValues = function (seg, formData) {
    var info = {};
    (seg.fields || []).filter(function (f) { return !f.off && !f.file; }).forEach(function (f) { info[f.id] = formData["info_" + f.id]; });
    return info;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
