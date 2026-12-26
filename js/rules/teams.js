// Team registration, invites and leaving.
(function (C) {
  "use strict";
  C.rules.teams = function (ctx) {
    var state = ctx.state, api = ctx.api;

    function inviteProblem(leaderId, memberId, segId) {
      if (memberId === leaderId) return "You are already in the team. Add only your teammates.";
      if (!api.user(memberId)) return memberId + " does not exist. Ask your teammate to sign up first.";
      if (api.joined(memberId, segId)) return memberId + " is already in a team for this contest.";
      return null;
    }

    // After registration closes only an organiser changes teams. Declining an invite is always allowed.
    api.teamsLocked = function () { return !!ctx.config.closes && new Date() > ctx.config.closes; };
    var LOCKED = "Registration is closed, so teams cannot change now. Contact the organisers.";

    api.joinedCount = function (r) { return r.members.filter(function (m) { return m.status === "accepted"; }).length; };
    // A team with fewer people joined than its contest needs.
    api.tooFew = function (r) {
      var seg = api.segment(r.segmentId);
      return seg.type === "team" && api.joinedCount(r) < (seg.minMembers || 1);
    };
    api.smallTeams = function () {
      return state.regs.filter(function (r) { return r.payment.status !== "rejected" && api.tooFew(r); });
    };

    // Everything about a team registration except the payment.
    function checkTeam(leaderId, segId, input) {
      var seg = api.segment(segId);
      if (!api.user(leaderId) || seg.type !== "team") return C.result.message("Unknown participant or segment.");
      if (!api.isOpen(segId)) return C.result.message("This contest is not open for registration.");
      if (api.joined(leaderId, segId)) return C.result.message("You are already in a team for this contest.");
      var errors = {};
      var teamName = C.text.collapse(input.teamName);
      if (teamName.length < 2) errors.teamName = "Enter a team name.";
      else if (state.regs.some(function (r) {
        return r.segmentId === segId && r.teamName && r.teamName.toLowerCase() === teamName.toLowerCase();
      })) errors.teamName = "Another team in this contest already has this name.";

      var ids = (input.memberIds || []).map(api.normId).filter(Boolean);
      var problem = null;
      if (new Set(ids).size !== ids.length) problem = "You entered the same ID twice.";
      else if (ids.length > seg.maxMembers - 1) problem = "A team can have at most " + seg.maxMembers + " people.";
      else if (ids.length + 1 < (seg.minMembers || 1)) problem = "A team needs at least " + seg.minMembers + " people.";
      else ids.some(function (id) { problem = inviteProblem(leaderId, id, segId); return problem; });
      if (problem) errors.members = problem;

      var details = api.checkInfo(seg, api.withFiles(leaderId, seg, input.info));
      Object.assign(errors, details.errors);
      return { ok: !Object.keys(errors).length, errors: errors, teamName: teamName, ids: ids, info: details.value };
    }

    // Before paying: would this be accepted? Saves nothing.
    api.checkRegistration = function (me, segId, entry, now) {
      var res = api.segment(segId).type === "team" ? checkTeam(me, segId, entry) : api.checkSolo(me, segId, entry.info);
      if (res.errors && res.errors.form) return res;
      var errors = Object.assign({}, res.errors), code = api.checkRefCode(entry.refCode, me, segId, now);
      if (code.error) errors.refCode = code.error;
      return Object.keys(errors).length ? C.result.fields(errors) : C.result.ok();
    };

    // Used by registerHeld (checkout.js), which sets what was paid.
    api.registerTeam = function (leaderId, segId, input, now) {
      var seg = api.segment(segId), team = checkTeam(leaderId, segId, input);
      if (team.errors && team.errors.form) return team;
      var pay = api.checkPayment(input.payment), code = api.checkRefCode(input.payment && input.payment.refCode, leaderId, segId, now);
      var errors = Object.assign({}, team.errors, pay.errors, code.error ? { refCode: code.error } : null);
      if (Object.keys(errors).length) return C.result.fields(errors);

      pay.value.discount = api.discountFor(code.refCode, seg.fee);
      pay.value.amount = seg.fee - pay.value.discount;
      var members = [{ userId: leaderId, status: "accepted" }].concat(
        team.ids.map(function (id) { return { userId: id, status: "invited" }; }));
      var r = { id: state.nextReg++, segmentId: segId, leaderId: leaderId, teamName: team.teamName,
                members: members, payment: pay.value, info: team.info, refCode: code.refCode };
      api.holdToken(r);
      state.regs.push(r);
      ctx.changed();
      return C.result.ok({ reg: r });
    };

    api.invite = function (leaderId, regId, rawId) {
      var r = api.reg(regId);
      if (!r || r.leaderId !== leaderId) return C.result.message("Only the team leader can add members.");
      if (api.teamsLocked()) return C.result.message(LOCKED);
      var id = api.normId(rawId);
      var problem = inviteProblem(leaderId, id, r.segmentId);
      var active = r.members.filter(function (m) { return m.status !== "declined"; });
      if (!problem && active.some(function (m) { return m.userId === id; })) problem = id + " is already invited.";
      if (!problem && active.length >= api.segment(r.segmentId).maxMembers) problem = "The team is full.";
      if (problem) return C.result.message(problem);
      r.members = r.members.filter(function (m) { return m.userId !== id; });
      r.members.push({ userId: id, status: "invited" });
      ctx.changed();
      return C.result.ok();
    };

    // Takes back an invite nobody has answered, which frees the place.
    api.withdrawInvite = function (leaderId, regId, userId) {
      var r = api.reg(regId);
      if (!r || r.leaderId !== leaderId) return C.result.message("Only the team leader can withdraw an invite.");
      if (api.teamsLocked()) return C.result.message(LOCKED);
      var m = r.members.find(function (x) { return x.userId === userId && x.status === "invited"; });
      if (!m) return C.result.message("This invite has already been answered.");
      r.members.splice(r.members.indexOf(m), 1);
      ctx.changed();
      return C.result.ok();
    };

    api.respondInvite = function (userId, regId, accept) {
      var r = api.reg(regId);
      var m = r && r.members.find(function (x) { return x.userId === userId && x.status === "invited"; });
      if (!m) return C.result.message("This invitation is no longer open.");
      if (accept && api.teamsLocked()) return C.result.message(LOCKED);
      if (accept && api.joined(userId, r.segmentId)) return C.result.message("You are already in a team for this contest.");
      m.status = accept ? "accepted" : "declined";
      ctx.changed();
      return C.result.ok();
    };

    api.leaveTeam = function (userId, regId) {
      var r = api.reg(regId);
      if (!r || r.leaderId === userId) return C.result.message("The leader cannot leave the team.");
      if (r.payment.status === "verified")
        return C.result.message("The team is confirmed. Contact the organisers to change it.");
      if (api.teamsLocked()) return C.result.message(LOCKED);
      r.members = r.members.filter(function (m) { return m.userId !== userId; });
      ctx.changed();
      return C.result.ok();
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
