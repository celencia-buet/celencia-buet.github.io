// A box for sending one file. It goes to the organisers' Google Drive as soon as it is picked, so the form itself holds nothing.
(function (C) {
  "use strict";
  C.FILE_MAX = 30e6;   // the same in database/23-files.sql. The script in Google allows 35 MB, to leave some room
  C.fileSize = function (n) { return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + " MB" : Math.max(1, Math.round(n / 1000)) + " KB"; };

  // o: { current() gives the file we have or null, send(file) gives a Promise of {ok, errors}, image (only pictures), hint, onSent }
  C.ui.fileField = function (name, label, o) {
    var h = C.ui.h, id = "file-" + name, busy = false;
    var error = h("p", { class: "error", "data-for": name }), body = h("div", { class: "fb" });
    var pick = h("input", { type: "file", id: id, class: "fb-pick", accept: o.image ? "image/jpeg,image/png" : "application/pdf,image/jpeg,image/png" });
    function draw(sending) {
      var f = !sending && o.current();
      body.className = "fb" + (sending ? " busy" : f ? " sent" : "");
      body.replaceChildren.apply(body, sending
        ? [h("div", { class: "fb-text" }, h("b", null, "Sending your file..."), h("small", null, sending.name + ", " + C.fileSize(sending.size) + ". Keep this page open.")), h("div", { class: "fb-bar" }, h("i"))]
        : f ? [h("span", { class: "fb-tick", "aria-hidden": "true" }, "✓"), h("div", { class: "fb-text" }, h("b", null, "We have your file"), h("small", null, f.name + ", " + C.fileSize(f.size))), h("label", { class: "fb-btn quiet", for: id }, "Replace")]
        : [h("div", { class: "fb-text" }, h("b", null, o.image ? "Choose a photo" : "Choose your file"), h("small", null, (o.image ? "JPG or PNG" : "PDF, JPG or PNG") + ", up to 30 MB")), h("label", { class: "fb-btn", for: id }, "Choose")]);
    }
    pick.addEventListener("change", function () {
      var file = pick.files[0];
      pick.value = "";
      if (!file || busy) return;
      error.textContent = "";
      if (!(o.image ? /^image\/(jpeg|png)$/ : /^(application\/pdf|image\/(jpeg|png))$/).test(file.type)) { error.textContent = o.image ? "Choose a JPG or PNG photo." : "Choose a PDF, JPG or PNG file."; return; }
      if (file.size > C.FILE_MAX) { error.textContent = "This file is " + C.fileSize(file.size) + ". The limit is 30 MB."; return; }
      busy = true;
      var form = pick.closest("form"), submit = form && form.querySelector("button[type=submit]");
      if (submit) submit.disabled = true;
      draw(file);
      o.send(file).then(function (res) {
        busy = false;
        if (submit) submit.disabled = false;
        if (!res.ok) error.textContent = Object.values(res.errors)[0];
        draw();
        if (res.ok && o.onSent) o.onSent();
      });
    });
    draw();
    return h("div", { class: "filefield" }, h("p", { class: "ce-label" }, label), o.hint ? h("p", { class: "hint" }, o.hint) : null, pick, body, error);
  };
  // The same file, not to be changed.
  C.ui.fileKept = function (label, file, note) {
    var h = C.ui.h;
    return h("div", { class: "gotfile" }, h("span", { class: "fb-tick", "aria-hidden": "true" }, "✓"),
      h("div", { class: "fb-text" }, h("b", null, label), h("small", null, file.name + ", " + C.fileSize(file.size) + (note ? ". " + note : ""))));
  };
})(globalThis.Celenica = globalThis.Celenica || {});
