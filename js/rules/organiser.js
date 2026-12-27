// Organiser fixes. These skip participant limits (invites, cutoffs, confirmed entries)
// but never the duplicate rules. In the real site only organisers may call them.
(function (C) {
  "use strict";
  C.rules.organiser = function (ctx) {
    var state = ctx.state, api = ctx.api;

    function done() { ctx.changed(); return C.result.ok(); }
    function accepted(r) { return r.members.filter(function (m) { return m.status === "accepted"; }); }
    function nameTaken(name, segId, regId) {
      return state.regs.some(function (r) {
        return r.id !== regId && r.segmentId === segId && r.teamName && r.teamName.toLowerCase() === name.toLowerCase();
      });
    }
    // Backups. The demo's file only shows how the button works; it cannot be restored.
    api.lastBackup = function () { return { at: state.lastBackupAt || null }; };
    api.makeBackup = function () {
      state.lastBackupAt = new Date().toISOString();
      ctx.changed();
      return { format: "celenica-demo-backup", made_at: state.lastBackupAt, users: state.users, regs: state.regs };
    };

    function teamEntry(regId) {
      var r = api.reg(regId);
      return r && api.segment(r.segmentId).type === "team" ? r : null;
    }

    // Team name, contest answers and payment details. The code stays: the money was asked for with it.
    api.adminUpdateEntry = function (regId, input) {
      var r = api.reg(regId);
      if (!r) return C.result.message("This entry no longer exists.");
      var seg = api.segment(r.segmentId), errors = {}, teamName = r.teamName;
      if (seg.type === "team") {
        teamName = C.text.collapse(input.teamName);
        if (teamName.length < 2) errors.teamName = "Enter a team name.";
        else if (nameTaken(teamName, r.segmentId, r.id)) errors.teamName = "Another team in this contest already has this name.";
      }
      var details = api.checkInfo(seg, api.withFiles(r.leaderId, seg, Object.assign({}, r.info, input.info)), true);
      var typed = C.readPayment(input.payment), pay = api.checkPayment(typed, r.id), amount = Number(input.payment.amount), owed = Number(input.payment.owed);
      Object.assign(errors, details.errors, pay.errors);
      if (typed.trxId && r.payment.second && r.payment.second.trxId === C.text.trxId(typed.trxId)) errors.trxId = "This transaction ID is the second payment of this entry.";
      if (!(amount >= 0 && Math.floor(amount) === amount)) errors.amount = "Enter the amount in taka.";
      if (!(owed >= 0 && Math.floor(owed) === owed)) errors.owed = "Enter the amount in taka, or 0.";
      else if (owed && r.payment.status === "verified") errors.owed = "Undo the confirmation first.";
      if (Object.keys(errors).length) return C.result.fields(errors);
      r.teamName = teamName;
      r.info = details.value;
      Object.assign(r.payment, { method: pay.value.method, sender: pay.value.sender, trxId: pay.value.trxId, to: typed.to, amount: amount, owed: owed });
      return done();
    };

    // Adds someone straight into the team, without an invite.
    api.adminAddMember = function (regId, rawId) {
      var r = teamEntry(regId);
      if (!r) return C.result.message("This is not a team entry.");
      var id = api.normId(rawId);
      if (!api.user(id)) return C.result.message(id + " does not exist.");
      if (api.joined(id, r.segmentId)) return C.result.message(id + " is already in a team for this contest.");
      var others = r.members.filter(function (m) { return m.userId !== id; });
      var taken = others.filter(function (m) { return m.status !== "declined"; }).length;
      if (taken >= api.segment(r.segmentId).maxMembers) return C.result.message("The team is full. Remove someone first.");
      r.members = others.concat({ userId: id, status: "accepted" });
      return done();
    };

    api.adminRemoveMember = function (regId, userId) {
      var r = teamEntry(regId);
      if (!r) return C.result.message("This is not a team entry.");
      if (r.leaderId === userId) return C.result.message("Make someone else the leader first, or delete the entry.");
      r.members = r.members.filter(function (m) { return m.userId !== userId; });
      return done();
    };

    api.adminSetLeader = function (regId, userId) {
      var r = teamEntry(regId);
      if (!r || !accepted(r).some(function (m) { return m.userId === userId; }))
        return C.result.message("Only someone who has joined the team can lead it.");
      r.leaderId = userId;
      return done();
    };

    // Same type only. Invites are dropped and answers cleared, because contests ask different things.
    api.adminMoveEntry = function (regId, segId) {
      var r = api.reg(regId), target = api.segment(segId);
      if (!r || target.type !== api.segment(r.segmentId).type || segId === r.segmentId)
        return C.result.message("Choose another contest of the same type.");
      var members = accepted(r);
      if (members.length > target.maxMembers) return C.result.message(target.name + " allows only " + target.maxMembers + " people.");
      var busy = members.find(function (m) { return api.joined(m.userId, segId); });
      if (busy) return C.result.message(busy.userId + " is already registered for " + target.name + ".");
      if (r.teamName && nameTaken(r.teamName, segId, r.id)) return C.result.message("That team name is taken in " + target.name + ".");
      r.segmentId = segId;
      r.members = members;
      r.info = {};
      return done();
    };

    // A closed contest takes no new registrations. Existing ones are untouched.
    api.setContestOpen = function (segId, open) {
      if (api.segment(segId).type === "removed") return C.result.message("Unknown contest.");
      if (open && api.segment(segId).tba) return C.result.message("Add this contest's details first. It is still TBA.");
      if (open && api.deadlineOver(segId)) return C.result.message("Its deadline, " + C.text.date(api.deadline(segId)) + ", is over. Choose a later one under Details and form first.");
      if (open && !api.shownNumbers(segId).length) return C.result.message("Add a payment number for this contest first.");
      state.closed = state.closed || {};
      state.closed[segId] = !open;
      return done();
    };

    api.adminDeleteEntry = function (regId) {
      var r = api.reg(regId);
      if (!r) return C.result.message("This entry no longer exists.");
      state.regs.splice(state.regs.indexOf(r), 1);
      return done();
    };

    // For clearing duplicate profiles. The ID is not given to anyone else afterwards.
    api.adminDeleteProfile = function (userId) {
      var user = api.user(userId);
      if (!user) return C.result.message("Unknown participant.");
      if (api.holdsCode(userId))
        return C.result.message("This person holds an ambassador or club code. Remove the code first.");
      var busy = state.regs.some(function (r) {
        return r.leaderId === userId || r.members.some(function (m) { return m.userId === userId && m.status === "accepted"; });
      });
      if (busy) return C.result.message("This person is in an entry. Remove them from it or delete it first.");
      state.regs.forEach(function (r) { r.members = r.members.filter(function (m) { return m.userId !== userId; }); });
      state.users.splice(state.users.indexOf(user), 1);
      if (state.kits) delete state.kits[userId];
      return done();
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
