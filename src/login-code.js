(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.TaherLoginCode = api;
})(typeof window !== "undefined" ? window : null, function () {
  const CODE_WORDS = /\b(code|otp|passcode|verification|verify|login|log[\s-]?in|sign[\s-]?in|one[\s-]?time|2fa|mfa)\b/i;

  function digitsOf(raw) {
    return String(raw || "").replace(/[ -]/g, "");
  }

  function extractLoginCode(text) {
    const source = String(text || "");
    if (!source.trim()) return null;
    const re = /(?<![A-Za-z0-9])(\d(?:[ -]?\d){3,7})(?![A-Za-z0-9])/g;
    const found = [];
    let match;
    while ((match = re.exec(source))) {
      const digits = digitsOf(match[1]);
      if (digits.length >= 4 && digits.length <= 8) found.push({ digits, index: match.index });
    }
    if (!found.length) return null;
    const compact = source.replace(/\s+/g, " ").trim();
    const onlyCode = found.length === 1 && digitsOf(compact.replace(/[^\d -]/g, "")) === found[0].digits && compact.length <= 18;
    if (!CODE_WORDS.test(source) && !onlyCode) return null;
    const keyword = source.search(CODE_WORDS);
    if (keyword < 0) return found[0].digits;
    found.sort((a, b) => Math.abs(a.index - keyword) - Math.abs(b.index - keyword));
    return found[0].digits;
  }

  function groupLoginCode(code) {
    const digits = digitsOf(code);
    const mid = Math.ceil(digits.length / 2);
    return [digits.slice(0, mid), digits.slice(mid)];
  }

  return { extractLoginCode, groupLoginCode };
});
