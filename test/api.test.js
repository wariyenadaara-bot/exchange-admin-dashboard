const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

let server, base;
before(async () => {
  const { app } = createApp({ dbFile: ':memory:', adminPhone: '999999', adminPassword: 'admin123', log: () => {} });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

test('full deposit / withdraw / referral flow', async () => {
  const admin = (await call('/auth/login', { method: 'POST', body: { phone: '999999', password: 'admin123' } })).data.token;
  assert.ok(admin);

  const a = await call('/auth/register', { method: 'POST', body: { name: 'Ali', phone: '252611111111', password: 'secret1' } });
  assert.equal(a.status, 200);
  const alice = a.data.token;
  const b = await call('/auth/register', { method: 'POST', body: { name: 'Bashir', phone: '252622222222', password: 'secret2', promo_code: a.data.user.promo_code } });
  const bob = b.data.token;

  // non-admin cannot reach admin endpoints
  assert.equal((await call('/admin/stats', { token: bob })).status, 403);

  assert.deepEqual((await call('/methods', { token: bob })).data.map((m) => m.code), ['evc']);
  const all = (await call('/admin/methods', { token: admin })).data;
  await call(`/admin/methods/${all.find((m) => m.code === '1xbet').id}`, { token: admin, method: 'PATCH', body: { deposit_enabled: true, withdraw_enabled: true } });
  const methods = (await call('/methods', { token: bob })).data;
  const evc = methods.find((m) => m.code === 'evc');
  await call(`/admin/methods/${evc.id}`, { token: admin, method: 'PATCH', body: { deposit_fee_pct: 1, account_number: '615000000' } });

  // deposit $20 with 1% fee -> $19.80 credited after approval
  const dep = await call('/transactions', { token: bob, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 20, account: '252622222222', proof: 'TX123' } });
  assert.equal(dep.status, 200, JSON.stringify(dep.data));
  assert.equal(dep.data.status, 'pending');
  // duplicate proof rejected
  const dup = await call('/transactions', { token: bob, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 5, account: 'x', proof: 'TX123' } });
  assert.equal(dup.status, 409);

  assert.equal((await call('/me', { token: bob })).data.user.balance, 0);
  const ok = await call(`/admin/transactions/${dep.data.id}/approve`, { token: admin, method: 'POST', body: {} });
  assert.equal(ok.data.status, 'completed');
  // cannot approve twice
  assert.equal((await call(`/admin/transactions/${dep.data.id}/approve`, { token: admin, method: 'POST', body: {} })).status, 409);

  let me = (await call('/me', { token: bob })).data.user;
  assert.equal(me.balance, 19.8);
  assert.equal(me.points, 200); // 10 pts per $1
  // referrer got referral points
  assert.equal((await call('/me', { token: alice })).data.user.points, 200);

  // withdraw more than balance fails
  const xbet = methods.find((m) => m.code === '1xbet');
  assert.equal((await call('/transactions', { token: bob, method: 'POST', body: { type: 'withdraw', method_id: xbet.id, amount: 50, account: '123' } })).status, 400);

  // withdraw $10 -> frozen; reject -> returned
  const w1 = await call('/transactions', { token: bob, method: 'POST', body: { type: 'withdraw', method_id: xbet.id, amount: 10, account: '55555' } });
  me = (await call('/me', { token: bob })).data.user;
  assert.equal(me.balance, 9.8); assert.equal(me.frozen, 10);
  await call(`/admin/transactions/${w1.data.id}/reject`, { token: admin, method: 'POST', body: { note: 'ID khalad' } });
  me = (await call('/me', { token: bob })).data.user;
  assert.equal(me.balance, 19.8); assert.equal(me.frozen, 0);

  // withdraw $5 approved -> gone
  const w2 = await call('/transactions', { token: bob, method: 'POST', body: { type: 'withdraw', method_id: xbet.id, amount: 5, account: '55555' } });
  await call(`/admin/transactions/${w2.data.id}/approve`, { token: admin, method: 'POST', body: {} });
  me = (await call('/me', { token: bob })).data.user;
  assert.equal(me.balance, 14.8); assert.equal(me.frozen, 0);

  // redeem points: 250 pts * $0.001 = $0.25
  const r = await call('/points/redeem', { token: bob, method: 'POST' });
  assert.equal(r.data.credited, 0.25);
  me = (await call('/me', { token: bob })).data.user;
  assert.equal(me.balance, 15.05); assert.equal(me.points, 0);

  // notifications were created
  const notes = (await call('/notifications', { token: bob })).data;
  assert.ok(notes.some((n) => n.title.includes('diiday')));

  // block user -> session revoked
  await call(`/admin/users/${me.id}`, { token: admin, method: 'PATCH', body: { status: 'blocked' } });
  assert.equal((await call('/me', { token: bob })).status, 401);
});

test('validation', async () => {
  assert.equal((await call('/auth/register', { method: 'POST', body: { name: 'X', phone: '1', password: '1' } })).status, 400);
  assert.equal((await call('/auth/login', { method: 'POST', body: { phone: '999999', password: 'wrong' } })).status, 401);
  assert.equal((await call('/me')).status, 401);
});

const sms = require('../server/sms');
test('sms parser', () => {
  const t = '[-EVCPlus-] Waxaad $20.5 ka heshay 252615551234, Tix: 98765432, Tar: 05/12/26 14:20:11, Haraagaagu waa $120.50';
  assert.equal(sms.parseAmount(t), 20.5);
  assert.equal(sms.parsePhone(t), '615551234');
  assert.equal(sms.parseTid(t), '98765432');
  assert.equal(sms.parsePhone('Tix: 612345678 ka heshay 0634445566'), '634445566');
  assert.ok(sms.isIncoming(t, 'heshay,received'));
  assert.ok(!sms.isIncoming('Waxaad $5 u dirtay 615551234', 'heshay,received'));
});

