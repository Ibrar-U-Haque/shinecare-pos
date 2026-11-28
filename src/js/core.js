/* Core helpers, app state, router, modal, toast */
const App = { user: null, shift: null, settings: {}, page: 'pos' };
const Pages = {};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
const r2 = (n) => Math.round(num(n) * 100) / 100;
const fmt = (n) => num(n).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => `${App.settings.currency || 'Rs.'} ${fmt(n)}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dt = (s) => (s ? s.slice(0, 16) : '');
const isOwner = () => App.user && App.user.role === 'owner';
const isManager = () => App.user && ['owner', 'manager'].includes(App.user.role);

function on(root, event, selector, fn) {
  root.addEventListener(event, (e) => {
    const t = e.target.closest(selector);
    if (t && root.contains(t)) fn(e, t);
  });
}

function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  $('#toast-root').appendChild(t);
  setTimeout(() => t.remove(), type === 'err' ? 5000 : 2800);
}
function errMsg(e) {
  const m = String(e && e.message ? e.message : e);
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
async function safe(fn) {
  try { return await fn(); } catch (e) { toast(errMsg(e), 'err'); throw e; }
}

/* show/hide eye button on every password field (login, change password, users) */
function addEyes(root) {
  root.querySelectorAll('input[type=password]:not([data-eye])').forEach((inp) => {
    inp.dataset.eye = '1';
    const wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pw-eye'; b.tabIndex = -1; b.title = 'Show password'; b.textContent = '👁';
    b.onclick = () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.textContent = show ? '🙈' : '👁';
      b.title = show ? 'Hide password' : 'Show password';
      inp.focus();
    };
    wrap.appendChild(b);
  });
}
new MutationObserver(() => addEyes(document)).observe(document.documentElement, { childList: true, subtree: true });

/* modal: returns {el, close}. body is HTML string. buttons: [{label, cls, act}] */
function modal({ title, body, buttons = [], size = '', onAction, onOpen }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${size}">
    <div class="modal-h"><h2>${title}</h2><span class="spacer"></span><button class="btn sm" data-act="close">✕</button></div>
    <div class="modal-b">${body}</div>
    ${buttons.length ? `<div class="modal-f">${buttons.map((b) => `<button class="btn ${b.cls || ''}" data-act="${b.act}">${b.label}</button>`).join('')}</div>` : ''}
  </div>`;
  $('#modal-root').appendChild(bg);
  const close = () => { bg.remove(); document.removeEventListener('keydown', keyh); };
  const keyh = (e) => { if (e.key === 'Escape' && bg === $('#modal-root').lastElementChild) close(); };
  document.addEventListener('keydown', keyh);
  on(bg, 'click', '[data-act]', async (e, t) => {
    const act = t.dataset.act;
    if (act === 'close' || act === 'cancel') return close();
    if (onAction) {
      try { await onAction(act, bg, close, t); } catch (err) { toast(errMsg(err), 'err'); }
    }
  });
  const first = bg.querySelector('input:not([type=checkbox]),select,textarea');
  if (first) setTimeout(() => first.focus(), 30);
  const api = { el: bg, close };
  if (onOpen) onOpen(bg, close);
  return api;
}
function confirmBox(title, msg, okLabel = 'Yes, OK', cls = 'primary') {
  return new Promise((res) => {
    modal({
      title, body: `<p>${msg}</p>`,
      buttons: [{ label: 'Cancel', act: 'cancel' }, { label: okLabel, cls, act: 'ok' }],
      onAction: (act, _b, close) => { if (act === 'ok') { close(); res(true); } },
    });
    // resolve false when closed otherwise
    const bg = $('#modal-root').lastElementChild;
    new MutationObserver((_m, obs) => { if (!document.body.contains(bg)) { obs.disconnect(); res(false); } }).observe($('#modal-root'), { childList: true });
  });
}
function formData(root) {
  const o = {};
  $$('[name]', root).forEach((i) => { o[i.name] = i.type === 'checkbox' ? i.checked : i.value; });
  return o;
}
function options(list, selected, { value = 'id', label = 'name', blank } = {}) {
  return (blank !== undefined ? `<option value="">${blank}</option>` : '') +
    list.map((x) => `<option value="${esc(x[value])}" ${String(x[value]) === String(selected ?? '') ? 'selected' : ''}>${esc(x[label])}</option>`).join('');
}
function toCsv(rows, cols) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.map((c) => q(c[1])).join(','), ...rows.map((r) => cols.map((c) => q(r[c[0]])).join(','))].join('\r\n');
}

