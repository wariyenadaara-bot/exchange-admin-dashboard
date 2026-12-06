// Database layer: SQLite (built into Node 22.5+). All money is stored as
// integer "units" of 1/10000 dollar so balances like $20.0866 stay exact.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const UNIT = 10000;
const toUnits = (dollars) => Math.round(Number(dollars) * UNIT);
const toDollars = (units) => Number(units || 0) / UNIT;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      wallet_id TEXT NOT NULL UNIQUE,
      balance INTEGER NOT NULL DEFAULT 0,
      frozen INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0,
      promo_code TEXT NOT NULL UNIQUE,
      referred_by INTEGER REFERENCES users(id),
      referral_paid INTEGER NOT NULL DEFAULT 0,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'mobile' CHECK (kind IN ('mobile','betting')),
      color TEXT NOT NULL DEFAULT '#5a0000',
      text_color TEXT NOT NULL DEFAULT '#ffffff',
      logo_url TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      account_label TEXT NOT NULL DEFAULT 'Lambarka',
      deposit_fee_pct REAL NOT NULL DEFAULT 0,
      withdraw_fee_pct REAL NOT NULL DEFAULT 0,
      min_amount INTEGER NOT NULL DEFAULT 1000,
      max_amount INTEGER NOT NULL DEFAULT 10000000,
      deposit_enabled INTEGER NOT NULL DEFAULT 1,
      withdraw_enabled INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      type TEXT NOT NULL CHECK (type IN ('deposit','withdraw','redeem','adjust')),
      method_id INTEGER REFERENCES methods(id),
      amount INTEGER NOT NULL,
      fee INTEGER NOT NULL DEFAULT 0,
      net INTEGER NOT NULL,
      account TEXT NOT NULL DEFAULT '',
      proof TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','rejected')),
      note TEXT NOT NULL DEFAULT '',
      processed_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_status ON transactions(status, id DESC);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- NULL = everyone
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS notification_reads (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read_id INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id)
    );

    CREATE TABLE IF NOT EXISTS sms_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hash TEXT NOT NULL,
      sender TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      method_id INTEGER REFERENCES methods(id),
      amount INTEGER,
      phone TEXT NOT NULL DEFAULT '',
      tid TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unmatched' CHECK (status IN ('matched','unmatched','ignored','duplicate')),
      transaction_id INTEGER REFERENCES transactions(id),
      note TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sms_hash ON sms_messages(hash);
    CREATE INDEX IF NOT EXISTS idx_sms_status ON sms_messages(status, id DESC);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  migrate(db);
  seed(db);
  return db;
}

const DEFAULT_SETTINGS = {
  app_name: 'Sarif Wallet',
  whatsapp: '252610000000',
  points_per_dollar: '10',      // points earned per $1 of completed deposit/withdraw
  point_value: '0.001',         // $ value of 1 point when redeemed
  min_redeem_points: '100',
  referral_points: '200',       // given to referrer on referee's first completed deposit
  announcement: 'Ku soo dhawoow! Dhigasho iyo la bixid degdeg ah 24/7.',
  // --- SMS agent (auto-deposit) ---
  agent_key: '',                 // generated on first start
  agent_last_seen: '',
  sms_match_window_minutes: '180', // how old a pending deposit can be and still match an SMS
  onexbet_currency_id: '',       // 1xBet currencyId accepted (the USD one); empty = 1xBet API waits for admin
  sms_incoming_words: 'heshay,ka heshay,soo dirtay,kuu soo dirtay,lagu shubay,received,credited',
};

// Columns added after the first release.
function migrate(db) {
  const cols = db.prepare('PRAGMA table_info(methods)').all().map((c) => c.name);
  if (!cols.includes('sms_keywords')) db.exec("ALTER TABLE methods ADD COLUMN sms_keywords TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('ussd_template')) db.exec("ALTER TABLE methods ADD COLUMN ussd_template TEXT NOT NULL DEFAULT ''");
}

// How the agent phone recognises each operator's SMS, and the USSD code a
// customer dials to send money. Verify these with your operator; both are
// editable in the admin panel.
const METHOD_SMS = {
  evc: ['EVCPlus,EVC Plus,EVC,192', '*712*{number}*{amount}#'],
  zaad: ['Zaad,ZAAD,Telesom', '*220*{number}*{amount}#'],
  sahal: ['Sahal,Golis', '*883*{number}*{amount}#'],
};

// Payment methods are shown as coloured tiles with their name. Logos are left
// empty on purpose: add official logos from the admin panel only if you are
// authorised to use them.
const DEFAULT_METHODS = [
  ['evc', 'EVC PLUS', 'mobile', '#0a9bd6', '#ffffff', 'Lambarka EVC'],
  ['sahal', 'SAHAL', 'mobile', '#d62828', '#ffffff', 'Lambarka Sahal'],
  ['zaad', 'ZAAD', 'mobile', '#2fa83a', '#ffffff', 'Lambarka Zaad'],
  ['1xbet', '1XBET', 'betting', '#0d3a73', '#ffffff', 'ID-ga akoonka'],
  ['melbet', 'MELBET', 'betting', '#111111', '#f6c000', 'ID-ga akoonka'],
  ['betwinner', 'BETWINNER', 'betting', '#1b5b40', '#f6c000', 'ID-ga akoonka'],
  ['linebet', 'LINEBET', 'betting', '#0e7a2a', '#ffffff', 'ID-ga akoonka'],
  ['winwin', 'WINWIN', 'betting', '#000000', '#8be22b', 'ID-ga akoonka'],
  ['betandyou', 'BETANDYOU', 'betting', '#1d222b', '#f6c000', 'ID-ga akoonka'],
];

function seed(db) {
  const putSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) putSetting.run(k, v);

  const { n } = db.prepare('SELECT COUNT(*) AS n FROM methods').get();
  if (n === 0) {
    const ins = db.prepare(`INSERT INTO methods (code, name, kind, color, text_color, account_label, sort, instructions)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    DEFAULT_METHODS.forEach(([code, name, kind, color, text, label], i) => {
      const instr = kind === 'mobile'
        ? `Gudbi codsiga, kadibna lacagta u dir lambarkayaga ${name} adigoo isticmaalaya lambarka aad halkan ku qortay. Si toos ah ayaa laguugu shubayaa.`
        : `Dhigasho: ka samee "withdraw" akoonkaaga ${name} kadibna geli code-ka. La bixid: geli ID-ga akoonkaaga.`;
      ins.run(code, name, kind, color, text, label, i, instr);
    });
    // Start with EVC Plus only; switch the others on from Admin → Hababka lacagta.
    db.exec("UPDATE methods SET deposit_enabled = 0, withdraw_enabled = 0 WHERE code != 'evc'");
  }
  const setSms = db.prepare("UPDATE methods SET sms_keywords = ?, ussd_template = ? WHERE code = ? AND sms_keywords = '' AND ussd_template = ''");
  for (const [code, [kw, ussd]] of Object.entries(METHOD_SMS)) setSms.run(kw, ussd, code);
  if (!db.prepare("SELECT value FROM settings WHERE key = 'agent_key'").get().value) {
    db.prepare("UPDATE settings SET value = ? WHERE key = 'agent_key'").run(require('node:crypto').randomBytes(24).toString('hex'));
  }
}

function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

// Run fn inside a transaction; rolls back on throw.
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { open, getSettings, tx, toUnits, toDollars, UNIT };
