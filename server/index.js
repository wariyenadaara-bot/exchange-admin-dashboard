const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { open, getSettings, tx, toUnits, toDollars } = require('./db');
const sms = require('./sms');
const xb = require('./onexbet');

// ---------- helpers ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new HttpError(status, msg); };

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const got = crypto.scryptSync(pw, salt, 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

const ALPHANUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randCode = (n) => Array.from(crypto.randomBytes(n), (b) => ALPHANUM[b % ALPHANUM.length]).join('');
const randDigits = (n) => Array.from(crypto.randomBytes(n), (b) => String(b % 10)).join('').replace(/^0/, '1');
const makeRef = (type) => `${type === 'deposit' ? 'DEP' : type === 'withdraw' ? 'WIT' : type === 'redeem' ? 'PTS' : 'ADJ'}-MX${randCode(6)}-${randCode(4)}`;

const normPhone = (p) => String(p || '').replace(/[^\d]/g, '');
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

function publicUser(u) {
  return {
    id: u.id, name: u.name, phone: u.phone, wallet_id: u.wallet_id,
    balance: toDollars(u.balance), frozen: toDollars(u.frozen), points: u.points,
    promo_code: u.promo_code, role: u.role, status: u.status, created_at: u.created_at,
  };
}
function publicMethod(m) {
  return {
    id: m.id, code: m.code, name: m.name, kind: m.kind, color: m.color, text_color: m.text_color,
    logo_url: m.logo_url, account_number: m.account_number, instructions: m.instructions,
    account_label: m.account_label, deposit_fee_pct: m.deposit_fee_pct, withdraw_fee_pct: m.withdraw_fee_pct,
    min_amount: toDollars(m.min_amount), max_amount: toDollars(m.max_amount),
    deposit_enabled: !!m.deposit_enabled, withdraw_enabled: !!m.withdraw_enabled, sort: m.sort,
    sms_keywords: m.sms_keywords, ussd_template: m.ussd_template, auto: !!m.sms_keywords,
  };
}
function publicTx(t) {
  return {
    id: t.id, ref: t.ref, type: t.type, status: t.status,
    amount: toDollars(t.amount), fee: toDollars(t.fee), net: toDollars(t.net),
    account: t.account, proof: t.proof, note: t.note,
    method: t.method_name ? { name: t.method_name, code: t.method_code, color: t.method_color, text_color: t.method_text_color, logo_url: t.method_logo } : null,
    user: t.user_name ? { id: t.user_id, name: t.user_name, phone: t.user_phone, wallet_id: t.user_wallet } : undefined,
    created_at: t.created_at, processed_at: t.processed_at,
  };
}

const TX_SELECT = `
  SELECT t.*, m.name AS method_name, m.code AS method_code, m.color AS method_color,
         m.text_color AS method_text_color, m.logo_url AS method_logo,
         u.name AS user_name, u.phone AS user_phone, u.wallet_id AS user_wallet
  FROM transactions t
  LEFT JOIN methods m ON m.id = t.method_id
  JOIN users u ON u.id = t.user_id`;

// ---------- app ----------
function createApp({ dbFile = path.join(__dirname, '..', 'data', 'app.db'), adminPhone, adminPassword, log = console.log, onexbet } = {}) {
  const db = open(dbFile);
  // 1xBet cashdesk API: on when ONEXBET_* env vars are set (see .env.example).
  const xbetCfg = onexbet !== undefined ? onexbet : xb.fromEnv();
  const xbet = xbetCfg ? xb.client(xbetCfg) : null;
  const isXbet = (m) => !!xbet && m.code === '1xbet';
  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy (nginx, Render, Railway…) set TRUST_PROXY=1 so client IPs are read correctly.
  app.set('trust proxy', process.env.TRUST_PROXY ? 1 : 'loopback');
  app.use(express.json({ limit: '50kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));

  // Ensure there is an admin account.
  const adminCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n;
  if (adminCount === 0) {
    const phone = normPhone(adminPhone || process.env.ADMIN_PHONE || '000000');
    const pw = adminPassword || process.env.ADMIN_PASSWORD || randCode(10);
    createUser({ name: 'Admin', phone, password: pw, role: 'admin' });
    if (!adminPassword && !process.env.ADMIN_PASSWORD) {
      log(`\n[admin] Akoonka admin waa la sameeyay -> phone: ${phone}  password: ${pw}\n[admin] Fadlan beddel password-ka (ama deji ADMIN_PHONE / ADMIN_PASSWORD).\n`);
    }
  }

  function createUser({ name, phone, password, role = 'user', referredBy = null }) {
    let wallet, promo;
    do { wallet = randDigits(8); } while (db.prepare('SELECT 1 FROM users WHERE wallet_id = ?').get(wallet));
    do { promo = `${(name.replace(/[^A-Za-z]/g, '').toUpperCase() || 'USER').slice(0, 6)}${randDigits(3)}`; }
    while (db.prepare('SELECT 1 FROM users WHERE promo_code = ?').get(promo));
    const r = db.prepare(`INSERT INTO users (name, phone, password_hash, wallet_id, promo_code, role, referred_by)
                          VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(name, phone, hashPassword(password), wallet, promo, role, referredBy);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  }

  function notify(userId, title, body = '') {
    db.prepare('INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)').run(userId, title, body);
  }

  // Approve or reject a pending transaction. Must run inside tx().
  function applyDecision(id, action, note, adminId) {
    const s = getSettings(db);
    const t = db.prepare("SELECT * FROM transactions WHERE id = ? AND status = 'pending'").get(id);
    if (!t) fail(409, 'Codsigan horay ayaa loo xaliyay ama ma jiro.');
    const status = action === 'approve' ? 'completed' : 'rejected';
    db.prepare("UPDATE transactions SET status = ?, note = ?, processed_by = ?, processed_at = datetime('now') WHERE id = ?")
      .run(status, note, adminId, t.id);
    if (t.type === 'deposit' && action === 'approve') {
      const pts = Math.floor(toDollars(t.amount) * Number(s.points_per_dollar));
      db.prepare('UPDATE users SET balance = balance + ?, points = points + ? WHERE id = ?').run(t.net, pts, t.user_id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(t.user_id);
      if (u.referred_by && !u.referral_paid) {
        db.prepare('UPDATE users SET referral_paid = 1 WHERE id = ?').run(u.id);
        db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(Number(s.referral_points), u.referred_by);
        notify(u.referred_by, 'Dhibco cusub!', `Waxaad heshay ${s.referral_points} dhibcood sababtoo ah ${u.name} ayaa isticmaalay promocode-kaaga.`);
      }
    }
    if (t.type === 'withdraw') {
      if (action === 'approve') {
        const pts = Math.floor(toDollars(t.amount) * Number(s.points_per_dollar));
        db.prepare('UPDATE users SET frozen = frozen - ?, points = points + ? WHERE id = ?').run(t.amount, pts, t.user_id);
      } else {
        db.prepare('UPDATE users SET frozen = frozen - ?, balance = balance + ? WHERE id = ?').run(t.amount, t.amount, t.user_id);
      }
    }
    const label = t.type === 'deposit' ? 'Dhigasho' : 'La bixid';
    notify(t.user_id,
      action === 'approve' ? `${label} waa la dhammeeyay` : `${label} waa la diiday`,
      `${t.ref} · $${toDollars(action === 'approve' && t.type === 'deposit' ? t.net : t.amount).toFixed(2)}${note ? ' · ' + note : ''}`);
    return db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(t.id);
  }

  // ---------- SMS auto-matching ----------
  // Link an SMS row to a pending deposit and credit it. If the customer sent a
  // different amount than requested, the deposit is corrected to what arrived.
  // Must run inside tx().
  function settleWithSms(smsRow, t, how) {
    if (smsRow.amount !== t.amount) {
      const m = db.prepare('SELECT * FROM methods WHERE id = ?').get(t.method_id);
      const fee = Math.round(smsRow.amount * m.deposit_fee_pct / 100);
      db.prepare('UPDATE transactions SET amount = ?, fee = ?, net = ? WHERE id = ?').run(smsRow.amount, fee, smsRow.amount - fee, t.id);
    }
    if (smsRow.tid) db.prepare('UPDATE transactions SET proof = ? WHERE id = ?').run(smsRow.tid, t.id);
    db.prepare("UPDATE sms_messages SET status = 'matched', transaction_id = ?, note = ? WHERE id = ?").run(t.id, how, smsRow.id);
    const note = smsRow.amount !== t.amount ? `Lacagta la helay: $${toDollars(smsRow.amount).toFixed(2)}` : '';
    return applyDecision(t.id, 'approve', note, null);
  }

  function windowArg() { return `-${Math.max(1, Number(getSettings(db).sms_match_window_minutes) || 180)} minutes`; }

  // Find the pending deposit an SMS pays for: same method + sender phone, and
  // the same amount; or the only pending one from that phone.
  function findDepositFor(smsRow) {
    if (!smsRow.method_id || !smsRow.phone || !smsRow.amount) return null;
    const cands = db.prepare(`SELECT * FROM transactions WHERE type = 'deposit' AND status = 'pending' AND method_id = ?
                              AND created_at >= datetime('now', ?) ORDER BY id`).all(smsRow.method_id, windowArg())
      .filter((t) => sms.last9(t.account) === smsRow.phone);
    return cands.find((t) => t.amount === smsRow.amount) || (cands.length === 1 ? cands[0] : null);
  }

  // The reverse: a customer created the request after sending the money.
  function findSmsFor(t) {
    return db.prepare(`SELECT * FROM sms_messages WHERE status = 'unmatched' AND method_id = ? AND phone = ? AND amount = ?
                       AND received_at >= datetime('now', ?) ORDER BY id LIMIT 1`)
      .get(t.method_id, sms.last9(t.account), t.amount, windowArg());
  }

  function ingestSms(sender, body) {
    const s = getSettings(db);
    sender = str(sender, 60); body = str(body, 2000);
    if (!body) fail(400, 'SMS text is empty.');
    const hash = crypto.createHash('sha256').update(`${sender}\n${body}`).digest('hex');
    return tx(db, () => {
      const methods = db.prepare("SELECT * FROM methods WHERE kind = 'mobile' AND sms_keywords != '' ORDER BY sort, id").all();
      const m = sms.detectMethod(methods, sender, body);
      const amountD = sms.parseAmount(body);
      const row = {
        hash, sender, body, method_id: m ? m.id : null,
        amount: amountD != null ? toUnits(amountD) : null,
        phone: sms.parsePhone(body), tid: sms.parseTid(body),
      };
      if (!row.tid) row.tid = sms.fallbackTid(body, row.phone);
      let status = 'unmatched'; let note = '';
      if (db.prepare('SELECT 1 FROM sms_messages WHERE hash = ?').get(hash)) { status = 'duplicate'; note = 'SMS-kan horay ayaa loo helay'; }
      else if (row.tid && m && db.prepare("SELECT 1 FROM sms_messages WHERE method_id = ? AND tid = ? AND status != 'duplicate'").get(m.id, row.tid)) { status = 'duplicate'; note = 'TID-kan horay ayaa loo isticmaalay'; }
      else if (!isIncomingSms(body, s)) { status = 'ignored'; note = 'Ma aha lacag soo gashay'; }
      else if (!m) note = 'Habka lacagta lama garan';
      else if (!row.amount) note = 'Lacagta lama akhrin karin';
      else if (!row.phone) note = 'Lambarka diraha lama akhrin karin';
      const r = db.prepare(`INSERT INTO sms_messages (hash, sender, body, method_id, amount, phone, tid, status, note)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(hash, sender, body, row.method_id, row.amount, row.phone, row.tid, status, note);
      const saved = db.prepare('SELECT * FROM sms_messages WHERE id = ?').get(r.lastInsertRowid);
      let matched = null;
      if (status === 'unmatched') {
        const t = findDepositFor(saved);
        if (t) matched = settleWithSms(saved, t, 'auto');
        else if (!note) db.prepare('UPDATE sms_messages SET note = ? WHERE id = ?').run('Codsi u dhigma lama helin (wuu sugayaa)', saved.id);
      }
      return { sms: publicSms(db.prepare('SELECT * FROM sms_messages WHERE id = ?').get(saved.id)), matched: matched ? publicTx(matched) : null };
    });
  }
  const isIncomingSms = (body, s) => sms.isIncoming(body, s.sms_incoming_words);

  function publicSms(r) {
    const m = r.method_id ? db.prepare('SELECT name, color, text_color FROM methods WHERE id = ?').get(r.method_id) : null;
    const t = r.transaction_id ? db.prepare('SELECT t.ref, u.name FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.id = ?').get(r.transaction_id) : null;
    return { id: r.id, sender: r.sender, body: r.body, method: m, method_id: r.method_id, amount: r.amount == null ? null : toDollars(r.amount),
      phone: r.phone, tid: r.tid, status: r.status, note: r.note, received_at: r.received_at,
      transaction: t ? { id: r.transaction_id, ref: t.ref, user: t.name } : null };
  }

  function agentKeyOk(req) {
    const given = String(req.get('x-agent-key') || req.query.key || req.body?.key || '');
    const want = getSettings(db).agent_key;
    const a = Buffer.from(given); const b = Buffer.from(want);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  function touchAgent() { db.prepare("UPDATE settings SET value = datetime('now') WHERE key = 'agent_last_seen'").run(); }

  // ---------- 1xBet cashdesk ----------
  // Settle a just-created 1xBet transaction through the API.
  //   withdraw (wallet -> 1xBet): funds are already held; top up the player.
  //   deposit  (1xBet -> wallet): collect the player's withdrawal code, credit the wallet.
  // A clear refusal rejects (held funds return). An unknown outcome (timeout,
  // 5xx) leaves it pending with a note so a person checks the cashdesk:
  // retrying blindly could pay twice.
  async function runXbet(id) {
    const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    const m = db.prepare('SELECT * FROM methods WHERE id = ?').get(t.method_id);
    const s = getSettings(db);
    const done = () => db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(id);
    const pend = (note) => { db.prepare("UPDATE transactions SET note = ? WHERE id = ? AND status = 'pending'").run(note, id); return done(); };
    const decide = (action, note, fn) => {
      try { return tx(db, () => { if (fn) fn(); return applyDecision(id, action, note, null); }); }
      catch (e) { if (e.status === 409) return done(); throw e; } // admin got there first
    };
    const refused = (e) => e instanceof xb.Refused;

    let player;
    try { player = await xbet.player(t.account); }
    catch (e) { return refused(e) ? decide('reject', 'ID-ga 1xBet lama helin.') : pend(`${e.message}. Isku day mar kale ama gacan ku xali.`); }

    const cur = String(s.onexbet_currency_id || '').trim();
    if (!cur) return pend(`1xBet currencyId=${player.currencyId}. Admin: ku deji "1xBet currencyId" Dejinta si uu toos u shaqeeyo.`);
    if (String(player.currencyId) !== cur) return decide('reject', 'Akoonka 1xBet lacagtiisu kuma jirto USD. Isticmaal akoon USD ah.');

    if (t.type === 'withdraw') {
      try { await xbet.deposit(player.userId, toDollars(t.net)); }
      catch (e) { return refused(e) ? decide('reject', e.message) : pend(`${e.message}. Hubi cashdesk-ka: haddii lacagtu gashay 1xBet riix Ansixi, haddii kale Diid.`); }
      return decide('approve', `1xBet ID ${player.userId}`);
    }
    let r;
    try { r = await xbet.payout(player.userId, t.proof); }
    catch (e) { return refused(e) ? decide('reject', e.message) : pend(`${e.message}. Hubi cashdesk-ka: haddii lacagtu ka baxday 1xBet, macmiilka ugu shub "Hagaaji", kadib Diid.`); }
    const amount = toUnits(r.summa);
    const fee = Math.round(amount * m.deposit_fee_pct / 100);
    return decide('approve', `1xBet: $${r.summa}`, () =>
      db.prepare('UPDATE transactions SET amount = ?, fee = ?, net = ? WHERE id = ?').run(amount, fee, amount - fee, id));
  }

  // Simple in-memory login throttle: 10 attempts / 15 min per phone+ip.
  const attempts = new Map();
  function throttle(key, limit = 10) {
    const now = Date.now();
    const a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (a.length >= limit) fail(429, 'Isku day badan. Fadlan sug 15 daqiiqo.');
    a.push(now); attempts.set(key, a);
  }

  const wrapAsync = (fn) => (req, res, next) => {
    Promise.resolve().then(() => fn(req, res)).then((out) => { if (out !== undefined) res.json(out); }, next);
  };
  const wrap = (fn) => (req, res, next) => {
    try { const out = fn(req, res); if (out !== undefined) res.json(out); } catch (e) { next(e); }
  };

  function auth(req, _res, next) {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const row = token && db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
    if (!row) return next(new HttpError(401, 'Fadlan soo gal.'));
    if (row.status === 'blocked') return next(new HttpError(403, 'Akoonkaaga waa la xannibay. La xiriir taageerada.'));
    req.user = row; req.token = token; next();
  }
  function adminOnly(req, _res, next) {
    if (req.user.role !== 'admin') return next(new HttpError(403, 'Admin kaliya.'));
    next();
  }

  // ---------- public ----------
  app.get('/api/config', wrap(() => {
    const s = getSettings(db);
    return { app_name: s.app_name, whatsapp: s.whatsapp, announcement: s.announcement };
  }));

  app.post('/api/auth/register', wrap((req) => {
    const name = str(req.body.name, 60);
    const phone = normPhone(req.body.phone);
    const password = String(req.body.password || '');
    const promo = str(req.body.promo_code, 20).toUpperCase();
    if (name.length < 2) fail(400, 'Magaca geli.');
    if (phone.length < 7 || phone.length > 15) fail(400, 'Lambarka taleefanka sax ma aha.');
    if (password.length < 6) fail(400, 'Password-ku waa inuu ahaadaa ugu yaraan 6 xaraf.');
    if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) fail(409, 'Lambarkan horay ayaa loo diiwaangeliyay.');
    let referredBy = null;
    if (promo) {
      const ref = db.prepare('SELECT id FROM users WHERE promo_code = ?').get(promo);
      if (!ref) fail(400, 'Promocode-ka ma jiro.');
      referredBy = ref.id;
    }
    const user = createUser({ name, phone, password, referredBy });
    notify(user.id, 'Ku soo dhawoow!', 'Akoonkaaga waa diyaar. Ku bilow dhigasho.');
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id);
    return { token, user: publicUser(user) };
  }));

  app.post('/api/auth/login', wrap((req) => {
    const phone = normPhone(req.body.phone);
    throttle(`${phone}|${req.ip}`);
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!u || !checkPassword(String(req.body.password || ''), u.password_hash)) fail(401, 'Lambarka ama password-ka waa khalad.');
    if (u.status === 'blocked') fail(403, 'Akoonkaaga waa la xannibay.');
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, u.id);
    return { token, user: publicUser(u) };
  }));

  // ---------- SMS agent webhook ----------
  // Works with Android "SMS forwarder" apps: POST JSON or form data with the
  // sender and the message text; key in X-Agent-Key header, ?key= or body.key.
  app.all('/api/sms/ping', wrap((req) => {
    throttle(`agent|${req.ip}`, 120);
    if (!agentKeyOk(req)) fail(401, 'Invalid agent key');
    touchAgent();
    return { ok: true };
  }));
  app.post('/api/sms/incoming', wrap((req) => {
    throttle(`agent|${req.ip}`, 300);
    if (!agentKeyOk(req)) fail(401, 'Invalid agent key');
    touchAgent();
    const b = req.body || {};
    const sender = b.from ?? b.sender ?? b.phone ?? b.address ?? b.number ?? '';
    const body = b.text ?? b.message ?? b.body ?? b.msg ?? b.content ?? b.sms ?? '';
    const out = ingestSms(sender, body);
    return { ok: true, status: out.sms.status, matched: out.matched ? out.matched.ref : null };
  }));

  // ---------- user ----------
  const api = express.Router();
  api.use(auth);

  api.post('/auth/logout', wrap((req) => { db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token); return { ok: true }; }));

  api.get('/me', wrap((req) => {
    const s = getSettings(db);
    const lastRead = db.prepare('SELECT last_read_id FROM notification_reads WHERE user_id = ?').get(req.user.id)?.last_read_id || 0;
    const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE (user_id IS NULL OR user_id = ?) AND id > ?').get(req.user.id, lastRead).n;
    const pending = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND status = 'pending'").get(req.user.id).n;
    return {
      user: publicUser(req.user), unread, pending,
      points: { value: Number(s.point_value), min_redeem: Number(s.min_redeem_points), per_dollar: Number(s.points_per_dollar) },
    };
  }));

  api.post('/me/password', wrap((req) => {
    if (!checkPassword(String(req.body.old_password || ''), req.user.password_hash)) fail(400, 'Password-kii hore waa khalad.');
    const pw = String(req.body.new_password || '');
    if (pw.length < 6) fail(400, 'Password-ku waa inuu ahaadaa ugu yaraan 6 xaraf.');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, req.token);
    return { ok: true };
  }));

  api.get('/methods', wrap(() => db.prepare('SELECT * FROM methods ORDER BY sort, id').all()
    .filter((m) => m.deposit_enabled || m.withdraw_enabled).map((m) => ({ ...publicMethod(m), api: isXbet(m) }))));

  // Let the customer confirm a 1xBet ID before sending money (name is masked).
  api.get('/onexbet/player/:id', wrapAsync(async (req) => {
    if (!xbet) fail(404, '1xBet API lama dejin.');
    throttle(`xbet-lookup|${req.user.id}`, 30);
    try { const p = await xbet.player(req.params.id); return { userId: p.userId, name: xb.maskName(p.name) }; }
    catch (e) { fail(e instanceof xb.Refused ? 404 : 502, e instanceof xb.Refused ? 'ID-gan 1xBet lama helin.' : 'Hadda lama hubin karo, isku day mar kale.'); }
  }));

  api.get('/transactions', wrap((req) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const rows = db.prepare(`${TX_SELECT} WHERE t.user_id = ? AND t.id < ? ORDER BY t.id DESC LIMIT ?`).all(req.user.id, before, limit);
    return rows.map((t) => { const p = publicTx(t); delete p.user; return p; });
  }));

  api.post('/transactions', wrapAsync(async (req) => {
    const type = req.body.type;
    if (!['deposit', 'withdraw'].includes(type)) fail(400, 'Nooca macaamilka sax ma aha.');
    const m = db.prepare('SELECT * FROM methods WHERE id = ?').get(Number(req.body.method_id));
    if (!m) fail(400, 'Habka lacagta lama helin.');
    if (type === 'deposit' && !m.deposit_enabled) fail(400, `Dhigashada ${m.name} hadda waa xiran tahay.`);
    if (type === 'withdraw' && !m.withdraw_enabled) fail(400, `La bixidda ${m.name} hadda waa xiran tahay.`);
    // A 1xBet payout (deposit into the wallet) is for whatever the player
    // withdrew in 1xBet; the API tells us the amount, so none is asked for.
    const apiPayout = type === 'deposit' && isXbet(m);
    const amount = apiPayout ? 0 : toUnits(req.body.amount);
    if (!apiPayout) {
      if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Lacagta geli.');
      if (amount < m.min_amount) fail(400, `Ugu yaraan waa $${toDollars(m.min_amount)}.`);
      if (amount > m.max_amount) fail(400, `Ugu badnaan waa $${toDollars(m.max_amount)}.`);
    }
    const account = str(req.body.account, 60);
    if (!account) fail(400, `${m.account_label} geli.`);
    const proof = str(req.body.proof, 120);
    // Mobile money deposits are confirmed automatically by the SMS agent, so
    // the transaction id is optional there. Betting deposits need the code.
    if (type === 'deposit' && !proof && !(m.kind === 'mobile' && m.sms_keywords)) fail(400, 'Geli ID-ga macaamilka ama code-ka.');
    const pct = type === 'deposit' ? m.deposit_fee_pct : m.withdraw_fee_pct;
    const fee = Math.round(amount * pct / 100);
    const net = amount - fee;

    const created = tx(db, () => {
      if (type === 'withdraw') {
        // Hold the funds ("xaniban") until admin approves or rejects.
        const r = db.prepare('UPDATE users SET balance = balance - ?, frozen = frozen + ? WHERE id = ? AND balance >= ?')
          .run(amount, amount, req.user.id, amount);
        if (r.changes === 0) fail(400, 'Lacag kugu filan ma haysid.');
      }
      if (type === 'deposit' && proof && db.prepare("SELECT 1 FROM transactions WHERE method_id = ? AND proof = ? AND type = 'deposit' AND status != 'rejected'").get(m.id, proof)) {
        fail(409, 'ID-gan macaamilka horay ayaa loo isticmaalay.');
      }
      const r = db.prepare(`INSERT INTO transactions (ref, user_id, type, method_id, amount, fee, net, account, proof)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(makeRef(type), req.user.id, type, m.id, amount, fee, net, account, proof);
      const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(r.lastInsertRowid);
      // Money may already have arrived before the request was made.
      if (type === 'deposit' && m.kind === 'mobile') {
        const early = findSmsFor(t);
        if (early) settleWithSms(early, t, 'auto (SMS-ku wuu horreeyay)');
      }
      return db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(t.id);
    });
    const final = isXbet(m) ? await runXbet(created.id) : created;
    const p = publicTx(final); delete p.user;
    return p;
  }));

  api.get('/transactions/:id', wrap((req) => {
    const t = db.prepare(`${TX_SELECT} WHERE t.id = ? AND t.user_id = ?`).get(Number(req.params.id), req.user.id);
    if (!t) fail(404, 'Lama helin.');
    const p = publicTx(t); delete p.user; return p;
  }));

  api.post('/points/redeem', wrap((req) => {
    const s = getSettings(db);
    const min = Number(s.min_redeem_points);
    const pts = req.user.points;
    if (pts < min) fail(400, `Ugu yaraan ${min} dhibcood ayaa loo baahan yahay.`);
    const value = toUnits(pts * Number(s.point_value));
    tx(db, () => {
      const r = db.prepare('UPDATE users SET points = points - ?, balance = balance + ? WHERE id = ? AND points >= ?').run(pts, value, req.user.id, pts);
      if (r.changes === 0) fail(409, 'Isku day mar kale.');
      db.prepare(`INSERT INTO transactions (ref, user_id, type, amount, net, status, note, processed_at)
                  VALUES (?, ?, 'redeem', ?, ?, 'completed', ?, datetime('now'))`)
        .run(makeRef('redeem'), req.user.id, value, value, `${pts} dhibcood`);
    });
    return { ok: true, credited: toDollars(value) };
  }));

  api.get('/notifications', wrap((req) => {
    const rows = db.prepare('SELECT id, title, body, created_at FROM notifications WHERE user_id IS NULL OR user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id);
    const lastRead = db.prepare('SELECT last_read_id FROM notification_reads WHERE user_id = ?').get(req.user.id)?.last_read_id || 0;
    return rows.map((r) => ({ ...r, unread: r.id > lastRead }));
  }));
  api.post('/notifications/read', wrap((req) => {
    const max = db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM notifications WHERE user_id IS NULL OR user_id = ?').get(req.user.id).m;
    db.prepare(`INSERT INTO notification_reads (user_id, last_read_id) VALUES (?, ?)
                ON CONFLICT(user_id) DO UPDATE SET last_read_id = excluded.last_read_id`).run(req.user.id, max);
    return { ok: true };
  }));

  // ---------- admin ----------
  const admin = express.Router();
  admin.use(adminOnly);

  admin.get('/stats', wrap(() => {
    const one = (sql, ...a) => db.prepare(sql).get(...a);
    const today = "date(created_at) = date('now')";
    return {
      users: one("SELECT COUNT(*) AS n FROM users WHERE role = 'user'").n,
      users_today: one(`SELECT COUNT(*) AS n FROM users WHERE role = 'user' AND ${today}`).n,
      pending: one("SELECT COUNT(*) AS n FROM transactions WHERE status = 'pending'").n,
      agent_last_seen: getSettings(db).agent_last_seen || null,
      sms_unmatched: one("SELECT COUNT(*) AS n FROM sms_messages WHERE status = 'unmatched' AND received_at >= datetime('now','-1 day')").n,
      auto_today: one("SELECT COUNT(*) AS n FROM sms_messages WHERE status = 'matched' AND date(received_at) = date('now')").n,
      total_balance: toDollars(one("SELECT COALESCE(SUM(balance),0) AS s FROM users WHERE role='user'").s),
      total_frozen: toDollars(one("SELECT COALESCE(SUM(frozen),0) AS s FROM users WHERE role='user'").s),
      deposits_today: toDollars(one(`SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE type='deposit' AND status='completed' AND date(processed_at)=date('now')`).s),
      withdraws_today: toDollars(one(`SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE type='withdraw' AND status='completed' AND date(processed_at)=date('now')`).s),
      fees_today: toDollars(one(`SELECT COALESCE(SUM(fee),0) AS s FROM transactions WHERE status='completed' AND date(processed_at)=date('now')`).s),
      by_method: db.prepare(`SELECT m.name, m.color,
            COALESCE(SUM(CASE WHEN t.type='deposit' THEN t.amount END),0) AS dep,
            COALESCE(SUM(CASE WHEN t.type='withdraw' THEN t.amount END),0) AS wit
          FROM methods m LEFT JOIN transactions t ON t.method_id = m.id AND t.status='completed'
            AND t.processed_at >= datetime('now','-7 days')
          GROUP BY m.id ORDER BY m.sort`).all().map((r) => ({ ...r, dep: toDollars(r.dep), wit: toDollars(r.wit) })),
    };
  }));

  admin.get('/transactions', wrap((req) => {
    const where = []; const args = [];
    if (req.query.status) { where.push('t.status = ?'); args.push(String(req.query.status)); }
    if (req.query.type) { where.push('t.type = ?'); args.push(String(req.query.type)); }
    if (req.query.user_id) { where.push('t.user_id = ?'); args.push(Number(req.query.user_id)); }
    if (req.query.q) {
      where.push('(t.ref LIKE ? OR t.account LIKE ? OR t.proof LIKE ? OR u.phone LIKE ? OR u.name LIKE ?)');
      const q = `%${String(req.query.q)}%`; args.push(q, q, q, q, q);
    }
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const sql = `${TX_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.id DESC LIMIT ?`;
    return db.prepare(sql).all(...args, limit).map(publicTx);
  }));

  admin.post('/transactions/:id/:action', wrap((req) => {
    const { action } = req.params;
    if (!['approve', 'reject'].includes(action)) fail(404, 'Not found');
    const note = str(req.body.note, 200);
    const t = tx(db, () => applyDecision(Number(req.params.id), action, note, req.user.id));
    return publicTx(t);
  }));

  admin.get('/users', wrap((req) => {
    const q = req.query.q ? `%${String(req.query.q)}%` : '%';
    return db.prepare(`SELECT * FROM users WHERE (name LIKE ? OR phone LIKE ? OR wallet_id LIKE ? OR promo_code LIKE ?)
                       ORDER BY id DESC LIMIT 200`).all(q, q, q, q).map(publicUser);
  }));

  admin.patch('/users/:id', wrap((req) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
    if (!u) fail(404, 'Isticmaalaha lama helin.');
    if (req.body.status) {
      if (!['active', 'blocked'].includes(req.body.status)) fail(400, 'Status sax ma aha.');
      if (u.id === req.user.id) fail(400, 'Naftaada ma xannibi kartid.');
      db.prepare('UPDATE users SET status = ? WHERE id = ?').run(req.body.status, u.id);
      if (req.body.status === 'blocked') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    }
    if (req.body.password) {
      if (String(req.body.password).length < 6) fail(400, 'Password-ku waa inuu ahaadaa ugu yaraan 6 xaraf.');
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(req.body.password)), u.id);
    }
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id));
  }));

  // Manual balance adjustment (positive or negative), always logged as a transaction.
  admin.post('/users/:id/adjust', wrap((req) => {
    const amount = toUnits(req.body.amount);
    if (!Number.isFinite(amount) || amount === 0) fail(400, 'Lacagta geli.');
    const note = str(req.body.note, 200);
    if (!note) fail(400, 'Sababta geli.');
    tx(db, () => {
      const r = db.prepare('UPDATE users SET balance = balance + ? WHERE id = ? AND balance + ? >= 0').run(amount, Number(req.params.id), amount);
      if (r.changes === 0) fail(400, 'Haraaga ma noqon karo mid ka yar eber.');
      db.prepare(`INSERT INTO transactions (ref, user_id, type, amount, net, status, note, processed_by, processed_at)
                  VALUES (?, ?, 'adjust', ?, ?, 'completed', ?, ?, datetime('now'))`)
        .run(makeRef('adjust'), Number(req.params.id), amount, amount, note, req.user.id);
      notify(Number(req.params.id), 'Haraagaaga waa la beddelay', `${amount > 0 ? '+' : ''}$${toDollars(amount).toFixed(2)} · ${note}`);
    });
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id)));
  }));

  admin.get('/methods', wrap(() => db.prepare('SELECT * FROM methods ORDER BY sort, id').all().map(publicMethod)));

  const METHOD_FIELDS = {
    name: (v) => str(v, 40), kind: (v) => (v === 'betting' ? 'betting' : 'mobile'),
    color: (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fail(400, 'Midab sax ma aha.')),
    text_color: (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fail(400, 'Midab sax ma aha.')),
    logo_url: (v) => { const s = str(v, 500); if (s && !/^(https?:\/\/|\/)/.test(s)) fail(400, 'Logo URL sax ma aha.'); return s; },
    account_number: (v) => str(v, 60), instructions: (v) => str(v, 600), account_label: (v) => str(v, 40),
    deposit_fee_pct: (v) => Math.max(0, Math.min(50, Number(v) || 0)),
    withdraw_fee_pct: (v) => Math.max(0, Math.min(50, Number(v) || 0)),
    min_amount: (v) => toUnits(Math.max(0, Number(v) || 0)), max_amount: (v) => toUnits(Math.max(0, Number(v) || 0)),
    deposit_enabled: (v) => (v ? 1 : 0), withdraw_enabled: (v) => (v ? 1 : 0), sort: (v) => Number(v) || 0,
    sms_keywords: (v) => str(v, 200), ussd_template: (v) => str(v, 60),
  };
  function methodValues(body) {
    const out = {};
    for (const [k, f] of Object.entries(METHOD_FIELDS)) if (body[k] !== undefined) out[k] = f(body[k]);
    return out;
  }

  admin.post('/methods', wrap((req) => {
    const v = methodValues(req.body);
    if (!v.name) fail(400, 'Magaca geli.');
    const code = str(req.body.code || v.name, 30).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!code || db.prepare('SELECT 1 FROM methods WHERE code = ?').get(code)) fail(409, 'Habkan horay ayuu u jiraa. Xir foomkan, kadib liiska ka riix habka si aad wax uga beddesho.');
    const cols = ['code', ...Object.keys(v)];
    const r = db.prepare(`INSERT INTO methods (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(code, ...Object.values(v));
    return publicMethod(db.prepare('SELECT * FROM methods WHERE id = ?').get(r.lastInsertRowid));
  }));

  admin.patch('/methods/:id', wrap((req) => {
    const v = methodValues(req.body);
    if (!Object.keys(v).length) fail(400, 'Wax la beddelo ma jiraan.');
    const r = db.prepare(`UPDATE methods SET ${Object.keys(v).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(v), Number(req.params.id));
    if (r.changes === 0) fail(404, 'Habka lama helin.');
    return publicMethod(db.prepare('SELECT * FROM methods WHERE id = ?').get(Number(req.params.id)));
  }));

  admin.get('/notifications', wrap(() => db.prepare(`SELECT n.*, u.name AS user_name FROM notifications n LEFT JOIN users u ON u.id = n.user_id
                                                    WHERE n.user_id IS NULL ORDER BY n.id DESC LIMIT 100`).all()));
  admin.post('/notifications', wrap((req) => {
    const title = str(req.body.title, 100);
    if (!title) fail(400, 'Cinwaanka geli.');
    const userId = req.body.user_id ? Number(req.body.user_id) : null;
    notify(userId, title, str(req.body.body, 1000));
    return { ok: true };
  }));

  admin.get('/settings', wrap(() => getSettings(db)));
  admin.patch('/settings', wrap((req) => {
    const s = getSettings(db);
    const put = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
    for (const [k, v] of Object.entries(req.body || {})) if (k in s && !k.startsWith('agent_')) put.run(str(v, 500), k);
    return getSettings(db);
  }));

  admin.get('/onexbet', wrapAsync(async () => {
    if (!xbet) return { configured: false };
    try { return { configured: true, ...(await xbet.balance()) }; }
    catch (e) { return { configured: true, error: e.message }; }
  }));
  // Admin lookup shows the full name and currencyId (to set onexbet_currency_id).
  admin.get('/onexbet/player/:id', wrapAsync(async (req) => {
    if (!xbet) fail(404, '1xBet API lama dejin.');
    try { return await xbet.player(req.params.id); }
    catch (e) { fail(e instanceof xb.Refused ? 404 : 502, e.message); }
  }));

  admin.get('/agent', wrap((req) => {
    const s = getSettings(db);
    return { key: s.agent_key, last_seen: s.agent_last_seen || null, webhook: `${req.protocol}://${req.get('host')}/api/sms/incoming` };
  }));
  admin.post('/agent/rotate', wrap(() => {
    db.prepare("UPDATE settings SET value = ? WHERE key = 'agent_key'").run(crypto.randomBytes(24).toString('hex'));
    return { key: getSettings(db).agent_key };
  }));
  admin.get('/sms', wrap((req) => {
    const st = req.query.status ? String(req.query.status) : null;
    return db.prepare(`SELECT * FROM sms_messages ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 300`).all(...(st ? [st] : [])).map(publicSms);
  }));
  // Test the parser without a phone: same path as a real SMS.
  admin.post('/sms/simulate', wrap((req) => ingestSms(req.body.sender, req.body.body)));
  // Manually link an unmatched SMS to a pending deposit.
  admin.post('/sms/:id/match', wrap((req) => {
    const t = tx(db, () => {
      const row = db.prepare("SELECT * FROM sms_messages WHERE id = ? AND status IN ('unmatched','ignored')").get(Number(req.params.id));
      if (!row) fail(409, 'SMS-kan horay ayaa loo isticmaalay.');
      if (!row.amount) fail(400, 'SMS-kan lacag kuma jirto.');
      const d = db.prepare("SELECT * FROM transactions WHERE id = ? AND type = 'deposit' AND status = 'pending'").get(Number(req.body.transaction_id));
      if (!d) fail(400, 'Codsiga dhigashada lama helin.');
      return settleWithSms(row, d, `gacan · ${req.user.name}`);
    });
    return publicTx(t);
  }));
  admin.post('/sms/:id/ignore', wrap((req) => {
    db.prepare("UPDATE sms_messages SET status = 'ignored', note = ? WHERE id = ? AND status = 'unmatched'").run(`la iska dhaafay · ${req.user.name}`, Number(req.params.id));
    return { ok: true };
  }));

  api.use('/admin', admin);
  app.use('/api', api);

  // ---------- static ----------
  const pub = path.join(__dirname, '..', 'public');
  app.use('/admin', express.static(path.join(pub, 'admin')));
  app.use('/', express.static(path.join(pub, 'app')));

  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Cilad ayaa dhacday. Isku day mar kale.' : err.message });
  });

  return { app, db };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { app } = createApp({ dbFile: process.env.DB_FILE });
  app.listen(port, () => console.log(`App:   http://localhost:${port}\nAdmin: http://localhost:${port}/admin`));
}

module.exports = { createApp };