async function loadSettings() {
  const rows = await api.all('SELECT key,value FROM settings');
  App.settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
async function refreshShift() {
  App.shift = await api.svc('currentShift');
  renderTopbar();
}

/* ---------- navigation ---------- */
const NAV = [
  ['sec', 'Sales'],
  ['dashboard', '▦', 'Dashboard', ['owner', 'manager']],
  ['pos', '🛒', 'POS / Billing', ['owner', 'manager', 'cashier']],
  ['sales', '🧾', 'Sales History', ['owner', 'manager', 'cashier']],
  ['deliveries', '🛵', 'Deliveries', ['owner', 'manager', 'cashier']],
  ['shifts', '⏱', 'Shifts & Cash', ['owner', 'manager', 'cashier']],
  ['sec', 'Customers'],
  ['customers', '👥', 'Customers & Khata', ['owner', 'manager', 'cashier']],
  ['sec', 'Stock'],
  ['catalog', '📦', 'Products & Catalog', ['owner', 'manager']],
  ['inventory', '📊', 'Inventory', ['owner', 'manager']],
  ['purchases', '🚚', 'Purchases & Suppliers', ['owner', 'manager']],
  ['expenses', '💸', 'Expenses', ['owner', 'manager', 'cashier']],
  ['sec', 'Owner'],
  ['reports', '📈', 'Reports', ['owner', 'manager']],
  ['settings', '⚙', 'Settings', ['owner']],
];
const canSee = (key) => { const n = NAV.find((x) => x[0] === key); return n && n[3].includes(App.user.role); };

function renderShell() {
  $('#app').innerHTML = `<div class="shell">
    <aside class="side">
      <div class="brand"><div class="logo">SC</div><div><b>${esc(App.settings.store_name)}</b><span>Point of Sale</span></div></div>
      ${NAV.map((n) => n[0] === 'sec'
        ? `<div class="nav-sec">${n[1]}</div>`
        : n[3].includes(App.user.role) ? `<button class="nav" data-nav="${n[0]}"><i>${n[1]}</i>${n[2]}</button>` : '').join('')}
      <div class="side-foot">
        <div class="me">
          <div class="me-av">${esc(App.user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</div>
          <div class="me-txt"><b title="${esc(App.user.name)}">${esc(App.user.name)}</b><span class="me-role ${esc(App.user.role)}">${esc(App.user.role)}</span></div>
        </div>
        <div class="me-act"><button class="side-btn" data-act="pass" title="Change password">🔑 Password</button><button class="side-btn out" data-act="logout" title="Log out">⏻ Logout</button></div>
      </div>
    </aside>
    <div class="main">
      <div class="topbar" id="topbar"></div>
      <div class="content" id="content"></div>
    </div>
  </div>`;
  on($('.side'), 'click', '[data-nav]', (_e, t) => go(t.dataset.nav));
  on($('.side'), 'click', '[data-act=logout]', () => logout());
  on($('.side'), 'click', '[data-act=pass]', () => changePasswordDlg());
  renderTopbar();
}

function renderTopbar() {
  const tb = $('#topbar');
  if (!tb) return;
  const s = App.shift;
  tb.innerHTML = `
    <h2 id="page-title">${esc((NAV.find((n) => n[0] === App.page) || [])[2] || '')}</h2>
    <span class="spacer"></span>
    <div class="chip"><label>Cashier</label><b>${esc(App.user.name)}</b></div>
    <div class="chip ${s ? 'ok' : 'bad'}" style="cursor:pointer" data-act="shift"><label>Shift</label>
      <b>${s ? `${esc(s.name || 'Shift')} · ${esc(s.user_name)}` : 'Not open — click to open'}</b></div>
    <div class="chip"><label id="clock-d"></label><b id="clock-t"></b></div>`;
  tb.querySelector('[data-act=shift]').onclick = () => go('shifts');
  tick();
}
function tick() {
  const d = new Date();
  const a = $('#clock-d'), b = $('#clock-t');
  if (a) a.textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  if (b) b.textContent = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}
setInterval(tick, 15000);

async function go(page, arg) {
  if (!canSee(page)) page = 'pos';
  App.page = page;
  $$('.nav').forEach((n) => n.classList.toggle('active', n.dataset.nav === page));
  renderTopbar();
  // fresh element each time so delegated listeners from the previous page are dropped
  const old = $('#content');
  const el = old.cloneNode(false);
  old.replaceWith(el);
  el.innerHTML = '<div class="empty">Loading…</div>';
  el.scrollTop = 0;
  try { await Pages[page](el, arg); } catch (e) { console.error(e); el.innerHTML = `<div class="alert red">${esc(errMsg(e))}</div>`; }
}

/* ---------- auth ---------- */
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const ICON = {
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.5-.6 4.9-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};
function renderLogin() {
  const S = App.settings;
  const name = S.store_name || 'Shine Care General Store';
  const short = name.replace(/\s+general store$/i, '');
  const initials = short.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const remembered = LS.get('login_user') || '';
  const role = LS.get('login_role') || 'cashier';
  $('#app').innerHTML = `<div class="lgn">
    <section class="lg-art">
      <div class="lg-brand"><div class="lg-logo">${esc(initials)}</div><div><b>${esc(short)}</b><span>General Store · POS</span></div></div>
      <div class="lg-hero">
        <h1>Run your store <em>smarter</em>,<br>every single shift.</h1>
        <p>Fast billing, credit khata, home delivery and live stock — everything in one place, fully offline.</p>
      </div>
      <div class="lg-cards" aria-hidden="true">
        <div class="lg-card glass big"><small>LIVE SALES DASHBOARD</small><b>Sales, cash &amp; profit</b><span class="lg-up">▲ Track every day at a glance</span>
          <div class="lg-bars">${[34, 52, 40, 66, 58, 82, 96].map((h) => `<i style="height:${h}%"></i>`).join('')}</div></div>
        <div class="lg-card glass small"><small>HOME DELIVERY</small><b>WhatsApp orders 🛵</b></div>
        <div class="lg-card white"><small>SHIFT TRACKING</small><b>Every bill, every cashier</b><div class="lg-row"><span>Cash · credit · returns</span><em>Per shift</em></div></div>
      </div>
      <div class="lg-foot"><span>© ${new Date().getFullYear()} ${esc(short)}</span><span>v1.0 · Offline mode</span></div>
    </section>
    <section class="lg-side"><form id="lf" class="lg-form" autocomplete="off">
      <h2>Welcome back <span class="wave">👋</span></h2>
      <p class="lg-sub">Sign in to your account</p>
      <div class="lg-roles" role="tablist">${[['cashier', 'Cashier'], ['manager', 'Manager'], ['owner', 'Owner']].map(([k, l]) => `<button type="button" role="tab" data-role="${k}" class="${role === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="lg-field"><span>Username</span>
        <div class="lg-input">${ICON.user}<input name="username" autocomplete="username" required value="${esc(remembered)}" placeholder="Enter your username"></div></label>
      <label class="lg-field"><span>Password</span>
        <div class="lg-input">${ICON.lock}<input name="password" type="password" data-eye="1" autocomplete="current-password" required placeholder="Enter your password">
          <button type="button" class="lg-eye" data-act="eye" tabindex="-1" title="Show password">${ICON.eye}</button></div></label>
      <div class="lg-opts">
        <label class="lg-check"><input type="checkbox" name="remember" ${remembered ? 'checked' : ''}><span></span>Remember me on this computer</label>
        <a href="#" class="lg-forgot" data-act="forgot" ${role === 'owner' ? '' : 'hidden'}>Forgot password?</a>
      </div>
      <button class="lg-btn" type="submit"><span>Sign in</span>${ICON.arrow}</button>
    </form></section></div>`;

  const f = $('#lf');
  // First run: show the factory owner login until the owner changes that password.
  api.svc('setupInfo').then((si) => {
    if (!si || !si.firstRun || !document.body.contains(f)) return;
    $('h2', f).innerHTML = 'Welcome! <span class="wave">🎉</span>';
    $('.lg-sub', f).textContent = 'First time setup — sign in as the store owner';
    const box = document.createElement('div');
    box.className = 'lg-first';
    box.innerHTML = `<div class="lg-first-h">🔑 Owner login for first time</div>
      <div class="lg-cred"><span>Tab</span><b>Owner</b></div>
      <div class="lg-cred"><span>Username</span><b>${esc(si.username)}</b></div>
      <div class="lg-cred"><span>Password</span><b>${esc(si.password)}</b></div>
      <button type="button" class="btn sm primary" data-act="fill">Fill in for me</button>
      <div class="small">You will be asked to set your own password right after signing in. This box then disappears.</div>`;
    $('.lg-roles', f).before(box);
    on(box, 'click', '[data-act=fill]', () => {
      $('[data-role=owner]', f).click();
      $('[name=username]', f).value = si.username;
      $('[name=password]', f).value = si.password;
      $('.lg-btn', f).focus();
    });
  }).catch(() => {});

  on(f, 'click', '[data-role]', (_e, b) => { $$('[data-role]', f).forEach((x) => { x.classList.toggle('on', x === b); x.classList.remove('want'); }); $('.lg-roles', f).classList.remove('hint'); $('.lg-forgot', f).hidden = b.dataset.role !== 'owner'; LS.set('login_role', b.dataset.role); $('[name=username]', f).focus(); });
  on(f, 'click', '[data-act=eye]', (e, b) => { e.preventDefault(); const i = $('[name=password]', f); const show = i.type === 'password';
    i.type = show ? 'text' : 'password'; b.innerHTML = show ? ICON.eyeOff : ICON.eye; b.title = show ? 'Hide password' : 'Show password'; i.focus(); });
  on(f, 'click', '[data-act=forgot]', (e) => { e.preventDefault();
    ownerRecoveryDialog($('[name=username]', f).value.trim()); });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.lg-btn', f); btn.disabled = true; btn.classList.add('busy');
    const d = formData(f);
    try {
      const role = ($('[data-role].on', f) || {}).dataset?.role || 'cashier';
      App.user = await api.svc('login', { username: d.username.trim(), password: d.password, role });
      LS.set('login_user', d.remember ? d.username.trim() : null);
      await afterLogin();
    } catch (err) {
      let m = errMsg(err);
      btn.disabled = false; btn.classList.remove('busy');
      f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
      if (m.startsWith('ROLE|')) {
        // right password, wrong tab: highlight the correct tab so the user can just press Sign in again
        const [, real, text] = m.split('|');
        m = text;
        const tabs = $('.lg-roles', f);
        tabs.classList.remove('hint'); void tabs.offsetWidth; tabs.classList.add('hint');
        $$('[data-role]', f).forEach((x) => x.classList.toggle('want', x.dataset.role === real));
        $('[name=password]', f).focus();
      } else {
        $('[name=password]', f).select();
      }
      toast(m, 'err');
    }
  };
  setTimeout(() => $(remembered ? '[name=password]' : '[name=username]', f).focus(), 50);
}
/* Owner resets their own password with the recovery code (login screen, no session needed) */
function ownerRecoveryDialog(username) {
  modal({
    title: '🔑 Reset owner password',
    body: `<div class="col">
      <div class="alert blue small">Enter the <b>recovery code</b> you saved when you set it up (printed slip or written note). Only the owner has this code.</div>
      <label class="field"><span>Owner username</span><input name="username" value="${esc(username)}" autocomplete="off"></label>
      <label class="field"><span>Recovery code</span><input name="code" class="rc-input" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" maxlength="24"></label>
      <label class="field"><span>New password (min 6 characters)</span><input name="new_password" type="password" autocomplete="new-password"></label>
      <label class="field"><span>Confirm new password</span><input name="confirm" type="password" autocomplete="new-password"></label></div>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Reset password', cls: 'primary', act: 'go' }],
    onOpen: (bg) => {
      const c = $('[name=code]', bg);
      c.addEventListener('input', () => { const raw = c.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16); c.value = raw.match(/.{1,4}/g)?.join('-') || ''; });
      if (username) setTimeout(() => c.focus(), 40);
    },
    onAction: async (_a, bg, close) => {
      const d = formData(bg);
      if (!d.username || !d.code) throw new Error('Enter the owner username and recovery code');
      if (d.new_password !== d.confirm) throw new Error('New passwords do not match');
      const r = await api.svc('recoverPassword', { username: d.username, code: d.code, new_password: d.new_password });
      close();
      toast('Password reset — sign in with your new password', 'ok');
      showRecoveryCode(r.code, r.username, { afterReset: true });
      const u = $('#lf [name=username]'); if (u) { u.value = r.username; $('#lf [name=password]').value = ''; }
    },
  });
}

