const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const xb = require('../server/onexbet');
const { createApp } = require('../server');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

// ---- signature rules, checked against the examples in the API document ----
test('signatures match the API document examples', () => {
  const H = 'fhd.ncbf9hf2ythr';
  assert.equal(xb.confirm(76, H), 'c7fe6da2e22cd27895d46f5d851f1ae1');
  assert.equal(xb.confirm(123, H), '1bfe48f17dc7f44c285870b66360e965');
  assert.equal(xb.confirm(321, H), 'adbdf3d79ac3fd4dcc9ad239698d9503');
  // 3.5 a) and c): c = SHA256(a + b). (The document's printed MD5 for b does
  // not reproduce from its own inputs, so b follows the written rule.)
  const a = sha(`hash=${H}&lng=ru&userid=76`);
  assert.equal(a, '2c85cd8b2667ef9d8d1afb8780f2129fc82eea84fdfc71f5cc6d6869c1eed901');
  assert.equal(sha(a + 'cc8123f763fec8ca3624304756dd9991'), '2ef2aa7bdb3f2c54351a144cd8fd0869f468d7e261225bfab9792befa7bd272e');
  const cfg = { hash: H, cashierpass: '123123', cashdeskId: 77, lng: 'ru' };
  assert.equal(xb.sig.deposit(cfg, 76, '100'), sha(a + md5('summa=100&cashierpass=123123&cashdeskid=77')));
  assert.equal(xb.apiDate(new Date(Date.UTC(2023, 0, 1, 10, 0, 0))), '2023.01.01 10:00:00');
  assert.equal(xb.maskName('Abdukadir Omar'), 'Abd****** Om*');
});

// ---- a fake cashdesk that checks every signature independently ----
const CFG = { hash: 'test.hash', cashierpass: 'pw999', cashdeskId: '555', lng: 'en' };
const players = { 1001: { userId: 1001, name: 'Cali Xasan', currencyId: 1 }, 2002: { userId: 2002, name: 'Kenya Guy', currencyId: 7 } };
const codes = { good1: 25.5, good2: 3 };
const calls = [];
let mode = 'ok';
let mock, server, base;

function expectSign(req, a, b) { return req.headers.sign === sha(sha(a) + md5(b)); }

before(async () => {
  mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const H = CFG.hash, P = CFG.cashierpass, K = CFG.cashdeskId;
      let m;
      if ((m = u.pathname.match(/^\/api\/Users\/(\d+)$/))) {
        const id = m[1];
        if (!expectSign(req, `hash=${H}&userid=${id}&cashdeskid=${K}`, `userid=${id}&cashierpass=${P}&hash=${H}`)) return send(401, {});
        if (u.searchParams.get('confirm') !== md5(`${id}:${H}`)) return send(403, {});
        return players[id] ? send(200, players[id]) : send(404, {});
      }
      if ((m = u.pathname.match(/^\/api\/Deposit\/(\d+)\/(Add|Payout)$/))) {
        const id = m[1]; const b = JSON.parse(body || '{}');
        calls.push({ op: m[2], id, ...b });
        if (mode === 'down') return send(503, {});
        const part = m[2] === 'Add' ? `summa=${b.summa}&cashierpass=${P}&cashdeskid=${K}` : `code=${b.code}&cashierpass=${P}&cashdeskid=${K}`;
        if (!expectSign(req, `hash=${H}&lng=${CFG.lng}&userid=${id}`, part)) return send(401, {});
        if (b.confirm !== md5(`${id}:${H}`) || String(b.cashdeskId) !== K) return send(403, {});
        if (m[2] === 'Add') return mode === 'refuse' ? send(200, { success: false, messageId: 12, message: 'Cashdesk limit' }) : send(200, { success: true, summa: b.summa });
        if (!(b.code in codes)) return send(200, { success: false, messageId: 5, message: 'Code not found' });
        const s = codes[b.code]; delete codes[b.code];
        return send(200, { success: true, summa: s });
      }
      if ((m = u.pathname.match(/^\/api\/Cashdesk\/(\d+)\/Balance$/))) {
        const dt = u.searchParams.get('dt');
        if (!expectSign(req, `hash=${H}&cashierpass=${P}&dt=${dt}`, `dt=${dt}&cashierpass=${P}&cashdeskid=${K}`)) return send(401, {});
        return send(200, { Balance: 900, Limit: 5000 });
      }
      send(404, {});
    });
  });
  mock.listen(0); await new Promise((r) => mock.once('listening', r));
  const { app } = createApp({ dbFile: ':memory:', adminPhone: '999999', adminPassword: 'admin123', log: () => {},
    onexbet: { ...CFG, baseUrl: `http://127.0.0.1:${mock.address().port}/api/` } });
  server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); mock.close(); });

