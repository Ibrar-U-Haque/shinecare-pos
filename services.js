// Data layer + business logic (runs in Electron main process).
// SQLite via sql.js (pure WebAssembly, no native build needed). The DB file
// lives in the user's AppData folder and is saved after every write.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const initSqlJs = require('sql.js');

let SQL, db, dbFile, saveTimer;

const hash = (s) => crypto.createHash('sha256').update('shinecare::' + s).digest('hex');
// Passwords: scrypt with a random salt per user. Old SHA-256 hashes still verify and get upgraded on login.
function pwHash(p) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(String(p), salt, 64).toString('hex')}`;
}
function pwCheck(p, stored) {
  stored = String(stored || '');
  if (stored.startsWith('scrypt$')) {
    const [, salt, h] = stored.split('$');
    const a = Buffer.from(h, 'hex');
    const b = crypto.scryptSync(String(p), salt, 64);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return stored === hash(p);
}
// Owner recovery code: 16 random chars (no look-alike letters), shown once, stored only as a scrypt hash.
const DEFAULT_OWNER_PW = 'admin123'; // factory password of the first owner account (must be changed at first login)
const RC_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRecoveryCode() {
  const b = crypto.randomBytes(16);
  const s = Array.from(b, (x) => RC_ALPHA[x % RC_ALPHA.length]).join('');
  return s.match(/.{4}/g).join('-');
}
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const RC_MAX_FAILS = 5, RC_LOCK_MIN = 15;
function checkNewPassword(p, old) {
  p = String(p || '');
  if (p.length < 6) throw new Error('New password must be at least 6 characters');
  if (old !== undefined && p === old) throw new Error('New password must be different from the current one');
  if (['admin123', 'admin1234', '1234', '123456', 'password'].includes(p.toLowerCase())) throw new Error('This password is too easy to guess');
  return p;
}
const pad = (n) => String(n).padStart(2, '0');
function now() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// ---------- low level ----------
function all(sql, params = []) {
  const st = db.prepare(sql);
  st.bind(params);
  const rows = [];
  while (st.step()) rows.push(st.getAsObject());
  st.free();
  return rows;
}
function get(sql, params = []) {
  return all(sql, params)[0] || null;
}
function run(sql, params = []) {
  db.run(sql, params);
  const lastId = get('SELECT last_insert_rowid() AS id').id;
  const changes = db.getRowsModified();
  scheduleSave();
  return { lastId, changes };
}
function tx(fn) {
  db.run('BEGIN');
  try {
    const res = fn();
    db.run('COMMIT');
    flush(); // save immediately so a sale is never lost on power cut
    return res;
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}
function flush() {
  if (!db) return;
  clearTimeout(saveTimer);
  const tmp = dbFile + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(db.export()));
  fs.renameSync(tmp, dbFile);
}
function exportDb() {
  return Buffer.from(db.export());
}
async function importDb(buf) {
  const test = new SQL.Database(new Uint8Array(buf));
  test.exec('SELECT count(*) FROM settings'); // validates it is our DB
  db.close();
  db = test;
  migrate();
  flush();
}

function setting(key, def = '') {
  const r = get('SELECT value FROM settings WHERE key=?', [key]);
  return r ? r.value : def;
}
function audit(user_id, action, details = '') {
  db.run('INSERT INTO audit_log(created_at,user_id,action,details) VALUES(?,?,?,?)', [now(), user_id || null, action, details]);
}

// ---------- schema ----------
const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'cashier', active INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS brands(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS units(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, sku TEXT, barcode TEXT UNIQUE,
  category_id INTEGER, brand_id INTEGER, unit_id INTEGER, cost REAL DEFAULT 0, price REAL DEFAULT 0,
  stock REAL DEFAULT 0, min_stock REAL DEFAULT 5, active INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE, whatsapp TEXT,
  address TEXT, area TEXT, credit_limit REAL DEFAULT 0, balance REAL DEFAULT 0, notes TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, address TEXT,
  balance REAL DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT, opened_at TEXT, closed_at TEXT,
  opening_cash REAL DEFAULT 0, closing_cash REAL, expected_cash REAL, difference REAL, notes TEXT, status TEXT DEFAULT 'open');
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY, invoice_no TEXT UNIQUE, created_at TEXT, user_id INTEGER,
  shift_id INTEGER, customer_id INTEGER, sale_type TEXT DEFAULT 'cash', payment_method TEXT DEFAULT 'cash',
  subtotal REAL, item_discount REAL DEFAULT 0, discount REAL DEFAULT 0, tax REAL DEFAULT 0, delivery_charges REAL DEFAULT 0,
  total REAL, paid REAL DEFAULT 0, change_due REAL DEFAULT 0, due REAL DEFAULT 0, cost_total REAL DEFAULT 0,
  is_delivery INTEGER DEFAULT 0, delivery_name TEXT, delivery_phone TEXT, delivery_address TEXT,
  delivery_status TEXT, rider TEXT, order_source TEXT DEFAULT 'counter', status TEXT DEFAULT 'completed', notes TEXT);
CREATE TABLE IF NOT EXISTS sale_items(id INTEGER PRIMARY KEY, sale_id INTEGER, product_id INTEGER, name TEXT,
  qty REAL, price REAL, cost REAL, discount REAL DEFAULT 0, total REAL);
CREATE TABLE IF NOT EXISTS held_sales(id INTEGER PRIMARY KEY, created_at TEXT, user_id INTEGER, label TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS customer_ledger(id INTEGER PRIMARY KEY, customer_id INTEGER, created_at TEXT, type TEXT,
  ref TEXT, debit REAL DEFAULT 0, credit REAL DEFAULT 0, balance_after REAL, method TEXT, user_id INTEGER, shift_id INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, created_at TEXT, supplier_id INTEGER, ref TEXT,
  total REAL, paid REAL DEFAULT 0, user_id INTEGER, notes TEXT);
CREATE TABLE IF NOT EXISTS purchase_items(id INTEGER PRIMARY KEY, purchase_id INTEGER, product_id INTEGER, name TEXT,
  qty REAL, cost REAL, total REAL);
CREATE TABLE IF NOT EXISTS stock_moves(id INTEGER PRIMARY KEY, product_id INTEGER, created_at TEXT, qty REAL,
  type TEXT, ref TEXT, note TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, created_at TEXT, category TEXT, amount REAL, note TEXT,
  user_id INTEGER, shift_id INTEGER);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, created_at TEXT, user_id INTEGER, action TEXT, details TEXT);
CREATE INDEX IF NOT EXISTS ix_sales_date ON sales(created_at);
CREATE INDEX IF NOT EXISTS ix_sales_shift ON sales(shift_id);
CREATE INDEX IF NOT EXISTS ix_ledger_cust ON customer_ledger(customer_id);
`;

