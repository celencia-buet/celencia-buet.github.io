// Organiser: the full backup button (card under Settings) and the reminder on Home.
// The file is rebuilt into a database with tools/restore.html.
(function (C) {
  "use strict";
  C.views = C.views || {};

  function day(date) { return date.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }); }
  // { days: whole days since, text: "today at 11:05 pm" }, or null when there is no backup yet.
  function age(at) {
    if (!at) return null;
    var then = new Date(at), days = Math.round((Date.parse(day(new Date())) - Date.parse(day(then))) / 86400000);
    var time = then.toLocaleTimeString("en-US", { timeZone: "Asia/Dhaka", hour: "numeric", minute: "2-digit" });
    return { days: days, text: days <= 0 ? "today at " + time : days === 1 ? "yesterday" : days + " days ago" };
  }

  function download(app) {
    Promise.resolve(app.store.makeBackup()).then(function (data) {
      var stamp = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Dhaka" }).replace(/:/g, "").replace(" ", "-").slice(0, 15);
      var a = C.ui.h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" })),
        download: "celencia-backup-" + stamp + ".json" });
      a.click();
      URL.revokeObjectURL(a.href);
      C.ui.toast("Backup downloaded. Move it to your private Drive folder.");
      app.render();
    }).catch(function (e) {
      console.error(e);
      C.ui.toast("The backup failed. Check your internet and try again.");
    });
  }

  C.views.backupCard = function (app) {
    var h = C.ui.h, info = app.store.lastBackup(), last = info && age(info.at);
    return h("section", { class: "sheet menu-card", "data-menu": "backup" }, h("h2", null, "Backup"),
      h("p", { class: "hint" }, info
        ? "Everything in one file, to rebuild the database if it is lost. It holds personal details, so keep it private. " +
          (last ? "Last backup " + last.text + "." : "No backup yet.")
        : "Run database/10-backup.sql in Supabase to switch this on."),
      info ? C.ui.button("Download full backup", function () { download(app); }) : null);
  };

  // For Home. `row` is set when a backup is due (none today), `note` otherwise.
  C.views.backupReminder = function (app) {
    var info = app.store.lastBackup();
    if (!info || !app.store.state.users.length) return {};
    var last = age(info.at);
    if (last && last.days <= 0) return { note: "Last backup " + last.text + "." };
    return { row: [true, last ? "Last backup " + last.text : "No backup yet", "", "Back up"], go: function () { download(app); } };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