/* Owner creates / replaces their recovery code (Dashboard reminder or Settings → Users) */
async function makeRecoveryCode(replace) {
  if (replace && !(await confirmBox('New recovery code', 'Your old recovery code will <b>stop working</b>. Create a new one?', 'Create new code', 'danger'))) return;
  const r = await api.svc('generateRecoveryCode');
  showRecoveryCode(r.code, r.username);
}

/* Show a freshly made recovery code once; the owner must confirm they saved it */
function showRecoveryCode(code, username, { afterReset = false } = {}) {
  const slip = () => `<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss()}</style></head><body><div class="r">
    ${storeHeader()}<div class="c b">OWNER RECOVERY CODE</div><hr>
    <table><tr><td>Username</td><td class="rt b">${esc(username)}</td></tr><tr><td>Created</td><td class="rt">${esc(new Date().toLocaleString())}</td></tr></table><hr>
    <div class="c" style="font:700 17px monospace;letter-spacing:1px;margin:8px 0">${esc(code)}</div><hr>
    <div class="sm">Use this code on the login screen (Owner tab → Forgot password?) if you forget your password.<br><br>
    KEEP THIS SLIP SAFE AND PRIVATE. Anyone with this code can reset the owner password. It works only once.</div></div></body></html>`;
  modal({
    title: afterReset ? '✅ Password reset — your NEW recovery code' : '🔐 Your owner recovery code',
    body: `<div class="col">
      ${afterReset ? '<div class="alert amber small">The code you just used no longer works. This is your new code — save it now.</div>' : ''}
      <div class="rc-show"><small>Username: <b>${esc(username)}</b></small><div class="rc-code">${esc(code)}</div></div>
      <div class="small muted">Print it or write it down and keep it somewhere safe (not on this computer). It is shown <b>only once</b>. Do not share it with cashiers.</div>
      <label class="check" style="margin-top:4px"><input type="checkbox" name="saved"> I have printed or written down this code</label></div>`,
    buttons: [{ label: '🖨 Print slip', act: 'print' }, { label: '📋 Copy', act: 'copy' }, { label: 'Done', cls: 'primary', act: 'done' }],
    onOpen: (bg) => {
      const x = $('[data-act=close]', bg); if (x) x.remove(); // must confirm before closing
      const done = $('[data-act=done]', bg); done.disabled = true;
      $('[name=saved]', bg).onchange = (e) => (done.disabled = !e.target.checked);
      document.addEventListener('keydown', function block(e) { if (!document.body.contains(bg)) return document.removeEventListener('keydown', block, true); if (e.key === 'Escape') e.stopImmediatePropagation(); }, true);
    },
    onAction: async (act, bg, close) => {
      if (act === 'print') return doPrint(slip(), 'receipt');
      if (act === 'copy') { try { await navigator.clipboard.writeText(code); toast('Code copied', 'ok'); } catch { toast('Copy failed — write it down instead', 'err'); } return; }
      if (act === 'done') { close(); if (App.user && App.page) go(App.page); }
    },
  });
}

