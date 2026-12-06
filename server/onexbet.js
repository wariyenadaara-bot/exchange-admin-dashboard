// 1xBet Cashdesk API client (partners.servcul.com/CashdeskBotAPI).
// Credentials come from the manager and live only in environment variables
// (.env), never in the database or the admin UI:
//   ONEXBET_HASH, ONEXBET_CASHIERPASS, ONEXBET_CASHDESK_ID
//   optional: ONEXBET_BASE_URL, ONEXBET_LNG
const crypto = require('node:crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

// yyyy.MM.dd HH:mm:ss in UTC, as the API expects.
function apiDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
// Amounts are sent as plain numbers ("100", "12.5"); the same text is signed.
const fmtSum = (n) => String(Math.round(Number(n) * 100) / 100);

// Signatures: sign = SHA256( SHA256(part a) + MD5(part b) ), confirm = MD5("id:hash").
const sig = {
  balance: ({ hash, cashierpass, cashdeskId }, dt) =>
    sha256(sha256(`hash=${hash}&cashierpass=${cashierpass}&dt=${dt}`) + md5(`dt=${dt}&cashierpass=${cashierpass}&cashdeskid=${cashdeskId}`)),
  player: ({ hash, cashierpass, cashdeskId }, userId) =>
    sha256(sha256(`hash=${hash}&userid=${userId}&cashdeskid=${cashdeskId}`) + md5(`userid=${userId}&cashierpass=${cashierpass}&hash=${hash}`)),
  deposit: ({ hash, cashierpass, cashdeskId, lng }, userId, summa) =>
    sha256(sha256(`hash=${hash}&lng=${lng}&userid=${userId}`) + md5(`summa=${summa}&cashierpass=${cashierpass}&cashdeskid=${cashdeskId}`)),
  payout: ({ hash, cashierpass, cashdeskId, lng }, userId, code) =>
    sha256(sha256(`hash=${hash}&lng=${lng}&userid=${userId}`) + md5(`code=${code}&cashierpass=${cashierpass}&cashdeskid=${cashdeskId}`)),
};
const confirm = (id, hash) => md5(`${id}:${hash}`);

// Thrown when we cannot tell whether the operation happened (timeout,
// network error, 5xx). Money may have moved: a person must check.
class UnknownOutcome extends Error {}
// Thrown when the API clearly refused (4xx, success:false). Nothing moved.
class Refused extends Error {}

function fromEnv(env = process.env) {
  const cfg = {
    hash: env.ONEXBET_HASH || '',
    cashierpass: env.ONEXBET_CASHIERPASS || '',
    cashdeskId: env.ONEXBET_CASHDESK_ID || '',
    baseUrl: env.ONEXBET_BASE_URL || 'https://partners.servcul.com/CashdeskBotAPI/',
    lng: env.ONEXBET_LNG || 'en',
  };
  return cfg.hash && cfg.cashierpass && cfg.cashdeskId ? cfg : null;
}

function client(cfg, { timeoutMs = 20000 } = {}) {
  const base = cfg.baseUrl.endsWith('/') ? cfg.baseUrl : `${cfg.baseUrl}/`;
  const cashdeskId = Number(cfg.cashdeskId);

  async function call(method, path, sign, body) {
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: { sign, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new UnknownOutcome(`1xBet API lama gaarin (${e.name === 'TimeoutError' ? 'timeout' : e.message})`);
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    // Keep what the API said: it is the only clue when a request is refused.
    const said = (data && (data.message || data.Message || data.error || data.title)) || text.replace(/\s+/g, ' ').slice(0, 160);
    const tail = said ? ` — 1xBet: "${said}"` : '';
    if (res.status >= 500) throw new UnknownOutcome(`1xBet API ${res.status}${tail}`);
    if (res.status === 401) throw new Refused(`1xBet: saxiixa (sign) waa khalad (401)${tail}`);
    if (res.status === 403) throw new Refused(`1xBet: confirm waa khalad ama IP-ga lama oggola (403)${tail}`);
    if (!res.ok) throw new Refused(`1xBet API ${res.status}${tail}`);
    return data ?? {};
  }

  return {
    async balance() {
      const dt = apiDate();
      const q = `confirm=${confirm(cashdeskId, cfg.hash)}&dt=${encodeURIComponent(dt)}`;
      const d = await call('GET', `Cashdesk/${cashdeskId}/Balance?${q}`, sig.balance(cfg, dt));
      return { balance: d.Balance ?? d.balance ?? null, limit: d.Limit ?? d.limit ?? null };
    },
    async player(userId) {
      const id = String(userId).replace(/\D/g, '');
      if (!id) throw new Refused('ID-ga 1xBet sax ma aha');
      const d = await call('GET', `Users/${id}?confirm=${confirm(id, cfg.hash)}&cashdeskId=${cashdeskId}`, sig.player(cfg, id));
      if (!d || d.userId == null) throw new Refused('Ciyaaryahankan lama helin');
      return { userId: d.userId, name: d.name || '', currencyId: d.currencyId };
    },
    // Top up a player's 1xBet account from the cashdesk.
    async deposit(userId, amount) {
      const summa = fmtSum(amount);
      const d = await call('POST', `Deposit/${userId}/Add`, sig.deposit(cfg, userId, summa),
        { cashdeskId, lng: cfg.lng, summa: Number(summa), confirm: confirm(userId, cfg.hash) });
      if (!d.success) throw new Refused(d.message || `1xBet wuu diiday (${d.messageId ?? '?'})`);
      return { summa: d.summa ?? Number(summa) };
    },
    // Collect a player's withdrawal (they made it in 1xBet and got a code).
    async payout(userId, code) {
      const d = await call('POST', `Deposit/${userId}/Payout`, sig.payout(cfg, userId, code),
        { cashdeskId, lng: cfg.lng, code, confirm: confirm(userId, cfg.hash) });
      if (!d.success) throw new Refused(d.message || `1xBet wuu diiday (${d.messageId ?? '?'})`);
      if (d.summa == null) throw new UnknownOutcome('1xBet: lacagta (summa) lama soo celin');
      return { summa: Number(d.summa) };
    },
  };
}

// "Abdukadir Omar" -> "Abd***** Oma**" so a lookup confirms the right account
// without exposing other people's full names.
const maskName = (n) => String(n || '').split(/\s+/).filter(Boolean)
  .map((w) => w.slice(0, Math.min(3, Math.ceil(w.length / 2))) + '*'.repeat(Math.max(1, w.length - 3))).join(' ');

module.exports = { client, fromEnv, sig, confirm, apiDate, fmtSum, maskName, UnknownOutcome, Refused };
