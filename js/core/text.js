// Cleaning and formatting of typed values. Pure functions, no screen or data access.
(function (C) {
  "use strict";
  var BN_DIGITS = "০১২৩৪৫৬৭৮৯";

  function ascii(s) {
    return String(s == null ? "" : s).replace(/[০-৯]/g, function (d) { return BN_DIGITS.indexOf(d); }).trim();
  }

  C.text = {
    ascii: ascii,
    collapse: function (s) { return String(s || "").trim().replace(/\s+/g, " "); },
    // Several lines of typed text: line breaks stay, spaces at line ends and runs of blank lines are tidied.
    lines: function (s) {
      return String(s || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    },
    // Typed text cut into plain pieces and web links: [{ text }, { text, href }]. Only http and https addresses become links.
    // A bare address is a link, and [a word](https://address) shows the word instead.
    links: function (s) {
      var out = [], last = 0, m, text = String(s || "");
      var re = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]*[^\s<.,;:!?)\]])/g;
      while ((m = re.exec(text))) {
        if (m.index > last) out.push({ text: text.slice(last, m.index) });
        out.push(m[1] ? { text: m[1], href: m[2] } : { text: m[3], href: m[3] });
        last = re.lastIndex;
      }
      if (last < text.length) out.push({ text: text.slice(last) });
      return out;
    },
    // The same text without link marks, on one line and cut to `max` characters. For lists.
    oneLine: function (s, max) {
      var t = C.text.collapse(C.text.links(s).map(function (p) { return p.text; }).join(""));
      return t.length > max ? t.slice(0, max).trim() + "..." : t;
    },
    isEmail: function (s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); },
    // "2027-02-05" becomes "5 February 2027".
    date: function (iso) {
      var p = String(iso).split("-");
      var months = ["January", "February", "March", "April", "May", "June", "July",
                    "August", "September", "October", "November", "December"];
      return Number(p[2]) + " " + months[p[1] - 1] + " " + p[0];
    },
    email: function (s) { return ascii(s).toLowerCase(); },
    // Returns +8801XXXXXXXXX, or null if it is not a Bangladeshi mobile number.
    phone: function (s) {
      var m = ascii(s).replace(/[\s\-().]/g, "").match(/^(?:\+?880|0)(1[3-9]\d{8})$/);
      return m ? "+880" + m[1] : null;
    },
    localPhone: function (p) { return "0" + p.slice(4, 8) + "-" + p.slice(8); },
    studentId: function (s) { return ascii(s).toUpperCase().replace(/[^\p{L}\p{N}]/gu, ""); },
    // The digits of a BUET student ID without the century: some write 2104109, some 202104109.
    buetId: function (s) { return String(s || "").replace(/\D/g, "").replace(/^20(?=\d{7}$)/, ""); },
    university: function (s) { return ascii(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ""); },
    trxId: function (s) { return ascii(s).toUpperCase().replace(/\s/g, ""); },
    refCode: function (s) { return ascii(s).toUpperCase().replace(/\s/g, ""); },
    // Same words in any order or case give the same key.
    nameKey: function (s) {
      return ascii(s).toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean).sort().join(" ");
    }
  };
})(globalThis.Celenica = globalThis.Celenica || {});
