// The real data, in Supabase. It has the same function names as the demo store (store.js), so the screens
// do not care which one they use. Reads work on a local copy loaded for the current screen. Every change is
// a database function call (see database/1-setup.sql), which returns a Promise, then reloads the copy.
(function (C) {
  "use strict";

  // Puts the database's contests and settings in the shape of config.js.
  C.applyServerConfig = function (config, info) {
    var s = info.settings;
    config.eventName = s.event_name;
    config.idPrefix = s.id_prefix;
    config.payNumbers = [];           // demo only: the real ones come when someone pays
    config.codeMode = s.code_mode || "now";   // 22-contest-editor.sql
    config.laterText = s.later_text || "";
    config.registrationWindow = "";   // demo only: the real dates are below
    config.finalDay = "";             // demo only: participants are not told it (24-deadlines.sql)
    config.finalOver = !!s.final_over;
    config.opens = s.registration_opens && new Date(s.registration_opens);
    config.universities = info.universities;
    config.notices = (info.notices || []).map(function (n) {
      return { id: n.id, heading: n.heading || n.text || "", body: n.body || "", important: !!n.important, madeAt: n.made_at };
    });
    config.call = info.call ? { opens: info.call.opens, closes: info.call.closes, published: !!info.call.published, page: info.call.page || {} } : null;
    config.volunteersOpen = !!s.volunteers_open;   // 25-volunteers.sql
    config.segments = info.contests.map(function (c) {
      return { id: c.id, name: c.name, type: c.type, fee: c.fee, maxMembers: c.max_members, minMembers: c.min_members,
               open: c.open, seats: c.seat_limit, seatsTaken: c.seats_taken == null ? null : c.seats_taken, date: c.date_text, venue: c.venue, about: c.about, rules: c.rules, fields: c.fields,
               closes: c.closes || "", tba: !!c.tba, tool: c.tool || null };
    });
  };

  function profile(p) {
    return { id: p.id, email: p.email, name: p.name, phone: p.phone, university: p.university,
             studentId: p.student_id, tshirt: p.tshirt };
  }

  function second(p) { return p ? { method: p.method, sender: p.sender, trxId: p.trx, to: p.to, amount: p.amount } : null; }

  // Emptied, not replaced: the rules hold on to this same object.
  function clearFiles(state) { Object.keys(state.files).forEach(function (k) { delete state.files[k]; }); }

  // What a participant may see: their profile, their entries and their teammates' IDs.
  function fromMyPage(state, d) {
    var users = {}, me = d.profile && profile(d.profile);
    if (me) users[me.id] = me;
    state.regs = d.entries.map(function (e) {
      var leader = e.members.find(function (m) { return m.leader; });
      e.members.forEach(function (m) {
        if (!users[m.id]) users[m.id] = { id: m.id, name: m.name || "Teammate" };
      });
      var p = e.payment;
      return { id: e.id, segmentId: e.contest, leaderId: leader.id, teamName: e.team_name, info: e.info, refCode: e.ref_code || "",
               hasToken: !!e.has_token,
               submit: e.submit_url ? { url: e.submit_url, closes: e.submit_until } : null,
               members: e.members.map(function (m) { return { userId: m.id, status: m.status }; }),
               payment: { status: p.status, method: p.method, sender: p.sender, trxId: p.trx_id, amount: p.amount, to: p.to || "",
                 discount: p.discount || 0, later: !!p.later, owed: p.owed || 0, second: second(p.second), numbers: p.numbers || [] }, filesOpen: !!p.files_open };
    });
    // Only someone who has to send a payment again is told the hard deadline.
    state.finalDay = d.entries.map(function (e) { return e.payment.final_day; }).filter(Boolean)[0] || "";
    state.users = Object.keys(users).map(function (k) { return users[k]; });
    state.myAmbassador = d.ambassador || null;
    clearFiles(state);
    (d.files || []).forEach(function (f) { state.files[f.id] = { id: f.id, userId: me.id, place: f.place, field: f.field, name: f.name, size: f.size }; });
    return me;
  }

  function fromAdmin(state, d) {
    // IDs are random, so list people in the order they signed up.
    state.users = d.profiles.slice().sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; }).map(profile);
    state.regs = d.entries.map(function (e) {
      return { id: e.id, segmentId: e.contest_id, leaderId: e.leader, teamName: e.team_name, info: e.info, refCode: e.ref_code || "",
               hasToken: !!e.has_token,
               members: e.members.map(function (m) { return { userId: m.id, status: m.status }; }),
               payment: { status: e.pay_status, method: e.pay_method, sender: e.pay_sender, trxId: e.pay_trx, amount: e.pay_amount,
                          to: e.pay_to || "", discount: e.discount || 0, later: !!e.later, owed: e.owed || 0, second: second(e.pay2) }, filesOpen: !!e.files_open };
    });
  }

  // Database errors name the input they belong to in `details`.
  function failure(error) {
    if (error.code === "23505") return C.result.message("Someone else just used that. Reload the page and try again.");
    if (!error.code) {
      // Something a person did was not saved. (Reads that repeat by themselves are not reported: a weak signal is normal.)
      C.report(C.report.action(error.rpc), "Could not reach the server. Check your internet and try again.", error);
      return C.result.message("Could not reach the server. Check your internet and try again.");
    }
    var field = /^[A-Za-z_][A-Za-z0-9_]*$/.test(error.details || "") ? error.details : "form";
    var res = { ok: false, errors: {} };
    res.errors[field] = error.message;
    return res;
  }

  C.createRemoteStore = function (config, client) {
    var state = C.emptyState();
    var store = C.createStore(config, state);   // the read functions: lookups, stats, duplicates, CSV
    var view = "participant";
    store.role = null;     // "admin", "payments", "volunteer", "helpdesk", "truss_desk", "truss_station", "vol_manager" or null
    store.email = null;    // signed-in Google address
    store.queue = [];      // payments, for a payment checker
    store.staff = [];      // organisers, for the admin

    function call(name, args) {
      return client.rpc(name, args).then(function (r) {
        if (r.error) {
          r.error.rpc = name;
          // The database itself failed. Its ordinary refusals are left out (js/core/report.js).
          if (r.error.code) C.report(C.report.action(name), r.error.message, r.error);
          throw r.error;
        }
        return r.data;
      });
    }

    store.self = null;     // who is signed in as an organiser, for the header: { id, name }, or null if they have no ID

    store.start = function () {
      return call("public_info").then(function (info) {
        C.applyServerConfig(config, info);
        return client.auth.getSession();
      }).then(function (r) {
        if (r.error) throw r.error;
        var s = r.data.session;
        store.email = s ? s.user.email.toLowerCase() : null;
        if (!s) return null;
        return call("my_role").then(function (role) {
          store.role = role;
          if (!role) return null;
          // An organiser can be on the organiser page without ever opening their pass, so ask who they are for the header.
          return call("my_page").then(function (d) {
            store.self = d.profile ? { id: d.profile.id, name: d.profile.name } : null;
          }, function () { store.self = null; });
        });
      });
    };

    // Loads what the screen needs. Resolves to the caller's profile on participant screens.
    store.load = function (which) {
      // A volunteer who opens the organiser address gets the scan screen, so load what that needs.
      if (which === "organiser" && /^(volunteer|helpdesk)$/.test(store.role)) which = "receive";
      view = which;
      // The truss screens and the big screen fetch what they show themselves, and keep fetching it.
      if (/^(desk|station|board)$/.test(which) || (which === "organiser" && /^truss_/.test(store.role))) return Promise.resolve(null);
      if (!store.email) return Promise.resolve(null);
      if (which === "receive")
        return /^(admin|volunteer|helpdesk)$/.test(store.role) ? store.loadKits().then(function () { return null; }) : Promise.resolve(null);
      if (which !== "organiser") {
        var kit = call("my_kit").catch(function () { return null; });   // missing before 14-receiving.sql
        var fresh = call("public_info").catch(function () { return null; });   // seats left, closing time
        var mine = config.call ? call("my_call").catch(function () { return null; }) : Promise.resolve(null);
        var page = call("my_page");
        // Only BUET people can apply, so only they are always asked about. The admin can add anyone, and a volunteer has a kit,
        // so others are asked about only when they have one. Missing before 25-volunteers.sql.
        var vol = page.then(function (d) {
          if (!d.profile) return null;
          return (/\(BUET\)$/.test(d.profile.university) ? Promise.resolve(true) : kit.then(function (k) { return !!k && k.paid === "yes"; }))
            .then(function (ask) { return ask ? call("my_volunteer").catch(function () { return null; }) : null; });
        });
        return Promise.all([page, kit, fresh, mine, vol]).then(function (r) {
          state.myVol = r[4];
          if (r[2]) C.applyServerConfig(config, r[2]);
          state.myKit = r[1];
          state.myCall = r[3];
          return fromMyPage(state, r[0]);
        });
      }
      if (store.role === "admin") {
        var queue = call("admin_new_universities").catch(function () { return []; });   // missing before 7-universities.sql
        var ambassadors = call("admin_ambassadors").catch(function () { return null; });   // missing before 8-ambassadors.sql
        var info = call("public_info").catch(function () { return null; });   // contests may have been closed elsewhere
        var backup = call("admin_last_backup").then(function (at) { return { at: at }; })
          .catch(function () { return null; });   // missing before 10-backup.sql
        var kits = store.loadKits().then(function () { return true; }, function () { return false; });   // missing before 14-receiving.sql
        var errors = call("admin_new_errors").catch(function () { return 0; });   // missing before 17-history-errors.sql
        var applied = call("admin_applications").catch(function () { return null; });   // missing before 18-ambassador-call.sql
        var forms = call("admin_forms").catch(function () { return null; });
        var numbers = call("admin_numbers").catch(function () { return null; });   // missing before 20-payments.sql
        var files = call("admin_files").catch(function () { return null; });   // missing before 23-files.sql
        var final = call("admin_final_day").catch(function () { return ""; });   // missing before 24-deadlines.sql
        var vols = call("admin_volunteers").catch(function () { return null; });   // missing before 25-volunteers.sql
        return Promise.all([call("admin_data"), call("list_staff"), queue, ambassadors, info, backup, kits, errors, applied, forms, numbers, files, final, vols]).then(function (r) {
          state.volAdmin = r[13] && volunteers(r[13]);
          state.finalDay = r[12] || "";
          state.noNumbers = !r[10];
          state.discount = r[10] ? r[10].discount : 0;
          state.numbers = {};
          config.segments.forEach(function (x) { state.numbers[x.id] = []; });
          (r[10] ? r[10].numbers : []).forEach(function (n) { (state.numbers[n.contest] = state.numbers[n.contest] || []).push({ method: n.method, number: n.number, shown: n.shown }); });
          state.callAdmin = r[8] && { opens: r[8].setup.opens_at, closes: r[8].setup.closes_at, published: r[8].setup.published_at,
            formUrl: r[8].setup.form_url || "", list: r[8].list };
          state.forms = r[9];
          state.newErrors = r[7];
          state.hasKits = r[6];
          if (r[4]) C.applyServerConfig(config, r[4]);
          fromAdmin(state, r[0]);
          state.ambassadorList = r[3];
          store.staff = r[1];
          state.newUnis = r[2];
          state.lastBackup = r[5];
          state.noFiles = !r[11];
          state.driveUrl = (r[11] && r[11].url) || "";
          clearFiles(state);
          ((r[11] || {}).files || []).forEach(function (f) {
            state.files[f.id] = { id: f.id, userId: f.who, place: f.place, field: f.field, name: f.name, driveName: f.drive_name, size: f.size, driveId: f.drive, folder: f.folder, thumb: f.thumb || "" };
          });
          return null;
        });
      }
      if (store.role === "vol_manager") return call("admin_volunteers").then(function (d) { state.volAdmin = volunteers(d); return null; });
      if (store.role === "payments") return call("payment_queue").then(function (q) { store.queue = q; return null; });
      return Promise.resolve(null);
    };

    store.signIn = function () {
      return client.auth.signInWithOAuth({ provider: "google",
        options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
    };
    store.signOut = function () { store.forgetKits(); C.draft.removeAll(); return client.auth.signOut(); };
    C.remoteKits(store, call, C.phoneDisk);
    var kitData = store.kitData;
    // On the organiser page, an empty answer means the database file has not been run.
    store.kitData = function () { return view === "organiser" && !state.hasKits ? null : kitData(); };
    store.myKit = function () { return state.myKit || null; };
    store.sizesLocked = function () { return !!(state.myKit && state.myKit.sizes_locked); };
    store.setReceiving = function (changes) {
      return change("admin_set_receiving", { changes: changes });
    };

    // A change: call, reload, answer in the same {ok, errors} shape as the demo.
    function change(name, args, extra) {
      return call(name, args).then(function (data) {
        var done = function () { return C.result.ok(extra ? extra(data) : null); };
        // The change is saved even if reloading fails, so still report success.
        return store.load(view).then(done, done);
      }, missing);
    }
    // A function that is not there yet means the newest database file has not been run.
    function missing(error) {
      if (error.code === "PGRST202" || error.code === "42883")
        return C.result.message("Run the newest file in the database folder (30-messenger-groups.sql) in Supabase first.");
      return failure(error);
    }
    function paymentArgs(d) { var p = C.readPayment(d); return { method: p.method, sender: p.sender, trx_id: p.trxId, paid_to: p.to }; }

    store.createProfile = function (d) {
      return change("create_profile", { name: d.name, phone: d.phone, university: d.university,
        student_id: d.studentId, tshirt: d.tshirt }, function (code) { return { user: { id: code } }; });
    };
    store.updateProfile = function (id, d) {
      return change("update_profile", { name: d.name, phone: d.phone, tshirt: d.tshirt,
        university: d.university || null, student_id: d.studentId === undefined ? null : d.studentId });
    };
    // Registering, in two steps (20-payments.sql). The clock on the phone may be wrong, so the database sends the seconds left.
    function entryArgs(seg, d) {
      return { contest: seg, team_name: d.teamName || null, member_ids: d.memberIds.filter(Boolean), info: d.info };
    }
    store.checkCode = function (me, seg, code) {
      return call("check_code", { contest: seg, ref_code: code }).then(function (d) { return C.result.ok(d); }, missing);
    };
    store.holdRegistration = function (me, seg, d) {
      return call("hold_registration", Object.assign(entryArgs(seg, d), { ref_code: d.refCode || "" })).then(function (x) {
        return C.result.ok({ hold: { until: Date.now() + x.seconds * 1000, fee: x.fee, discount: x.discount, code: x.code, numbers: x.numbers, free: !!x.free, later: x.later || "" } });
      }, missing);
    };
    store.registerHeld = function (me, seg, d, payment) {
      return change("register_held", Object.assign(entryArgs(seg, d), paymentArgs(payment)), function (x) { return { owed: x.owed }; });
    };
    store.cancelHold = function (me, seg) { return call("cancel_hold", { contest: seg }).then(function () { return C.result.ok(); }, missing); };
    store.payRest = function (me, entry, d) { return change("pay_rest", Object.assign({ entry: entry }, paymentArgs(d))); };
    store.invite = function (me, entry, id) { return change("invite", { entry: entry, member_id: id }); };
    store.withdrawInvite = function (me, entry, id) { return change("withdraw_invite", { entry: entry, member_id: id }); };
    store.respondInvite = function (me, entry, accept) { return change("respond_invite", { entry: entry, accept: accept }); };
    store.leaveTeam = function (me, entry) { return change("leave_team", { entry: entry }); };
    store.resubmitPayment = function (me, entry, d) {
      return change("resubmit_payment", Object.assign({ entry: entry }, paymentArgs(d)));
    };
    store.cancelRejected = function (me, entry) { return change("cancel_rejected", { entry: entry }); };
    store.updateAnswers = function (me, entry, info) { return change("update_answers", { entry: entry, info: info }); };

    // Checking payments is the busiest job, so only the changed one is updated here, without reloading everything.
    store.setPaymentStatus = function (entry, status) {
      var reg = state.regs.find(function (r) { return r.id === entry; });
      var queued = store.queue.find(function (p) { return p.entry === entry; });
      // Bringing back a rejected payment may or may not get its code place again. Only the database knows.
      if (reg && reg.payment.status === "rejected") return change("set_payment_status", { entry: entry, status: status });
      return call("set_payment_status", { entry: entry, status: status }).then(function () {
        if (reg) {
          reg.payment.status = status;
          if (status === "rejected") reg.hasToken = false;
        }
        if (queued) queued.status = status;
        return C.result.ok();
      }, function (error) {
        var res = failure(error);   // for example someone else checked it first, so show what is really there
        return store.load(view).then(function () { return res; }, function () { return res; });
      });
    };
    // Files (23-files.sql, js/data/drive.js): a ticket from the database, the file to the Drive, the Drive's proof to the database.
    // Only then is the old file put in the trash. If that last step fails it only leaves an extra file in the Drive.
    function unreachable() { return C.result.message("Could not reach Google Drive. Check your internet and try again."); }
    store.sendFile = function (me, place, field, label, file) {
      return Promise.all([call("file_ticket", { place: place, field: field, file_name: file.name, size: file.size }), place === "call" ? C.thumb(file) : ""]).then(function (r) {
        return C.askDrive(r[0], file).then(function (got) {
          if (!got.ok) return C.result.message(got.error);
          return call("file_received", { file: r[0].id, drive_id: got.file, folder_id: got.folder, size: got.size, proof: got.proof, thumb: r[1] || null }).then(function (trash) {
            if (trash) C.askDrive(trash).catch(function () { /* an extra file stays */ });
            var old = store.myFile(me, place, field), reg = state.regs.find(function (x) { return x.leaderId === me && x.segmentId === place; });
            if (old) delete state.files[old.id];
            state.files[r[0].id] = { id: r[0].id, userId: me, place: place, field: field, name: file.name, size: got.size };
            if (reg) { reg.info = Object.assign({}, reg.info); reg.info[field] = r[0].id; reg.filesOpen = false; }
            return C.result.ok({ file: state.files[r[0].id] });
          }, missing);
        }, function (e) { C.report("A file could not reach the Drive", "Could not reach Google Drive.", e); return unreachable(); });
      }, missing);
    };
    store.unlockFiles = function (entry, open) { return change("admin_unlock_files", { entry: entry, is_open: open }); };
    store.setDrive = function (url, key) { return change("admin_set_drive", { url: url, key: key }); };
    store.checkDrive = function () {
      return call("admin_drive_ping").then(function (t) {
        return C.askDrive(t).then(function (got) {
          if (!got.ok) return C.result.message(/not allowed/.test(got.error) ? "The Drive answered, but the KEY is not the same. Paste it again." : got.error);
          if (!got.proof) return C.result.message("The script in Google is an older version. Paste the newest one and deploy a new version.");
          return call("admin_drive_pong", { id: t.id, proof: got.proof }).then(function (good) { return good ? C.result.ok() : C.result.message("The Drive's answer was not right. Paste the KEY again."); });
        }, unreachable);
      }).catch(missing);
    };
    store.dropPhotos = function () {
      var n = 0;
      function next() {
        return call("admin_drop_photos").then(function (t) {
          if (!t) return n;
          return C.askDrive(t).then(function (got) {
            if (!got.ok) throw { code: "P0001", message: got.error };
            return call("admin_photos_dropped", { t: t.t, s: t.s, proof: got.proof }).then(function (k) { n += k; return k ? next() : n; });
          });
        });
      }
      return next().then(function () { return store.load(view); }).then(function () { return C.result.ok({ count: n }); }, missing);
    };

    // null while 20-payments.sql has not been run.
    store.setNumber = function (seg, method, number, shown) { return change("admin_set_number", { contest: seg, method: method || null, number: number, is_shown: shown !== false }); };
    store.removeNumber = function (seg, method, number) { return change("admin_remove_number", { contest: seg, method: method, number: number }); };
    store.setDiscount = function (amount) { return change("admin_set_discount", { amount: String(amount).trim() === "" ? null : Number(amount) }); };
    store.setCodeMode = function (mode, amount, words) {
      return change("admin_set_code_mode", { mode: mode, amount: mode === "now" && String(amount).trim() !== "" ? Math.round(Number(amount)) : null, words: words || "" });
    };
    // The same checks as the demo first, so every mistake shows at once. The database checks again.
    store.saveContest = function (id, d, ready) {
      var checked = store.checkContest(id, d, ready);
      return checked.ok ? change("admin_save_contest", { contest: id, details: checked.details, ready: !!ready }) : checked;
    };
    store.setFinalDay = function (day) { return day ? change("admin_set_final_day", { day: day }) : C.result.fields({ day: "Choose a date." }); };
    store.setContestOpen = function (id, open) {
      return change("admin_set_contest_open", { contest: id, is_open: open }, function () {
        config.segments.forEach(function (s) { if (s.id === id) s.open = open; });
        return null;
      });
    };
    // Notices come with the public information. refreshPublic fetches it again quietly, and says if anything changed.
    store.notices = function () { return config.notices || []; };
    store.refreshPublic = function () {
      var shown = function () { return JSON.stringify([config.notices, config.segments, config.call]); }, before = shown();
      return call("public_info").then(function (info) {
        C.applyServerConfig(config, info);
        return shown() !== before;
      });
    };
    store.addNotice = function (heading, body, important) {
      return change("admin_add_notice", { heading: heading, body: body || "", important: !!important });
    };
    store.removeNotice = function (id) { return change("admin_remove_notice", { notice: id }); };
    store.addStaff = function (email, role, contests) {
      return change("add_staff", Object.assign({ email: email, role: role }, /^(payments|vol_manager)$/.test(role) ? { contests: contests || [] } : {}));
    };
    store.removeStaff = function (email) { return change("remove_staff", { email: email }); };

    // The truss contest (15-truss.sql). Reads return a Promise of the data, changes one of {ok, errors}.
    // A weak signal can leave a request hanging, so give up after a while. Sending it again is safe.
    function soon(name, args) {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { reject({ code: "", message: "Timed out", rpc: name }); }, 15000);
        call(name, args).then(function (d) { clearTimeout(timer); resolve(d); }, function (e) { clearTimeout(timer); reject(e); });
      });
    }
    function send(name, args, wrap) {
      return soon(name, args).then(function (d) { return C.result.ok(wrap ? wrap(d) : null); }, missing);
    }
    store.trussBoard = function () { return soon("truss_board"); };
    store.myTruss = function () { return soon("my_truss"); };
    store.trussFind = function (number) { return soon("truss_find", { truss: number }); };
    store.trussStation = function (station) { return soon("truss_station", { at_station: station }); };
    store.trussAdmin = function () { return soon("admin_truss"); };
    store.trussAccept = function (number, grams) { return send("truss_accept", { truss: number, grams: grams }, function (d) { return d; }); };
    store.trussUndo = function (number) { return send("truss_undo", { truss: number }); };
    store.trussCall = function (station, number) { return send("truss_call", { at_station: station, truss: number }); };
    store.trussAway = function (station, number) { return send("truss_away", { at_station: station, truss: number }); };
    store.trussResult = function (station, number, kg, mm) {
      return send("truss_result", { at_station: station, truss: number, kg: kg, mm: mm });
    };
    store.trussFix = function (number, kg, mm) { return send("truss_fix", { truss: number, kg: kg, mm: mm }); };
    store.trussSet = function (changes) { return send("admin_truss_set", { changes: changes }); };
    store.trussGiveIds = function () { return send("admin_truss_ids", {}, function (made) { return { made: made }; }); };
    store.trussMove = function (number, station, asNext) {
      return send("admin_truss_move", { truss: number, to_station: station, as_next: asNext });
    };
    store.trussShare = function (apply) { return send("admin_truss_share", { apply: apply }, function (moves) { return { moves: moves }; }); };

    // The call for ambassadors (18-ambassador-call.sql, 19-ambassador-questions.sql).
    store.myCall = function () {
      var m = state.myCall;
      return m ? { year: m.year, why: m.why, answers: m.answers || {}, formUrl: m.form_url || "", result: m.result || null } : null;
    };
    store.applyAmbassador = function (me, d) {
      var problems = C.callProblems(d);   // shows them all at once; the database checks again
      return Object.keys(problems).length ? C.result.fields(problems) : change("apply_ambassador", { answers: C.callAnswers(d) });
    };
    store.setCallPage = function (d) {
      return change("admin_set_call", { changes: { page: { get: d.page_get, todo: d.page_todo, email: d.page_email, fb: d.page_fb, phones: d.page_phones } } });
    };
    store.callAdmin = function () { return state.callAdmin || null; };
    // Marking people is quick work on a long list, so only the marked one changes here, without reloading everything.
    store.chooseApplicant = function (id, choice) {
      return call("admin_choose", { member_id: id, choice: choice }).then(function () {
        var a = state.callAdmin.list.find(function (x) { return x.id === id; });
        if (a) a.choice = choice;
        return C.result.ok();
      }, missing);
    };
    store.publishCall = function (places) {
      return change("admin_publish_call", { places: Number(places) || 0 }, function (n) { return { selected: n }; });
    };
    store.setCallDates = function (opens, closes) {
      return change("admin_set_call", { changes: { opens: opens ? opens + "T00:00:00+06:00" : "", closes: closes ? closes + "T23:59:59+06:00" : "" } });
    };
    store.formUrl = function (key) {
      return (key === "call" ? state.callAdmin && state.callAdmin.formUrl : (state.forms || {})[key]) || "";
    };
    store.setForm = function (key, url) {
      return key === "call" ? change("admin_set_call", { changes: { form_url: url } }) : change("admin_set_form", { contest: key, form_url: url });
    };

    // Volunteers (25-volunteers.sql). Every change by the admin answers with the fresh lists, so nothing else is loaded again.
    function volunteers(d) {
      return { open: d.open, events: d.events, list: d.list.map(function (v) { return Object.assign({}, v, { studentId: v.student_id }); }) };
    }
    function changeVolunteers(name, args) {
      return call(name, args).then(function (d) { state.volAdmin = volunteers(d); config.volunteersOpen = d.open; return C.result.ok(); }, missing);
    }
    store.volunteersOpen = function () { return !!config.volunteersOpen; };
    store.volunteer = function () { return state.myVol || null; };
    store.applyVolunteer = function (me, d) {
      var problems = C.volProblems(d);
      return Object.keys(problems).length ? C.result.fields(problems) : change("apply_volunteer", { answers: C.volAnswers(d) });
    };
    store.volunteerDetails = function (me, d) {   // 32-volunteer-details.sql
      var problems = C.volDetailProblems(d);
      return Object.keys(problems).length ? C.result.fields(problems) : change("my_volunteer_details", { answers: { section: d.section || "", facebook: d.facebook || "" } });
    };
    store.volunteerAdmin = function () { return state.volAdmin || null; };
    store.openVolunteers = function (open) { return changeVolunteers("admin_open_volunteers", { is_open: open }); };
    store.selectVolunteers = function (event, ids, pick) { return changeVolunteers("admin_select_volunteers", { event: event, people: ids, pick: pick }); };
    store.setVolunteer = function (id, event) { return changeVolunteers("admin_set_volunteer", { person: id, event: event || null }); };   // 31-manage-volunteers.sql
    store.setGroup = function (event, link) { return changeVolunteers("admin_set_group", { event: event, link: link || "" }); };

    store.ambassadorFor = function () { return state.myAmbassador || null; };
    // The counters are worked out from the loaded entries, so they follow a payment check at once.
    store.ambassadorList = function () {
      if (state.ambassadorList === null) return null;
      return (state.ambassadorList || []).map(function (a) {
        return Object.assign({}, a, { kind: a.kind || "amb", club: a.club || "", used: store.tokensUsed(a.code),
          confirmed: store.tokensUsed(a.code, null, function (r) { return r.payment.status === "verified"; }) });
      });
    };
    // The club values are sent only for a club, so ambassador codes work before 9-clubs.sql is run.
    store.addAmbassador = function (id, uses, code, kind, club) {
      var args = { member_id: id, uses: Number(uses) || 0, custom: code };
      if (kind === "club") Object.assign(args, { uses: String(uses).trim() === "" ? null : Number(uses) || 0,
        holder_kind: "club", club_name: club });
      return change("admin_add_ambassador", args, function (made) { return { code: made }; });
    };
    store.updateAmbassador = function (code, uses, active, amount) {
      var a = (state.ambassadorList || []).find(function (x) { return x.code === code; });
      var none = uses === null || String(uses).trim() === "";
      if (none && !(a && a.kind === "club")) return C.result.message("Enter a number of places.");
      return change("admin_update_ambassador", { amb: code, uses: none ? null : Number(uses), is_active: active,
        amount: amount === null || amount === undefined || String(amount).trim() === "" ? null : Number(amount) });
    };
    store.removeAmbassador = function (code) { return change("admin_remove_ambassador", { amb: code }); };

    // null means 10-backup.sql has not been run. makeBackup gives the whole database.
    store.lastBackup = function () { return state.lastBackup || null; };
    store.makeBackup = function () {
      return call("admin_backup").then(function (data) {
        state.lastBackup = { at: data.made_at };
        return data;
      });
    };

    // The History and Errors screens (17-history-errors.sql) ask for what they show each time they open.
    // filter: person (CEL ID), entry, kind, by_who, before. Empty ones are left out.
    store.history = function (filter) {
      var args = {};
      Object.keys(filter || {}).forEach(function (k) { if (filter[k]) args[k] = filter[k]; });
      return call("admin_history", args);
    };
    store.errors = function (person) { return call("admin_errors", person ? { person: person } : {}); };
    store.fixError = function (id, fixed) {
      return call("admin_fix_error", { problem: id, fixed: fixed }).then(function () { return C.result.ok(); }, missing);
    };

    store.newUniversities = function () { return state.newUnis || []; };
    store.approveUniversity = function (name, newName) {
      return change("admin_approve_university", { uni: name, new_name: newName });
    };
    store.mergeUniversity = function (name, into) {
      return change("admin_merge_university", { uni: name, into_uni: into });
    };
    store.adminUpdateProfile = function (id, d) {
      return change("admin_save_profile", { id: id, email: d.email, name: d.name, phone: d.phone,
        university: d.university, student_id: d.studentId, tshirt: d.tshirt });
    };
    store.adminDeleteProfile = function (id) { return change("admin_delete_profile", { id: id }); };
    store.adminUpdateEntry = function (entry, d) {
      return change("admin_fix_entry", Object.assign({ entry: entry, team_name: d.teamName || null, info: d.info }, paymentArgs(d.payment),
        { amount: Number(d.payment.amount), still_owed: Number(d.payment.owed) }));
    };
    store.adminAddMember = function (entry, id) { return change("admin_add_member", { entry: entry, member_id: id }); };
    store.adminRemoveMember = function (entry, id) { return change("admin_remove_member", { entry: entry, member_id: id }); };
    store.adminSetLeader = function (entry, id) { return change("admin_set_leader", { entry: entry, member_id: id }); };
    store.adminMoveEntry = function (entry, contest) { return change("admin_move_entry", { entry: entry, contest: contest }); };
    store.adminDeleteEntry = function (entry) { return change("admin_delete_entry", { entry: entry }); };

    return store;
  };
})(globalThis.Celenica = globalThis.Celenica || {});