test('SMS agent auto-approves deposits', async () => {
  const admin = (await call('/auth/login', { method: 'POST', body: { phone: '999999', password: 'admin123' } })).data.token;
  const ag = (await call('/admin/agent', { token: admin })).data;
  const evc = (await call('/admin/methods', { token: admin })).data.find((m) => m.code === 'evc');
  await call(`/admin/methods/${evc.id}`, { token: admin, method: 'PATCH', body: { deposit_fee_pct: 0 } });
  const u = (await call('/auth/register', { method: 'POST', body: { name: 'Cali', phone: '252615551234', password: 'secret1' } })).data.token;
  const hook = (text, key = ag.key) => fetch(`${base}/sms/incoming`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-Key': key }, body: JSON.stringify({ from: 'EVCPlus', text }) }).then(async (r) => ({ status: r.status, data: await r.json() }));

  assert.equal((await hook('x', 'wrong')).status, 401);

  // 1) request first, then SMS arrives -> auto completed (no TID needed)
  const d = (await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 10, account: '0615551234' } })).data;
  assert.equal(d.status, 'pending');
  const sms1 = '[-EVCPlus-] Waxaad $10 ka heshay 252615551234, Tix: 11112222, Haraagaagu waa $50';
  const r1 = await hook(sms1);
  assert.equal(r1.data.status, 'matched');
  assert.equal(r1.data.matched, d.ref);
  let me = (await call('/me', { token: u })).data.user;
  assert.equal(me.balance, 10);
  assert.equal((await call(`/transactions/${d.id}`, { token: u })).data.proof, '11112222');

  // forwarder retry / same TID -> duplicate, no double credit
  assert.equal((await hook(sms1)).data.status, 'duplicate');
  assert.equal((await hook('[-EVCPlus-] Waxaad $10 ka heshay 252615551234, Tix: 11112222')).data.status, 'duplicate');

  // outgoing SMS ignored
  assert.equal((await hook('[-EVCPlus-] Waxaad $3 u dirtay 252615551234, Tix: 333')).data.status, 'ignored');

  // 2) SMS first (unmatched), then request -> completed instantly
  assert.equal((await hook('[-EVCPlus-] Waxaad $7 ka heshay 615551234, Tix: 44445555')).data.status, 'unmatched');
  const d2 = (await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 7, account: '615551234' } })).data;
  assert.equal(d2.status, 'completed');

  // 3) customer sent a different amount than requested -> credited what arrived
  const d3 = (await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 5, account: '615551234' } })).data;
  await hook('[-EVCPlus-] Waxaad $4 ka heshay 615551234, Tix: 66667777');
  const t3 = (await call(`/transactions/${d3.id}`, { token: u })).data;
  assert.equal(t3.status, 'completed'); assert.equal(t3.amount, 4);
  me = (await call('/me', { token: u })).data.user;
  assert.equal(me.balance, 21);

  // 4) unknown sender phone -> stays unmatched; admin links manually
  const d4 = (await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 2, account: '615551234' } })).data;
  const r4 = await hook('[-EVCPlus-] Waxaad $2 ka heshay 617778888, Tix: 99990000');
  assert.equal(r4.data.status, 'unmatched');
  const row = (await call('/admin/sms?status=unmatched', { token: admin })).data.find((x) => x.tid === '99990000');
  const linked = await call(`/admin/sms/${row.id}/match`, { token: admin, method: 'POST', body: { transaction_id: d4.id } });
  assert.equal(linked.data.status, 'completed');
  assert.equal((await call(`/admin/sms/${row.id}/match`, { token: admin, method: 'POST', body: { transaction_id: d4.id } })).status, 409);
  assert.equal((await call('/me', { token: u })).data.user.balance, 23);
});

test('real EVC Plus SMS (no TID)', async () => {
  const admin = (await call('/auth/login', { method: 'POST', body: { phone: '999999', password: 'admin123' } })).data.token;
  const ag = (await call('/admin/agent', { token: admin })).data;
  const evc = (await call('/admin/methods', { token: admin })).data.find((m) => m.code === 'evc');
  const u = (await call('/auth/register', { method: 'POST', body: { name: 'Hodan', phone: '252617770001', password: 'secret1' } })).data.token;
  const real = '[-EVCPLUS-] waxaad $200 ka heshay 0617770001, Tar: 05/12/26 16:11:45 haraagagu waa $2,542.61.\nLa soo deg App-ka WAAFI http://onelink.to/waafi';
  assert.equal(sms.fallbackTid(real, '617770001'), 'T261205161145-617770001');
  const d = (await call('/transactions', { token: u, method: 'POST', body: { type: 'deposit', method_id: evc.id, amount: 200, account: '0617770001' } })).data;
  const hook = (text) => fetch(`${base}/sms/incoming`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-Key': ag.key }, body: JSON.stringify({ from: '192', text }) }).then((r) => r.json());
  const r = await hook(real);
  assert.equal(r.status, 'matched'); assert.equal(r.matched, d.ref);
  // same transfer forwarded again with different trailing text -> still a duplicate
  assert.equal((await hook(real.split('\n')[0])).status, 'duplicate');
  assert.equal((await call('/me', { token: u })).data.user.balance, 200);
});