let withSample = false; // sample products/customers only for the demo video (--demo)
function migrate() {
  db.exec(SCHEMA);
  const cols = all('PRAGMA table_info(sales)').map((c) => c.name);
  if (!cols.includes('return_shift_id')) db.run('ALTER TABLE sales ADD COLUMN return_shift_id INTEGER');
  if (!cols.includes('returned_at')) db.run('ALTER TABLE sales ADD COLUMN returned_at TEXT');
  if (!cols.includes('refund')) db.run('ALTER TABLE sales ADD COLUMN refund REAL DEFAULT 0');
  // item-wise (partial) returns
  if (!cols.includes('ret_amount')) db.run('ALTER TABLE sales ADD COLUMN ret_amount REAL DEFAULT 0');
  if (!cols.includes('ret_cost')) db.run('ALTER TABLE sales ADD COLUMN ret_cost REAL DEFAULT 0');
  const icols = all('PRAGMA table_info(sale_items)').map((c) => c.name);
  if (!icols.includes('returned_qty')) db.run('ALTER TABLE sale_items ADD COLUMN returned_qty REAL DEFAULT 0');
  if (!icols.includes('returned_amount')) db.run('ALTER TABLE sale_items ADD COLUMN returned_amount REAL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS sale_returns(id INTEGER PRIMARY KEY, return_no TEXT UNIQUE, sale_id INTEGER, created_at TEXT,
      user_id INTEGER, shift_id INTEGER, amount REAL DEFAULT 0, khata_credit REAL DEFAULT 0, refund REAL DEFAULT 0, method TEXT,
      cost REAL DEFAULT 0, delivery_refund REAL DEFAULT 0, reason TEXT);
    CREATE TABLE IF NOT EXISTS sale_return_items(id INTEGER PRIMARY KEY, return_id INTEGER, sale_item_id INTEGER, product_id INTEGER,
      name TEXT, qty REAL, amount REAL);
    CREATE INDEX IF NOT EXISTS ix_sret_sale ON sale_returns(sale_id);
    CREATE INDEX IF NOT EXISTS ix_sret_shift ON sale_returns(shift_id);`);
  const ucols = all('PRAGMA table_info(users)').map((c) => c.name);
  if (!ucols.includes('recovery_hash')) db.run('ALTER TABLE users ADD COLUMN recovery_hash TEXT');
  if (!ucols.includes('recovery_at')) db.run('ALTER TABLE users ADD COLUMN recovery_at TEXT');
  if (!ucols.includes('must_change')) {
    db.run('ALTER TABLE users ADD COLUMN must_change INTEGER DEFAULT 0');
    // anyone still on a factory-default password must change it at next login
    db.run('UPDATE users SET must_change=1 WHERE password_hash IN (?,?)', [hash('admin123'), hash('1234')]);
  }
  const has = get("SELECT count(*) c FROM settings").c;
  if (!has) seed(withSample);
  if (!get("SELECT 1 x FROM settings WHERE key='mig_negstock_off'")) {
    // one-time: turn OFF selling items that are out of stock (owner can turn it back on in Settings)
    db.run("INSERT INTO settings(key,value) VALUES('allow_negative_stock','0') ON CONFLICT(key) DO UPDATE SET value='0'");
    db.run("INSERT INTO settings(key,value) VALUES('mig_negstock_off','1')");
  }
}

function seed(sample) {
  const t = now();
  const defaults = {
    store_name: 'Shine Care General Store',
    store_address: '',
    store_phone: '',
    store_tagline: 'Quality groceries at your doorstep',
    receipt_footer: 'Thank you for shopping with us!\nSold items can be exchanged within 3 days with receipt.',
    currency: 'Rs.',
    tax_percent: '0',
    default_delivery_charges: '50',
    free_delivery_above: '3000',
    credit_alert_percent: '80',
    receipt_width: '80mm',
    receipt_printer: '',
    label_printer: '',
    a4_printer: '',
    invoice_prefix: 'INV-',
    allow_negative_stock: '0',
    shift_names: 'Morning,Evening,Night',
  };
  for (const [k, v] of Object.entries(defaults)) db.run('INSERT INTO settings VALUES(?,?)', [k, v]);

  const U = 'INSERT INTO users(name,username,password_hash,role,created_at,must_change) VALUES(?,?,?,?,?,1)';
  // Fresh install: only the owner login. Everything else the shop adds itself (or restores from a backup).
  db.run(U, ['Store Owner', 'admin', pwHash(DEFAULT_OWNER_PW), 'owner', t]);
  ['pc', 'pack', 'kg', 'litre', 'dozen', 'box'].forEach((c) => db.run('INSERT INTO units(name) VALUES(?)', [c]));
  if (!sample) return;

  // ---- demo-only sample data ----
  db.run(U, ['Muhammad Khan', 'khan', pwHash('1234'), 'cashier', t]);
  db.run(U, ['Ibrar', 'ibrar', pwHash('1234'), 'cashier', t]);

  ['Groceries', 'Beverages', 'Snacks', 'Dairy', 'Household', 'Personal Care', 'Bakery'].forEach((c) => db.run('INSERT INTO categories(name) VALUES(?)', [c]));
  ['National', 'Nestle', 'Shan', 'Unilever', 'Sample Brand'].forEach((c) => db.run('INSERT INTO brands(name) VALUES(?)', [c]));

  const cat = (n) => get('SELECT id FROM categories WHERE name=?', [n]).id;
  const br = (n) => get('SELECT id FROM brands WHERE name=?', [n]).id;
  const un = (n) => get('SELECT id FROM units WHERE name=?', [n]).id;
  const P = [
    ['Basmati Rice 5kg', 'SKU-1001', '8901000000011', 'Groceries', 'National', 'pack', 1850, 2050, 29],
    ['Cooking Oil 1L', 'SKU-1002', '8901000000028', 'Groceries', 'National', 'litre', 520, 580, 59],
    ['Sugar 1kg', 'SKU-1003', '8901000000035', 'Groceries', 'Sample Brand', 'kg', 140, 160, 80],
    ['Flour (Atta) 10kg', 'SKU-1004', '8901000000042', 'Groceries', 'Sample Brand', 'pack', 1150, 1250, 25],
    ['Red Chilli Powder 200g', 'SKU-1005', '8901000000059', 'Groceries', 'Shan', 'pack', 190, 230, 40],
    ['Mineral Water 1.5L', 'SKU-2001', '8901000000066', 'Beverages', 'Nestle', 'pc', 70, 90, 120],
    ['Cola 1.5L', 'SKU-2002', '8901000000073', 'Beverages', 'Sample Brand', 'pc', 160, 200, 119],
    ['Mango Juice 1L', 'SKU-2003', '8901000000080', 'Beverages', 'Nestle', 'pack', 180, 220, 60],
    ['Tea 450g', 'SKU-2004', '8901000000097', 'Beverages', 'Unilever', 'pack', 980, 1090, 30],
    ['Chocolate Bar 40g', 'SKU-3002', '8901000000103', 'Snacks', 'Nestle', 'pc', 60, 85, 179],
    ['Biscuits Family Pack', 'SKU-3003', '8901000000110', 'Snacks', 'Sample Brand', 'pack', 80, 110, 89],
    ['Potato Chips 60g', 'SKU-3004', '8901000000117', 'Snacks', 'Sample Brand', 'pack', 55, 70, 3],
    ['Fresh Milk 1L', 'SKU-4001', '8901000000127', 'Dairy', 'Nestle', 'pack', 200, 230, 69],
    ['Yogurt 500g', 'SKU-4002', '8901000000134', 'Dairy', 'Nestle', 'pc', 130, 160, 20],
    ['Butter 200g', 'SKU-4003', '8901000000141', 'Dairy', 'Sample Brand', 'pack', 360, 420, 28],
    ['Dish Wash Liquid 500ml', 'SKU-5001', '8901000000158', 'Household', 'Unilever', 'pc', 220, 270, 39],
    ['Laundry Detergent 1kg', 'SKU-5002', '8901000000165', 'Household', 'Unilever', 'pack', 380, 450, 34],
    ['Bath Soap', 'SKU-6001', '8901000000172', 'Personal Care', 'Unilever', 'pc', 95, 120, 4],
    ['Shampoo 180ml', 'SKU-6002', '8901000000189', 'Personal Care', 'Unilever', 'pc', 340, 399, 22],
    ['Bread Large', 'SKU-7001', '8901000000196', 'Bakery', 'Sample Brand', 'pc', 150, 180, 15],
  ];
  for (const p of P) {
    db.run(
      'INSERT INTO products(name,sku,barcode,category_id,brand_id,unit_id,cost,price,stock,min_stock,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [p[0], p[1], p[2], cat(p[3]), br(p[4]), un(p[5]), p[6], p[7], p[8], 5, t]
    );
  }
  db.run('INSERT INTO customers(name,phone,whatsapp,address,area,credit_limit,created_at) VALUES(?,?,?,?,?,?,?)',
    ['Ahmed Ali', '03001234567', '03001234567', 'House 12, Street 4', 'Gulshan Colony', 5000, t]);
  db.run('INSERT INTO customers(name,phone,whatsapp,address,area,credit_limit,created_at) VALUES(?,?,?,?,?,?,?)',
    ['Bilal Hussain', '03111234567', '03111234567', 'Flat 3, Block B', 'Model Town', 10000, t]);
  db.run('INSERT INTO suppliers(name,phone,address,created_at) VALUES(?,?,?,?)', ['City Wholesale', '0321-5555555', 'Wholesale Market', t]);
}

async function init(file, opts = {}) {
  withSample = !!opts.sample;
  dbFile = file;
  SQL = await initSqlJs({ locateFile: (f) => path.join(path.dirname(require.resolve('sql.js')), f) });
  db = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database();
  migrate();
  flush();
}

// ---------- business operations ----------
function shiftTotals(shift_id) {
  const s = get('SELECT * FROM shifts WHERE id=?', [shift_id]);
  if (!s) return null;
  // Sale figures are net of item-wise returns (ret_amount / ret_cost).
  const sales = get(`SELECT count(*) cnt, coalesce(sum(total - ret_amount),0) total,
      coalesce(sum(CASE WHEN sale_type='cash' THEN total - ret_amount ELSE 0 END),0) cash_sales,
      coalesce(sum(CASE WHEN sale_type='credit' THEN total - ret_amount ELSE 0 END),0) credit_sales,
      coalesce(sum(CASE WHEN payment_method='cash' THEN paid - change_due ELSE 0 END),0) cash_in,
      coalesce(sum(CASE WHEN payment_method<>'cash' THEN paid - change_due ELSE 0 END),0) other_in,
      coalesce(sum(delivery_charges),0) delivery, coalesce(sum(total - ret_amount - (cost_total - ret_cost) - delivery_charges),0) profit
    FROM sales WHERE shift_id=? AND status='completed'`, [shift_id]);
  // Money received at sale time stays in the shift where the sale happened (even if returned later).
  const inflow = get(`SELECT coalesce(sum(CASE WHEN payment_method='cash' THEN paid - change_due ELSE 0 END),0) cash,
      coalesce(sum(CASE WHEN payment_method<>'cash' THEN paid - change_due ELSE 0 END),0) other
    FROM sales WHERE shift_id=? AND status IN ('completed','returned')`, [shift_id]);
  sales.cash_in = inflow.cash; sales.other_in = inflow.other;
  // Refunds are deducted from the shift in which the return was done.
  // Old-style full returns (before item-wise returns existed) + item-wise return refunds paid in cash.
  const legacy = get(`SELECT coalesce(sum(refund),0) v FROM sales WHERE return_shift_id=? AND status='returned' AND payment_method='cash'
      AND id NOT IN (SELECT sale_id FROM sale_returns)`, [shift_id]).v;
  const itemRet = get(`SELECT coalesce(sum(refund),0) v FROM sale_returns WHERE shift_id=? AND method='cash'`, [shift_id]).v;
  const returns = r2(legacy + itemRet);
  const recv = get(`SELECT coalesce(sum(CASE WHEN method='cash' THEN credit ELSE 0 END),0) cash,
      coalesce(sum(credit),0) total FROM customer_ledger WHERE shift_id=? AND type='payment'`, [shift_id]);
  const exp = get('SELECT coalesce(sum(amount),0) v FROM expenses WHERE shift_id=?', [shift_id]).v;
  const expected = r2(s.opening_cash + sales.cash_in + recv.cash - exp - returns);
  return { shift: s, sales, credit_received: recv, expenses: exp, returns, expected_cash: expected,
    user: get('SELECT name FROM users WHERE id=?', [s.user_id]) };
}

// ---------- session (who is logged in, kept in the main process) ----------
let session = null;
const ROLES = ['owner', 'manager', 'cashier'];
function currentUser() {
  if (!session) throw new Error('Please log in first');
  const u = get('SELECT id, role, active FROM users WHERE id=?', [session.id]);
  if (!u || !u.active) { session = null; throw new Error('Please log in first'); }
  return u;
}
function requireManager(_user_id, what) {
  const u = currentUser();
  if (!['owner', 'manager'].includes(u.role)) throw new Error(`Only the owner or a manager can do this: ${what}`);
}
function requireOwner(what) {
  if (currentUser().role !== 'owner') throw new Error(`Only the owner can do this: ${what}`);
}

const api = {
  login({ username, password, role }) {
    const row = get('SELECT id,name,username,role,active,password_hash,must_change FROM users WHERE username=?', [String(username || '').trim().toLowerCase()]);
    if (!row || !pwCheck(String(password || ''), row.password_hash)) throw new Error('Incorrect username or password');
    if (!row.active) throw new Error('This user account is inactive');
    // The role tab picked on the login screen must match the account's role.
    if (role && role !== row.role) {
      const cap = (r) => r.charAt(0).toUpperCase() + r.slice(1);
      audit(row.id, 'login_wrong_role', `${row.username} tried ${role} tab`);
      const an = /^[aeiou]/i.test(role) ? 'an' : 'a';
      throw new Error(`ROLE|${row.role}|This is not ${an} ${cap(role)} account. Please select the ${cap(row.role)} tab.`);
    }
    // upgrade old SHA-256 hashes to scrypt on successful login
    if (!String(row.password_hash).startsWith('scrypt$')) db.run('UPDATE users SET password_hash=? WHERE id=?', [pwHash(String(password)), row.id]);
    session = { id: row.id };
    audit(row.id, 'login', row.username);
    flush();
    return { id: row.id, name: row.name, username: row.username, role: row.role, active: row.active, must_change: row.must_change ? 1 : 0 };
  },
  logout() {
    session = null;
    return true;
  },
  saveUser({ id, name, username, password, role, active }) {
    requireOwner('Create/edit users');
    username = String(username || '').trim().toLowerCase();
    if (!username || !String(name || '').trim()) throw new Error('Name and username are required');
    if (!ROLES.includes(role)) throw new Error('Invalid role');
    if (password && String(password).length < 6) throw new Error('Password must be at least 6 characters');
    if (id) {
      if (id === session.id && (role !== 'owner' || !active)) throw new Error('You cannot remove your own owner role or deactivate your own account');
      run('UPDATE users SET name=?,username=?,role=?,active=? WHERE id=?', [name, username, role, active ? 1 : 0, id]);
      if (password) run('UPDATE users SET password_hash=?, must_change=1 WHERE id=?', [pwHash(password), id]);
    } else {
      if (!password) throw new Error('Password is required');
      run('INSERT INTO users(name,username,password_hash,role,created_at,must_change) VALUES(?,?,?,?,?,1)', [name, username, pwHash(password), role, now()]);
    }
    return true;
  },
  changePassword({ old_password, new_password }) {
    const me = currentUser();
    const u = get('SELECT password_hash FROM users WHERE id=?', [me.id]);
    if (!pwCheck(String(old_password || ''), u.password_hash)) throw new Error('Current password is incorrect');
    new_password = checkNewPassword(new_password, old_password);
    run('UPDATE users SET password_hash=?, must_change=0 WHERE id=?', [pwHash(new_password), me.id]);
    audit(me.id, 'password_change', '');
    return true;
  },

  // Login screen (no session): is this a fresh install where the owner still has the factory password?
  // Returns only what the first-run hint needs; goes false as soon as the owner changes the password.
  setupInfo() {
    const owners = all("SELECT username, password_hash FROM users WHERE role='owner' AND active=1 AND must_change=1");
    const o = owners.find((u) => pwCheck(DEFAULT_OWNER_PW, u.password_hash));
    return o ? { firstRun: true, username: o.username, password: DEFAULT_OWNER_PW } : { firstRun: false };
  },

  /* ---- Owner recovery code ---- */
  recoveryStatus() {
    const me = currentUser();
    if (me.role !== 'owner') return { owner: false };
    const u = get('SELECT recovery_hash, recovery_at FROM users WHERE id=?', [me.id]);
    return { owner: true, has: !!u.recovery_hash, created_at: u.recovery_at || null };
  },
  // Make (or replace) the logged-in owner's recovery code. The plain code is returned only this once.
  generateRecoveryCode() {
    const me = currentUser();
    if (me.role !== 'owner') throw new Error('Only an owner can create a recovery code');
    const code = newRecoveryCode();
    run('UPDATE users SET recovery_hash=?, recovery_at=? WHERE id=?', [pwHash(normCode(code)), now(), me.id]);
    audit(me.id, 'recovery_code_created', '');
    return { code, username: me.username };
  },
  // Called from the login screen (no session). Resets an owner's password with their recovery code.
  recoverPassword({ username, code, new_password }) {
    const lockUntil = Number(setting('rc_lock_until', '0'));
    if (Date.now() < lockUntil) {
      const mins = Math.ceil((lockUntil - Date.now()) / 60000);
      throw new Error(`Too many wrong attempts. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`);
    }
    checkNewPassword(new_password); // validate first, so a weak password never uses up the code
    const uname = String(username || '').trim().toLowerCase();
    const row = get('SELECT id, username, role, active, recovery_hash FROM users WHERE username=?', [uname]);
    const ok = row && row.role === 'owner' && row.active && row.recovery_hash && pwCheck(normCode(code), row.recovery_hash);
    const save = (k, v) => db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, String(v)]);
    if (!ok) {
      const fails = Number(setting('rc_fails', '0')) + 1;
      if (fails >= RC_MAX_FAILS) { save('rc_lock_until', Date.now() + RC_LOCK_MIN * 60000); save('rc_fails', 0); }
      else save('rc_fails', fails);
      audit(row ? row.id : null, 'recovery_failed', uname);
      flush();
      const left = RC_MAX_FAILS - fails;
      throw new Error(fails >= RC_MAX_FAILS ? `Too many wrong attempts. Recovery is locked for ${RC_LOCK_MIN} minutes.`
        : `Username or recovery code is incorrect. ${left} attempt${left > 1 ? 's' : ''} left.`);
    }
    const pw = new_password;
    const next = newRecoveryCode(); // the used code stops working
    db.run('UPDATE users SET password_hash=?, must_change=0, recovery_hash=?, recovery_at=? WHERE id=?', [pwHash(pw), pwHash(normCode(next)), now(), row.id]);
    save('rc_fails', 0);
    audit(row.id, 'password_recovered', row.username);
    flush();
    return { code: next, username: row.username };
  },

  currentShift() {
    const s = get("SELECT s.*, u.name user_name FROM shifts s LEFT JOIN users u ON u.id=s.user_id WHERE status='open' ORDER BY id DESC LIMIT 1");
    return s;
  },
  openShift({ user_id, name, opening_cash }) {
    const open = api.currentShift();
    if (open) throw new Error(`Please close ${open.user_name}'s shift first`);
    const r = run('INSERT INTO shifts(user_id,name,opened_at,opening_cash,status) VALUES(?,?,?,?,?)', [user_id, name, now(), r2(opening_cash), 'open']);
    audit(user_id, 'shift_open', `Shift #${r.lastId} opening ${opening_cash}`);
    return api.currentShift();
  },
  shiftSummary({ shift_id }) {
    return shiftTotals(shift_id);
  },
  closeShift({ shift_id, closing_cash, notes, user_id }) {
    const t = shiftTotals(shift_id);
    if (!t || t.shift.status !== 'open') throw new Error('Shift is not open');
    const diff = r2(closing_cash - t.expected_cash);
    run('UPDATE shifts SET closed_at=?,closing_cash=?,expected_cash=?,difference=?,notes=?,status=? WHERE id=?',
      [now(), r2(closing_cash), t.expected_cash, diff, notes || '', 'closed', shift_id]);
    audit(user_id, 'shift_close', `Shift #${shift_id} counted ${closing_cash}, diff ${diff}`);
    return shiftTotals(shift_id);
  },

  findCustomerByPhone({ phone }) {
    const p = String(phone || '').replace(/\D/g, '');
    if (p.length < 4) return null;
    const c = get(`SELECT * FROM customers WHERE replace(replace(phone,'-',''),' ','')=? OR replace(replace(whatsapp,'-',''),' ','')=?`, [p, p]);
    if (!c) return null;
    c.last_orders = all('SELECT invoice_no,created_at,total,sale_type FROM sales WHERE customer_id=? ORDER BY id DESC LIMIT 5', [c.id]);
    return c;
  },
  saveCustomer(c) {
    const vals = [c.name, c.phone || null, c.whatsapp || c.phone || null, c.address || '', c.area || '', r2(c.credit_limit), c.notes || ''];
    if (c.id) {
      run('UPDATE customers SET name=?,phone=?,whatsapp=?,address=?,area=?,credit_limit=?,notes=? WHERE id=?', [...vals, c.id]);
      return get('SELECT * FROM customers WHERE id=?', [c.id]);
    }
    const r = run('INSERT INTO customers(name,phone,whatsapp,address,area,credit_limit,notes,created_at) VALUES(?,?,?,?,?,?,?,?)', [...vals, now()]);
    return get('SELECT * FROM customers WHERE id=?', [r.lastId]);
  },

  createSale(p) {
    const shift = api.currentShift();
    if (!shift) throw new Error('No shift is open. Please open a shift first.');
    if (!p.items || !p.items.length) throw new Error('Cart is empty');
    if (p.sale_type === 'credit' && !p.customer_id) throw new Error('Select a customer for a credit sale');
    if (p.override_limit) requireManager(p.user_id, 'Credit limit approval');

    return tx(() => {
      let subtotal = 0, itemDisc = 0, cost = 0;
      const lines = p.items.map((it) => {
        const prod = get('SELECT * FROM products WHERE id=?', [it.product_id]);
        if (!prod) throw new Error('Product not found');
        const q = Number(it.qty), pr = Number(it.price);
        if (!Number.isFinite(q) || q <= 0) throw new Error(`${prod.name}: invalid quantity`);
        if (!Number.isFinite(pr) || pr < 0) throw new Error(`${prod.name}: invalid price`);
        const dd = Number(it.discount || 0);
        if (!Number.isFinite(dd) || dd < 0 || dd > q * pr) throw new Error(`${prod.name}: discount cannot be more than the item price`);
        if (setting('allow_negative_stock') !== '1' && prod.stock < it.qty) throw new Error(`${prod.name}: not enough stock (${prod.stock} left)`);
        const gross = r2(it.qty * it.price);
        const d = r2(it.discount || 0);
        subtotal += gross; itemDisc += d; cost += prod.cost * it.qty;
        return { prod, qty: it.qty, price: it.price, discount: d, total: r2(gross - d) };
      });
      subtotal = r2(subtotal); itemDisc = r2(itemDisc);
      const discount = r2(p.discount || 0);
      if (discount < 0 || discount > subtotal - itemDisc) throw new Error('Bill discount cannot be more than the total');
      if (p.is_delivery && Number(p.delivery_charges || 0) < 0) throw new Error('Invalid delivery charges');
      const taxable = subtotal - itemDisc - discount;
      const tax = r2(taxable * (Number(setting('tax_percent')) || 0) / 100);
      const delivery = p.is_delivery ? r2(p.delivery_charges || 0) : 0;
      const total = r2(taxable + tax + delivery);
      let paid = r2(p.paid || 0), change = 0, due = 0;
      if (p.sale_type === 'cash') {
        if (paid < total) throw new Error('Received amount is less than the total. Select "Credit" to put the rest on khata.');
        change = r2(paid - total);
      } else {
        if (paid > total) paid = total;
        due = r2(total - paid);
      }

      let cust = null;
      if (p.customer_id) {
        cust = get('SELECT * FROM customers WHERE id=?', [p.customer_id]);
        if (!cust) throw new Error('Customer not found');
        if (p.sale_type === 'credit' && due > 0 && !p.override_limit) {
          if (!(cust.credit_limit > 0)) throw new Error(`LIMIT|${cust.name} has no credit limit set (0). Credit needs approval.`);
          if (cust.balance + due > cust.credit_limit) throw new Error(`LIMIT|${cust.name}'s credit limit is ${cust.credit_limit}. Current balance: ${cust.balance}. After this bill: ${r2(cust.balance + due)}`);
        }
      }

      const next = (get('SELECT coalesce(max(id),0)+1 n FROM sales').n);
      const inv = setting('invoice_prefix', 'INV-') + String(next).padStart(6, '0');
      const t = now();
      db.run(`INSERT INTO sales(invoice_no,created_at,user_id,shift_id,customer_id,sale_type,payment_method,subtotal,item_discount,discount,tax,
        delivery_charges,total,paid,change_due,due,cost_total,is_delivery,delivery_name,delivery_phone,delivery_address,delivery_status,rider,order_source,status,notes)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [inv, t, p.user_id, shift.id, p.customer_id || null, p.sale_type, p.payment_method || 'cash', subtotal, itemDisc, discount, tax,
          delivery, total, paid, change, due, r2(cost), p.is_delivery ? 1 : 0, p.delivery_name || null, p.delivery_phone || null,
          p.delivery_address || null, p.is_delivery ? 'Pending' : null, p.rider || null, p.order_source || 'counter', 'completed', p.notes || '']);
      const saleId = get('SELECT last_insert_rowid() id').id;
      for (const l of lines) {
        db.run('INSERT INTO sale_items(sale_id,product_id,name,qty,price,cost,discount,total) VALUES(?,?,?,?,?,?,?,?)',
          [saleId, l.prod.id, l.prod.name, l.qty, l.price, l.prod.cost, l.discount, l.total]);
        db.run('UPDATE products SET stock=stock-? WHERE id=?', [l.qty, l.prod.id]);
        db.run('INSERT INTO stock_moves(product_id,created_at,qty,type,ref,user_id) VALUES(?,?,?,?,?,?)', [l.prod.id, t, -l.qty, 'sale', inv, p.user_id]);
      }
      if (cust && p.sale_type === 'credit') {
        const bal = r2(cust.balance + total);
        db.run('INSERT INTO customer_ledger(customer_id,created_at,type,ref,debit,credit,balance_after,user_id,shift_id,note) VALUES(?,?,?,?,?,?,?,?,?,?)',
          [cust.id, t, 'sale', inv, total, 0, bal, p.user_id, shift.id, 'Credit sale']);
        let after = bal;
        if (paid > 0) {
          after = r2(bal - paid);
          db.run('INSERT INTO customer_ledger(customer_id,created_at,type,ref,debit,credit,balance_after,method,user_id,shift_id,note) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
            [cust.id, t, 'sale_payment', inv, 0, paid, after, p.payment_method || 'cash', p.user_id, shift.id, 'Advance paid on bill']);
        }
        db.run('UPDATE customers SET balance=? WHERE id=?', [after, cust.id]);
      }
      if (cust && p.is_delivery && p.delivery_address && !cust.address) db.run('UPDATE customers SET address=? WHERE id=?', [p.delivery_address, cust.id]);
      audit(p.user_id, 'sale', `${inv} ${p.sale_type} ${total}`);
      return api.getSale({ id: saleId });
    });
  },
  getSale({ id, invoice_no }) {
    const s = id ? get('SELECT * FROM sales WHERE id=?', [id]) : get('SELECT * FROM sales WHERE invoice_no=?', [invoice_no]);
    if (!s) return null;
    s.items = all('SELECT * FROM sale_items WHERE sale_id=?', [s.id]);
    s.cashier = (get('SELECT name FROM users WHERE id=?', [s.user_id]) || {}).name;
    s.customer = s.customer_id ? get('SELECT * FROM customers WHERE id=?', [s.customer_id]) : null;
    s.shift = get('SELECT id,name FROM shifts WHERE id=?', [s.shift_id]);
    s.returns = all(`SELECT r.*, u.name user_name FROM sale_returns r LEFT JOIN users u ON u.id=r.user_id WHERE r.sale_id=? ORDER BY r.id`, [s.id]);
    for (const r of s.returns) r.items = all('SELECT * FROM sale_return_items WHERE return_id=?', [r.id]);
    return s;
  },
  // Full bill return = return every item that is still not returned.
  returnSale({ id, user_id, reason }) {
    const s = api.getSale({ id });
    if (!s || s.status !== 'completed') throw new Error('This sale cannot be returned');
    const items = s.items.filter((i) => i.qty - (i.returned_qty || 0) > 0)
      .map((i) => ({ sale_item_id: i.id, qty: r3(i.qty - (i.returned_qty || 0)) }));
    return api.returnItems({ sale_id: id, items, user_id, reason });
  },

  /* Item-wise return. items: [{sale_item_id, qty}].
     Refund value of an item = its line total after the bill discount share, plus its tax share.
     Delivery charges are only given back when the last remaining item of the bill is returned.
     Credit bill: amount first comes off the khata (this bill's unpaid part), rest is refunded to the customer. */
  returnItems({ sale_id, items, user_id, reason }) {
    requireManager(user_id, 'Sale return');
    const curShift = api.currentShift();
    return tx(() => {
      const s = api.getSale({ id: sale_id });
      if (!s || s.status !== 'completed') throw new Error('This sale cannot be returned');
      const want = (items || []).filter((x) => Number(x.qty) > 0);
      if (!want.length) throw new Error('Enter a return quantity for at least 1 item');

      const base = s.items.reduce((a, i) => a + i.total, 0);
      const factor = base > 0 ? (s.total - s.delivery_charges) / base : 0;
      const lines = want.map((w) => {
        const it = s.items.find((i) => i.id === Number(w.sale_item_id));
        if (!it) throw new Error('Item is not on this bill');
        const q = r3(Number(w.qty));
        const left = r3(it.qty - (it.returned_qty || 0));
        if (!Number.isFinite(q) || q <= 0) throw new Error(`${it.name}: invalid return quantity`);
        if (q > left + 1e-9) throw new Error(`${it.name}: only ${left} can be returned`);
        const net = r2(it.total * factor);
        const amount = q >= left - 1e-9 ? r2(net - (it.returned_amount || 0)) : r2(net * q / it.qty);
        return { it, q, amount: Math.max(0, amount), cost: r2(it.cost * q), all: q >= left - 1e-9 };
      });

      const fullyBack = s.items.every((i) => {
        const l = lines.find((x) => x.it.id === i.id);
        return l ? l.all : r3(i.qty - (i.returned_qty || 0)) <= 0;
      });
      const deliveryRefund = fullyBack ? r2(s.delivery_charges) : 0;
      const amount = r2(lines.reduce((a, l) => a + l.amount, 0) + deliveryRefund);
      const cost = r2(lines.reduce((a, l) => a + l.cost, 0));

      let khata = 0;
      if (s.sale_type === 'credit' && s.customer) {
        const dueLeft = r2(s.due - s.returns.reduce((a, r) => a + r.khata_credit, 0));
        khata = r2(Math.max(0, Math.min(amount, dueLeft)));
      }
      const refund = r2(amount - khata);
      const method = s.payment_method || 'cash';
      if (refund > 0 && method === 'cash' && !curShift) throw new Error('Open a shift before giving a cash refund');

      const t = now();
      const rid = get('SELECT coalesce(max(id),0)+1 n FROM sale_returns').n;
      const rno = 'RET-' + String(rid).padStart(6, '0');
      db.run(`INSERT INTO sale_returns(id,return_no,sale_id,created_at,user_id,shift_id,amount,khata_credit,refund,method,cost,delivery_refund,reason)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [rid, rno, s.id, t, user_id, curShift ? curShift.id : null, amount, khata, refund, method, cost, deliveryRefund, reason || '']);
      for (const l of lines) {
        db.run('INSERT INTO sale_return_items(return_id,sale_item_id,product_id,name,qty,amount) VALUES(?,?,?,?,?,?)',
          [rid, l.it.id, l.it.product_id, l.it.name, l.q, l.amount]);
        db.run('UPDATE sale_items SET returned_qty=coalesce(returned_qty,0)+?, returned_amount=coalesce(returned_amount,0)+? WHERE id=?', [l.q, l.amount, l.it.id]);
        db.run('UPDATE products SET stock=stock+? WHERE id=?', [l.q, l.it.product_id]);
        db.run('INSERT INTO stock_moves(product_id,created_at,qty,type,ref,user_id,note) VALUES(?,?,?,?,?,?,?)',
          [l.it.product_id, t, l.q, 'return', `${rno} / ${s.invoice_no}`, user_id, reason || '']);
      }
      if (khata > 0) {
        const c = get('SELECT * FROM customers WHERE id=?', [s.customer.id]);
        const bal = r2(c.balance - khata);
        db.run('INSERT INTO customer_ledger(customer_id,created_at,type,ref,debit,credit,balance_after,user_id,shift_id,note) VALUES(?,?,?,?,?,?,?,?,?,?)',
          [c.id, t, 'return', `${rno} / ${s.invoice_no}`, 0, khata, bal, user_id, curShift ? curShift.id : null,
            `Item return${refund > 0 ? ` (${refund} refunded)` : ''}`]);
        db.run('UPDATE customers SET balance=? WHERE id=?', [bal, c.id]);
      }
      if (fullyBack) {
        db.run("UPDATE sales SET status='returned', returned_at=?, return_shift_id=?, ret_amount=ret_amount+?, ret_cost=ret_cost+?, notes=coalesce(notes,'')||? WHERE id=?",
          [t, curShift ? curShift.id : null, amount, cost, ' | Return: ' + (reason || ''), s.id]);
      } else {
        db.run('UPDATE sales SET ret_amount=ret_amount+?, ret_cost=ret_cost+? WHERE id=?', [amount, cost, s.id]);
      }
      audit(user_id, 'sale_return', `${rno} ${s.invoice_no} ${lines.map((l) => `${l.it.name} x${l.q}`).join(', ')} = ${amount} ${reason || ''}`);
      const sale = api.getSale({ id: s.id });
      return { sale, ret: sale.returns.find((r) => r.id === rid) };
    });
  },
  updateDelivery({ id, status, rider, user_id }) {
    run('UPDATE sales SET delivery_status=?, rider=? WHERE id=?', [status, rider || null, id]);
    audit(user_id, 'delivery', `Sale #${id} -> ${status}`);
    return true;
  },

  receivePayment({ customer_id, amount, method, note, user_id }) {
    amount = r2(amount);
    if (amount <= 0) throw new Error('Enter a valid amount');
    const shift = api.currentShift();
    return tx(() => {
      const c = get('SELECT * FROM customers WHERE id=?', [customer_id]);
      if (!c) throw new Error('Customer not found');
      const bal = r2(c.balance - amount);
      const ref = 'RCV-' + Date.now().toString().slice(-8);
      db.run('INSERT INTO customer_ledger(customer_id,created_at,type,ref,debit,credit,balance_after,method,user_id,shift_id,note) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        [customer_id, now(), 'payment', ref, 0, amount, bal, method || 'cash', user_id, shift ? shift.id : null, note || '']);
      db.run('UPDATE customers SET balance=? WHERE id=?', [bal, customer_id]);
      audit(user_id, 'credit_payment', `${c.name} paid ${amount}`);
      return { ref, customer: c.name, amount, balance: bal, method: method || 'cash', date: now() };
    });
  },

  createPurchase({ supplier_id, ref, items, paid, notes, user_id, update_cost }) {
    if (!items || !items.length) throw new Error('No items added');
    requireManager(user_id, 'Purchase entry');
    for (const i of items) {
      if (!(Number(i.qty) > 0)) throw new Error('Purchase quantity must be more than 0');
      if (!(Number(i.cost) >= 0)) throw new Error('Invalid purchase cost');
    }
    if (!(Number(paid || 0) >= 0)) throw new Error('Invalid paid amount');
    return tx(() => {
      const total = r2(items.reduce((s, i) => s + i.qty * i.cost, 0));
      const t = now();
      db.run('INSERT INTO purchases(created_at,supplier_id,ref,total,paid,user_id,notes) VALUES(?,?,?,?,?,?,?)', [t, supplier_id || null, ref || '', total, r2(paid), user_id, notes || '']);
      const pid = get('SELECT last_insert_rowid() id').id;
      for (const i of items) {
        const prod = get('SELECT * FROM products WHERE id=?', [i.product_id]);
        if (!prod) throw new Error('Product not found');
        db.run('INSERT INTO purchase_items(purchase_id,product_id,name,qty,cost,total) VALUES(?,?,?,?,?,?)', [pid, prod.id, prod.name, i.qty, i.cost, r2(i.qty * i.cost)]);
        if (update_cost !== false) {
          // weighted average cost
          const newStock = prod.stock + i.qty;
          const avg = newStock > 0 ? r2(((Math.max(prod.stock, 0) * prod.cost) + i.qty * i.cost) / (Math.max(prod.stock, 0) + i.qty)) : i.cost;
          db.run('UPDATE products SET stock=?, cost=? WHERE id=?', [newStock, avg, prod.id]);
        } else db.run('UPDATE products SET stock=stock+? WHERE id=?', [i.qty, prod.id]);
        db.run('INSERT INTO stock_moves(product_id,created_at,qty,type,ref,user_id) VALUES(?,?,?,?,?,?)', [prod.id, t, i.qty, 'purchase', 'PUR-' + pid, user_id]);
      }
      if (supplier_id) db.run('UPDATE suppliers SET balance=balance+? WHERE id=?', [r2(total - (paid || 0)), supplier_id]);
      audit(user_id, 'purchase', `PUR-${pid} total ${total}`);
      return { id: pid, total };
    });
  },
  paySupplier({ supplier_id, amount, user_id }) {
    requireManager(user_id, 'Supplier payment');
    amount = r2(amount);
    if (!(amount > 0)) throw new Error('Enter a valid amount');
    return tx(() => {
      const s = get('SELECT * FROM suppliers WHERE id=?', [supplier_id]);
      if (!s) throw new Error('Supplier not found');
      db.run('UPDATE suppliers SET balance=balance-? WHERE id=?', [amount, s.id]);
      audit(currentUser().id, 'supplier_payment', `${s.name} paid ${amount}`);
      return true;
    });
  },
  adjustStock({ product_id, qty, note, user_id, mode }) {
    requireManager(user_id, 'Stock adjustment');
    if (!Number.isFinite(Number(qty))) throw new Error('Enter a valid quantity');
    return tx(() => {
      const p = get('SELECT * FROM products WHERE id=?', [product_id]);
      if (!p) throw new Error('Product not found');
      const delta = mode === 'set' ? qty - p.stock : qty;
      db.run('UPDATE products SET stock=stock+? WHERE id=?', [delta, product_id]);
      db.run('INSERT INTO stock_moves(product_id,created_at,qty,type,ref,note,user_id) VALUES(?,?,?,?,?,?,?)', [product_id, now(), delta, 'adjust', 'ADJ', note || '', user_id]);
      audit(user_id, 'stock_adjust', `${p.name} ${delta > 0 ? '+' : ''}${delta} ${note || ''}`);
      return true;
    });
  },
  addExpense({ category, amount, note, user_id }) {
    if (!(Number(amount) > 0)) throw new Error('Enter a valid amount');
    const shift = api.currentShift();
    run('INSERT INTO expenses(created_at,category,amount,note,user_id,shift_id) VALUES(?,?,?,?,?,?)', [now(), category, r2(amount), note || '', user_id, shift ? shift.id : null]);
    return true;
  },

  dashboard() {
    const today = now().slice(0, 10);
    const s = get(`SELECT count(*) cnt, coalesce(sum(total-ret_amount),0) total, coalesce(sum(CASE WHEN sale_type='cash' THEN total-ret_amount END),0) cash,
      coalesce(sum(CASE WHEN sale_type='credit' THEN total-ret_amount END),0) credit, coalesce(sum(total-ret_amount-(cost_total-ret_cost)-delivery_charges),0) profit,
      coalesce(sum(is_delivery),0) deliveries FROM sales WHERE status='completed' AND date(created_at)=?`, [today]);
    const recv = get(`SELECT coalesce(sum(credit),0) v FROM customer_ledger WHERE type='payment' AND date(created_at)=?`, [today]).v;
    const exp = get('SELECT coalesce(sum(amount),0) v FROM expenses WHERE date(created_at)=?', [today]).v;
    const outstanding = get('SELECT coalesce(sum(balance),0) v, count(CASE WHEN balance>0 THEN 1 END) c FROM customers').v;
    const lowStock = all('SELECT id,name,stock,min_stock FROM products WHERE active=1 AND stock<=min_stock ORDER BY stock LIMIT 10');
    const pendingDel = get("SELECT count(*) c FROM sales WHERE is_delivery=1 AND status='completed' AND delivery_status NOT IN ('Delivered','Cancelled')").c;
    const overLimit = all(`SELECT id,name,phone,balance,credit_limit FROM customers WHERE credit_limit>0 AND balance >= credit_limit * ? / 100.0 ORDER BY balance DESC LIMIT 10`,
      [Number(setting('credit_alert_percent', '80'))]);
    const last7 = all(`SELECT date(created_at) d, sum(total-ret_amount) total FROM sales WHERE status='completed' AND date(created_at) >= date(?, '-6 day') GROUP BY d ORDER BY d`, [today]);
    const top = all(`SELECT si.name, sum(si.qty-si.returned_qty) qty, sum(si.total-si.returned_amount) total FROM sale_items si JOIN sales s ON s.id=si.sale_id
      WHERE s.status='completed' AND date(s.created_at)=? GROUP BY si.product_id ORDER BY qty DESC LIMIT 5`, [today]);
    const shifts = all(`SELECT s.id, s.name, u.name user_name, s.opened_at, s.closed_at, s.status,
      (SELECT coalesce(sum(total-ret_amount),0) FROM sales WHERE shift_id=s.id AND status='completed') total,
      (SELECT count(*) FROM sales WHERE shift_id=s.id AND status='completed') cnt
      FROM shifts s LEFT JOIN users u ON u.id=s.user_id WHERE date(s.opened_at)=? ORDER BY s.id`, [today]);
    return { today, sales: s, received: recv, expenses: exp, outstanding, lowStock, pendingDel, overLimit, last7, top, shifts };
  },
};