async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}

test('1xBet cashdesk flows', async () => {
  const admin = (await call('/auth/login', { method: 'POST', body: { phone: '999999', password: 'admin123' } })).data.token;
  const xm = (await call('/admin/methods', { token: admin })).data.find((m) => m.code === '1xbet');
  const evc = (await call('/admin/methods', { token: admin })).data.find((m) => m.code === 'evc');
  await call(`/admin/methods/${xm.id}`, { token: admin, method: 'PATCH', body: { deposit_enabled: true, withdraw_enabled: true } });
  assert.deepEqual((await call('/admin/onexbet', { token: admin })).data, { configured: true, balance: 900, limit: 5000 });
  assert.equal((await call('/admin/onexbet/player/2002', { token: admin })).data.currencyId, 7);

  const u = (await call('/auth/register', { method: 'POST', body: { name: 'Cali', phone: '252611234567', password: 'secret1' } })).data.token;
  const m = (await call('/methods', { token: u })).data.find((x) => x.code === '1xbet');
  assert.equal(m.api, true);
  assert.equal((await call('/onexbet/player/1001', { token: u })).data.name, 'Ca* Xas**');
  assert.equal((await call('/onexbet/player/9999', { token: u })).status, 404);

  // Collect a 1xBet withdrawal code -> wallet. currencyId not configured yet -> waits for admin.
  let r = await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: m.id, account: '1001', proof: 'good1' } });
  assert.equal(r.data.status, 'pending'); assert.match(r.data.note, /currencyId=1/);
  assert.equal(calls.length, 0, 'no money moved before currency is configured');
  await call(`/admin/transactions/${r.data.id}/reject`, { token: admin, method: 'POST', body: {} });
  await call('/admin/settings', { token: admin, method: 'PATCH', body: { onexbet_currency_id: '1' } });

  r = await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: m.id, account: '1001', proof: 'good1' } });
  assert.equal(r.data.status, 'completed', JSON.stringify(r.data)); assert.equal(r.data.amount, 25.5);
  let me = (await call('/me', { token: u })).data.user;
  assert.equal(me.balance, 25.5);
  // same code again -> blocked locally
  assert.equal((await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: m.id, account: '1001', proof: 'good1' } })).status, 409);
  // bad code -> rejected, nothing credited
  r = await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: m.id, account: '1001', proof: 'nope' } });
  assert.equal(r.data.status, 'rejected'); assert.equal(r.data.note, 'Code not found');
  // wrong-currency account -> rejected before any payout
  const before = calls.length;
  r = await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: m.id, account: '2002', proof: 'good2' } });
  assert.equal(r.data.status, 'rejected'); assert.equal(calls.length, before);

  // Wallet -> 1xBet top-up
  r = await call('/transactions', { token: u, method: 'POST', body: { type: 'withdraw', method_id: m.id, account: '1001', amount: 10 } });
  assert.equal(r.data.status, 'completed');
  assert.deepEqual(calls.at(-1), { op: 'Add', id: '1001', cashdeskId: 555, lng: 'en', summa: 10, confirm: md5('1001:test.hash') });
  me = (await call('/me', { token: u })).data.user;
  assert.equal(me.balance, 15.5); assert.equal(me.frozen, 0);

  // Cashdesk refuses -> money returned
  mode = 'refuse';
  r = await call('/transactions', { token: u, method: 'POST', body: { type: 'withdraw', method_id: m.id, account: '1001', amount: 5 } });
  assert.equal(r.data.status, 'rejected'); assert.equal(r.data.note, 'Cashdesk limit');
  me = (await call('/me', { token: u })).data.user;
  assert.equal(me.balance, 15.5); assert.equal(me.frozen, 0);

  // API down -> unknown outcome: stays pending with funds held, admin decides
  mode = 'down';
  r = await call('/transactions', { token: u, method: 'POST', body: { type: 'withdraw', method_id: m.id, account: '1001', amount: 5 } });
  assert.equal(r.data.status, 'pending'); assert.match(r.data.note, /Hubi cashdesk-ka/);
  me = (await call('/me', { token: u })).data.user;
  assert.equal(me.balance, 10.5); assert.equal(me.frozen, 5);
  mode = 'ok';

  // EVC is untouched by the 1xBet path
  assert.equal((await call('/methods', { token: u })).data.find((x) => x.id === evc.id).api, false);
});
