// Parse an operator SMS forwarded by the agent phone, e.g.
//   "[-EVCPlus-] Waxaad $20 ka heshay 252615551234, Tix: 98765432, Tar: 05/12/26 14:20, Haraagaagu waa $120.50"
// Formats differ between operators and change over time, so parsing is lenient:
// amount = first $ amount, phone = first Somali mobile number, tid = text after Tix/TID/Ref.

const last9 = (p) => String(p || '').replace(/\D/g, '').slice(-9);

function parseAmount(text) {
  const m = text.match(/\$\s?(\d[\d,]*(?:\.\d+)?)/) || text.match(/(\d[\d,]*(?:\.\d+)?)\s?(?:USD|\$|dollar)/i);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

function parsePhone(text) {
  // Somali mobile numbers: 9 digits starting 6/7/9, optionally prefixed with 252 / +252 / 0.
  const re = /(?<![\d.])(?:\+?252|0)?([679]\d{7,8})(?![\d.])/g;
  for (const m of text.matchAll(re)) {
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    if (/(tix|tid|ref|txn|id|aqoonsi)\W*$/i.test(before)) continue; // that's a transaction id
    return last9(m[1]);
  }
  return '';
}

function parseTid(text) {
  const m = text.match(/\b(?:tix(?:raac)?|tid|txn(?:\s?id)?|ref(?:erence)?|transaction\s?id|aqoonsiga)\b\W{0,3}([A-Za-z0-9-]{4,})/i);
  return m ? m[1] : '';
}

function detectMethod(methods, sender, body) {
  const hay = `${sender} ${body}`.toLowerCase();
  for (const m of methods) {
    const kws = String(m.sms_keywords || '').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kws.some((k) => (/^\d+$/.test(k) ? String(sender).replace(/\D/g, '') === k : hay.includes(k)))) return m;
  }
  return null;
}

function isIncoming(body, words) {
  const b = body.toLowerCase();
  return String(words || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean).some((w) => b.includes(w));
}

module.exports = { parseAmount, parsePhone, parseTid, detectMethod, isIncoming, last9 };