// ---------- guarded raw SQL for the UI ----------
// Reads: single SELECT only, never the password column.
// Writes: cashier only held bills + delivery rider; owner/manager the rest; users table & schema changes never.
const BLOCK = /\b(ATTACH|DETACH|PRAGMA|VACUUM|DROP|ALTER|CREATE|REINDEX)\b/i;
function checkSql(sql) {
  sql = String(sql || '').trim().replace(/;\s*$/, '');
  if (sql.includes(';')) throw new Error('Only one SQL statement is allowed');
  if (BLOCK.test(sql)) throw new Error('This SQL is not allowed');
  return sql;
}
function uiRead(sql, params) {
  sql = checkSql(sql);
  if (!/^(SELECT|WITH)\b/i.test(sql)) throw new Error('Only SELECT is allowed');
  // block password column, "SELECT * FROM users", and "<users alias>.*" in joins
  const uAlias = [...sql.matchAll(/\busers\s+(?:AS\s+)?(\w+)/gi)].map((m) => m[1]).filter((a) => !/^(ON|WHERE|ORDER|GROUP|LIMIT|LEFT|JOIN|INNER)$/i.test(a));
  const starOnUsers = /^SELECT\s+\*\s+FROM\s+users\b/i.test(sql) || ['users', ...uAlias].some((a) => new RegExp(`\\b${a}\\.\\*`, 'i').test(sql));
  if (/password_hash|recovery_hash/i.test(sql) || starOnUsers) throw new Error('Password data cannot be read');
  // settings + store info are needed on the login screen; everything else needs a login
  if (!session && !/^SELECT\s+[\w\s,*]+\s+FROM\s+settings\b/i.test(sql)) currentUser();
  return sql;
}
const CASHIER_WRITES = [
  /^INSERT INTO held_sales\b/i,
  /^DELETE FROM held_sales WHERE id=\?$/i,
  /^UPDATE sales SET rider=\? WHERE id=\?$/i,
];
function uiWrite(sql, params) {
  sql = checkSql(sql);
  if (!/^(INSERT|UPDATE|DELETE)\b/i.test(sql)) throw new Error('This SQL is not allowed');
  if (/\busers\b/i.test(sql)) throw new Error('Users can only be changed from Settings > Users');
  const u = currentUser();
  if (u.role === 'cashier' && !CASHIER_WRITES.some((r) => r.test(sql))) throw new Error('Only the owner or a manager can do this');
  if (u.role !== 'owner' && /\bsettings\b/i.test(sql)) throw new Error('Only the owner can change settings');
  return run(sql, params);
}
const safeAll = (sql, params = []) => all(uiRead(sql, params), params);
const safeGet = (sql, params = []) => get(uiRead(sql, params), params);
const isOwnerSession = () => { requireOwner('Backup/Restore'); return true; };

module.exports = { init, all, get, run, flush, exportDb, importDb, api, safeAll, safeGet, uiWrite, isOwnerSession, requireLogin: currentUser };
