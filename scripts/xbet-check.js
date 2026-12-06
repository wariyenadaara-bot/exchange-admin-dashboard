// Diagnose 1xBet Cashdesk credentials without printing them.
// Usage: npm run xbet-check            (balance only)
//        npm run xbet-check -- 12345   (also look up player ID 12345)
// Tries the values as written in .env, and with HASH/CASHIERPASS swapped,
// so a mix-up between the two is found in one run.
const xb = require('../server/onexbet');

const cfg = xb.fromEnv();
if (!cfg) {
  console.log('.env: ONEXBET_HASH / ONEXBET_CASHIERPASS / ONEXBET_CASHDESK_ID lama helin');
  process.exit(1);
}
const playerId = process.argv[2];

async function attempt(label, c) {
  const api = xb.client(c);
  try {
    const b = await api.balance();
    console.log(`${label}: Balance OK ✓  haraaga=${b.balance} limit=${b.limit}`);
  } catch (e) {
    console.log(`${label}: Balance ✕  ${e.message}`);
  }
  if (playerId) {
    try {
      const p = await api.player(playerId);
      console.log(`${label}: Player OK ✓  ${xb.maskName(p.name)} currencyId=${p.currencyId}`);
    } catch (e) {
      console.log(`${label}: Player ✕  ${e.message}`);
    }
  }
}

(async () => {
  console.log(`Saacadda (UTC): ${xb.apiDate()}`);
  await attempt('A (sida .env)', cfg);
  await attempt('B (HASH<->PASS la beddelay)', { ...cfg, hash: cfg.cashierpass, cashierpass: cfg.hash });
  try {
    const r = await fetch('https://api.ipify.org');
    console.log(`IP-gaaga: ${await r.text()}`);
  } catch { /* optional */ }
})();
