// Sends a file to the organisers' Google Drive, through their script in Google (drive-upload/celencia-drive.gs).
// The database gives a signed ticket first and checks the script's signed proof afterwards. Live site only.
(function (C) {
  "use strict";
  function base64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result.slice(r.result.indexOf(",") + 1)); };
      r.onerror = function () { reject(new Error("The file could not be read")); };
      r.readAsDataURL(file);
    });
  }
  // text/plain without a sign-in is a plain request, which Google answers from any site. That is also why there is no percentage.
  function post(ticket, body) {
    return fetch(ticket.url, { method: "POST", credentials: "omit", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ t: ticket.t, s: ticket.s }) + "\n" + body })
      .then(function (r) { return r.json(); });
  }
  // The script's answer: { ok, proof, file, size, folder } or { ok: false, error }. The same ticket can be sent again without
  // saving twice, so a dropped connection gets one more try.
  C.askDrive = function (ticket, file) {
    return (file ? base64(file) : Promise.resolve("")).then(function (body) {
      return post(ticket, body).catch(function () {
        return new Promise(function (go) { setTimeout(go, 1500); }).then(function () { return post(ticket, body); });
      });
    });
  };

  // A small square picture for the admin's list, or "" if the browser cannot make one.
  C.thumb = function (file) {
    return new Promise(function (resolve) {
      var img = new Image(), url = URL.createObjectURL(file), end = function (x) { URL.revokeObjectURL(url); resolve(x); };
      img.onload = function () {
        try {
          var c = document.createElement("canvas"), side = Math.min(img.naturalWidth, img.naturalHeight);
          c.width = c.height = 144;
          c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 3, side, side, 0, 0, 144, 144);
          end(c.toDataURL("image/jpeg", 0.7));
        } catch (e) { end(""); }
      };
      img.onerror = function () { end(""); };
      img.src = url;
    });
  };
})(globalThis.Celenica = globalThis.Celenica || {});
