// One person, one ID. All duplicate checks for profiles are here.
(function (C) {
  "use strict";
  C.rules.profiles = function (ctx) {
    var config = ctx.config, state = ctx.state, api = ctx.api, text = C.text;

    // selfId: the profile being edited, so it does not count as its own duplicate.
    api.checkProfile = function (input, selfId) {
      var errors = {};
      var email = text.email(input.email);
      var name = text.collapse(input.name);
      var phone = text.phone(input.phone);
      var typed = text.collapse(input.university);
      var university = api.findUniversity(typed) || typed;
      var studentId = text.studentId(input.studentId);
      var self = selfId && api.user(selfId), same = self && self.studentId === studentId && self.university === university;
      var others = state.users.filter(function (u) { return u.id !== selfId; });

      if (!text.isEmail(email)) errors.email = "Enter a valid email address.";
      else if (others.some(function (u) { return u.email === email; })) errors.email = "This email already has a profile.";
      if (name.length < 3) errors.name = "Enter your full name.";
      if (!phone) errors.phone = "Enter an 11 digit Bangladeshi mobile number.";
      else if (others.some(function (u) { return u.phone === phone; }))
        errors.phone = "This phone number is already used by another ID.";
      if (!university) errors.university = "Choose your university.";
      else if (!api.findUniversity(university) && university.length < 6)
        errors.university = "Type the full name of your university.";
      if (!studentId) errors.studentId = "Enter your student ID.";
      else if (university && !same && others.some(function (u) {
        return text.university(u.university) === text.university(university) &&
          (u.studentId === studentId || (/(^|\()BUET\)?$/.test(university) && text.buetId(u.studentId) === text.buetId(studentId)));
      })) errors.studentId = "This student ID from your university is already registered.";
      if (config.tshirtSizes.indexOf(input.tshirt) < 0) errors.tshirt = "Choose a T-shirt size.";
      return { errors: errors, value: { email: email, name: name, phone: phone, university: university,
                                        studentId: studentId, tshirt: input.tshirt } };
    };

    api.createProfile = function (input) {
      var check = api.checkProfile(input);
      if (Object.keys(check.errors).length) return C.result.fields(check.errors);
      var user = Object.assign({ id: config.idPrefix + String(state.nextUser++).padStart(4, "0") }, check.value);
      api.queueUniversity(user.university);
      state.users.push(user);
      ctx.changed();
      return C.result.ok({ user: user });
    };

    function save(user, input) {
      var check = api.checkProfile(input, user.id);
      if (Object.keys(check.errors).length) return C.result.fields(check.errors);
      api.queueUniversity(check.value.university);
      Object.assign(user, check.value);
      ctx.changed();
      return C.result.ok({ user: user });
    }

    // Why this person can no longer change their student ID and university, or "". Used by the live site too;
    // the database checks it again (28-edit-profile.sql).
    api.identityLock = function (userId) {
      var v = api.volunteer(userId);
      if (v && v.mine && v.mine.selected) return "you are a selected volunteer";
      return state.regs.some(function (r) {
        return r.payment.status === "verified" && r.members.some(function (m) { return m.userId === userId && m.status === "accepted"; });
      }) ? "your payment is confirmed" : "";
    };
    // Participants change everything except their email, until the lock above. The email is how they sign in,
    // so only the organisers can change it (adminUpdateProfile).
    api.updateProfile = function (userId, input) {
      var user = api.user(userId);
      if (!user) return C.result.message("Unknown participant.");
      if (input.tshirt !== user.tshirt && api.sizesLocked && api.sizesLocked())
        return C.result.fields({ tshirt: "T-shirt sizes are locked because the shirts are being ordered." });
      var next = Object.assign({}, user, { name: input.name, phone: input.phone, tshirt: input.tshirt });
      if (input.studentId !== undefined) next.studentId = input.studentId;
      if (input.university !== undefined) next.university = input.university;
      if (text.studentId(next.studentId) !== user.studentId || (api.findUniversity(next.university) || next.university) !== user.university) {
        var why = api.identityLock(userId), v = api.volunteer(userId);
        if (why) return C.result.message("Your student ID and university are locked because " + why + ". Contact the organisers.");
        if (v && v.mine && !C.isBuetCivil({ university: api.findUniversity(next.university) || next.university, studentId: next.studentId }))
          return C.result.fields({ studentId: "You applied as a volunteer, which needs a BUET Civil Engineering ID like 2104018 or 202104018." });
      }
      return save(user, next);
    };
    api.adminUpdateProfile = function (userId, input) {
      var user = api.user(userId);
      return user ? save(user, input) : C.result.message("Unknown participant.");
    };
  };
})(globalThis.Celenica = globalThis.Celenica || {});
