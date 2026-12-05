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