async function afterLogin() {
  App.shift = await api.svc('currentShift');
  renderShell();
  go(App.user.role === 'cashier' ? 'pos' : 'dashboard');
  if (App.user.must_change) changePasswordDlg(true);
}
async function logout() {
  try { await api.svc('logout'); } catch {}
  App.user = null;
  renderLogin();
}
function changePasswordDlg(forced = false) {
  let saved = false;
  const m = modal({
    title: forced ? '🔒 Set a new password (required)' : 'Change password',
    body: `<div class="col">${forced ? '<div class="alert amber">You are using a default/temporary password. Please set a new password to continue.</div>' : ''}
      <label class="field"><span>Current password</span><input type="password" name="old_password"></label>
      <label class="field"><span>New password (min 6 characters)</span><input type="password" name="new_password"></label>
      <label class="field"><span>Confirm new password</span><input type="password" name="confirm"></label></div>`,
    buttons: [{ label: forced ? 'Logout' : 'Cancel', act: 'cancel' }, { label: 'Save', cls: 'primary', act: 'save' }],
    onAction: async (act, el, close) => {
      const f = formData(el);
      if (f.new_password.length < 6) throw new Error('Password must be at least 6 characters');
      if (f.new_password !== f.confirm) throw new Error('New passwords do not match');
      await api.svc('changePassword', { old_password: f.old_password, new_password: f.new_password });
      saved = true; App.user.must_change = 0;
      toast('Password updated', 'ok'); close();
    },
  });
  if (forced) {
    new MutationObserver((_x, obs) => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!saved) logout(); } })
      .observe($('#modal-root'), { childList: true });
  }
}
