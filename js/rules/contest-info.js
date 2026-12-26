// The extra questions each contest asks (`fields` in config.js).
(function (C) {
  "use strict";
  C.rules.contestInfo = function (ctx) {
    var api = ctx.api;

    // Error keys are "info_<field id>", the same as the input names on screen.
    // allowBlank: organisers may save an entry while some answers are still missing.
    api.checkInfo = function (seg, input, allowBlank) {
      var errors = {}, value = {};
      (seg.fields || []).forEach(function (f) {
        if (f.off) { if (input && input[f.id]) value[f.id] = input[f.id]; return; }   // not asked any more, an old answer stays
        var v = C.text.collapse(input && input[f.id]);
        if (f.options && v && f.options.indexOf(v) < 0) errors["info_" + f.id] = "Choose one of the options.";
        else if (f.required && !v && !allowBlank) errors["info_" + f.id] = f.file ? "Send this file first." : "This is needed for this contest.";
        value[f.id] = v;
      });
      return { errors: errors, value: value };
    };
    // The link for sending files, or null. Only the person who registered, only once confirmed, only until it closes.
    api.submissionFor = function (userId, reg, now) {
      if (reg.leaderId !== userId || reg.payment.status !== "verified") return null;
      var typed = (ctx.state.forms || {})[reg.segmentId];   // demo: a link pasted by the organiser
      var s = reg.submit || (typed !== undefined ? { url: typed } : api.segment(reg.segmentId).submit);
      if (!s || !/^https:\/\//.test(s.url)) return null;
      if (s.closes && (now || new Date()) > new Date(s.closes)) return null;
      return { url: s.url.replace(/CELID/g, encodeURIComponent(userId)), closes: s.closes || null };
    };
    // Participants may change answers up to the end of config.editAnswersUntil (Dhaka time).
    api.canEditAnswers = function (now) {
      var last = ctx.config.editAnswersUntil;
      return !!last && (now || new Date()) <= new Date(last + "T23:59:59+06:00");
    };
    api.updateAnswers = function (userId, regId, input, now) {
      var r = api.reg(regId);
      if (!r || r.leaderId !== userId) return C.result.message("Only the person who registered can change this.");
      if (!api.canEditAnswers(now)) return C.result.message("The time to change this is over. Contact the organisers.");
      var check = api.checkInfo(api.segment(r.segmentId), api.withFiles(userId, api.segment(r.segmentId), Object.assign({}, r.info, input)));
      if (Object.keys(check.errors).length) return C.result.fields(check.errors);
      r.info = check.value;
      ctx.changed();
      return C.result.ok();
    };
    // Answers as readable text, for the organiser screen, the CSV and the participant.
    api.infoText = function (reg) {
      return (api.segment(reg.segmentId).fields || []).filter(function (f) { return !f.file && reg.info && reg.info[f.id]; })
        .map(function (f) { return f.label + ": " + reg.info[f.id]; }).join(", ");
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
