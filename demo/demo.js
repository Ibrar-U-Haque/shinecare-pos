/* Automated feature walkthrough — injected only with `npm run demo`.
   Drives the real app UI, shows captions, records the window to a video. */
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const SPEED = window.DEMO_SPEED || 1;
  const pause = (ms) => wait(ms * SPEED);

  // ---------- overlay ----------
  const css = document.createElement('style');
  css.textContent = `
  #demo-cap{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:9999;background:rgba(15,22,32,.92);color:#fff;
    padding:14px 26px;border-radius:14px;font:600 20px "Segoe UI";max-width:80%;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.35);transition:opacity .3s}
  #demo-cap small{display:block;font-weight:400;font-size:15px;opacity:.75;margin-top:3px}
  #demo-step{position:fixed;right:18px;top:70px;z-index:9999;background:#0f8b6f;color:#fff;padding:6px 14px;border-radius:99px;font:700 13px "Segoe UI"}
  #demo-title{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;
    background:linear-gradient(140deg,#0b5e4b,#0f8b6f 55%,#3fbf98);color:#fff;font-family:"Segoe UI";transition:opacity .6s}
  #demo-title h1{font-size:54px;margin:0} #demo-title p{font-size:22px;margin:0;opacity:.9}
  #demo-title .lg{width:96px;height:96px;border-radius:24px;background:rgba(255,255,255,.18);display:grid;place-items:center;font-size:42px;font-weight:800}
  #demo-title ul{font-size:19px;line-height:1.9;opacity:.92}
  .demo-ring{outline:4px solid #f2b233 !important;outline-offset:2px;transition:outline .2s}
  #demo-cursor{position:fixed;z-index:10001;width:22px;height:22px;border-radius:50%;background:rgba(242,178,51,.55);border:2px solid #f2b233;pointer-events:none;
    transition:left .45s ease,top .45s ease;left:50%;top:50%}`;
  document.head.appendChild(css);
  const cap = document.createElement('div'); cap.id = 'demo-cap'; cap.style.opacity = 0; document.body.appendChild(cap);
  const stepEl = document.createElement('div'); stepEl.id = 'demo-step'; stepEl.style.display = 'none'; document.body.appendChild(stepEl);
  const cur = document.createElement('div'); cur.id = 'demo-cursor'; document.body.appendChild(cur);

  async function say(main, sub = '', ms = 2600) {
    cap.innerHTML = `${main}${sub ? `<small>${sub}</small>` : ''}`;
    cap.style.opacity = 1;
    await pause(ms);
  }
  const step = (t) => { stepEl.style.display = 'block'; stepEl.textContent = t; };
  async function titleCard(h, p, list = [], ms = 4000) {
    const d = document.createElement('div'); d.id = 'demo-title';
    d.innerHTML = `<div class="lg">SC</div><h1>${h}</h1><p>${p}</p>${list.length ? `<ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}`;
    document.body.appendChild(d);
    await pause(ms);
    d.style.opacity = 0; await pause(600); d.remove();
  }
  const el = (sel) => (typeof sel === 'string' ? document.querySelector(sel) : sel);
  async function point(sel) {
    const e = el(sel); if (!e) return null;
    e.scrollIntoView({ block: 'center', behavior: 'smooth' });
    await pause(250);
    const r = e.getBoundingClientRect();
    cur.style.left = r.left + r.width / 2 - 11 + 'px'; cur.style.top = r.top + r.height / 2 - 11 + 'px';
    e.classList.add('demo-ring'); await pause(550); e.classList.remove('demo-ring');
    return e;
  }
  async function click(sel, after = 700) {
    const e = await point(sel);
    if (!e) {
      console.error('demo: missing ' + sel + ' | page=' + App.page + ' modals=' + document.querySelector('#modal-root').children.length +
        ' user=' + (App.user && App.user.username) + ' | ' + document.body.innerText.slice(0, 500).replace(/\s+/g, ' '));
      return;
    }
    e.click(); await pause(after);
  }
  async function type(sel, text, { enter = false, delay = 55, clear = true } = {}) {
    const e = await point(sel); if (!e) { console.error('demo: missing ' + sel); return; }
    e.focus(); if (clear) e.value = '';
    for (const ch of String(text)) { e.value += ch; e.dispatchEvent(new Event('input', { bubbles: true })); await wait(delay); }
    e.dispatchEvent(new Event('change', { bubbles: true }));
    if (enter) e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await pause(400);
  }
  async function select(sel, value) {
    const e = await point(sel); if (!e) return;
    e.value = value; e.dispatchEvent(new Event('change', { bubbles: true })); e.dispatchEvent(new Event('input', { bubbles: true }));
    await pause(500);
  }
  const btnText = (txt, root = document) => Array.from(root.querySelectorAll('button')).find((b) => b.textContent.trim().includes(txt));
  const modalTop = () => document.querySelector('#modal-root').lastElementChild;
  async function closeModals() { while (modalTop()) { modalTop().remove(); await wait(80); } }
  async function nav(page, arg) { await click(`[data-nav="${page}"]`, 200); if (arg) await go(page, arg); await pause(900); }
  // Default passwords must be changed on first login (security feature) — demo shows it once per user.
  const PW = { admin: 'admin123', khan: '1234', ibrar: '1234' };
  const NEWPW = { admin: 'Owner@2026', khan: 'Khan@2026', ibrar: 'Ibrar@2026' };
  async function login(u) {
    await click(`[data-role="${u === 'admin' ? 'owner' : 'cashier'}"]`, 300);
    await type('[name=username]', u); await type('[name=password]', PW[u], { delay: 40 });
    await click('.lg-btn', 1500);
    const m = modalTop();
    if (m && m.querySelector('[name=confirm]')) {
      await say('First login: the default password must be changed', 'Security — every user has their own strong password', 2600);
      await type(m.querySelector('[name=old_password]'), PW[u], { delay: 35 });
      await type(m.querySelector('[name=new_password]'), NEWPW[u], { delay: 35 });
      await type(m.querySelector('[name=confirm]'), NEWPW[u], { delay: 35 });
      await click(m.querySelector('[data-act=save]'), 1300);
      PW[u] = NEWPW[u];
    }
  }
  async function logoutNow() { await click('[data-act=logout]', 1200); }

  // Printing is shown on screen instead of sending to a real printer
  window.doPrint = async (html) => {
    const m = modal({ title: '🖨 Print preview', body: '<div id="pv" style="display:flex;justify-content:center;background:#e9edf2;padding:14px;border-radius:10px"></div>', size: 'wide' });
    const host = document.createElement('div'); host.style.background = '#fff'; host.style.boxShadow = '0 4px 20px rgba(0,0,0,.15)'; host.style.padding = '6px 10px';
    m.el.querySelector('#pv').appendChild(host);
    host.attachShadow({ mode: 'open' }).innerHTML = html.replace(/^[\s\S]*?<head>/i, '').replace(/<\/body>[\s\S]*$/i, '').replace(/<\/?(html|body|head|meta)[^>]*>/gi, '');
    return { success: true };
  };
  try { localStorage.setItem('autoprint', '1'); } catch { /* ignore */ }

  // ---------- start recording ----------
  await api.demoStart();
  await wait(300);

  try {
    // ===== INTRO =====
    await titleCard('Shine Care General Store', 'Point of Sale & Store Management — Offline Desktop App',
      ['POS billing with barcode', 'Shift-wise cashier tracking', 'WhatsApp / phone delivery orders', 'Credit (khata) with credit limits', 'Stock, purchases, expenses & reports'], 6000);

    // ===== 1. LOGIN OWNER =====
    step('1 · Login');
    await say('Each user logs in with their own username/password', 'Owner, Manager and Cashier — each with their own rights');
    await login('admin');
    await say('Owner Dashboard — today\'s sales, cash vs credit, profit, low stock, pending deliveries', 'The owner tracks everything from here', 4000);

    // ===== 2. SETTINGS =====
    step('2 · Settings');
    await nav('settings', 'general');
    await say('Settings → General: store name, address, phone and receipt footer', '', 3000);
    await go('settings', 'users'); await pause(500);
    await say('Users & Roles: Muhammad Khan and Ibrar — two cashiers, a separate account for each shift', 'The cashier\'s name prints on the receipt', 3800);
    await go('settings', 'pos'); await pause(500);
    await say('POS settings: tax %, delivery charges, credit alert %, shift names', '', 3200);
    await go('settings', 'printing'); await pause(500);
    await say('Printing: separate receipt printer (80mm / 58mm), label printer and A4 printer', '', 3200);

    // ===== 3. PRODUCTS =====
    step('3 · Products & Catalog');
    await nav('catalog', 'products');
    await say('Products & Catalog — SKU, barcode, category, stock, cost and sale price', '', 3200);
    await type('#psearch', 'milk'); await pause(900);
    await type('#psearch', ''); await pause(400);
    await click(btnText('+ Add Product'), 900);
    await say('Adding a new product — the barcode is generated automatically', '', 2000);
    await type('[name=name]', 'Green Tea 100g');
    await select('[name=category_id]', '2');
    await select('[name=brand_id]', '4');
    await select('[name=unit_id]', '2');
    await type('[name=cost]', '280'); await type('[name=price]', '350'); await type('[name=stock]', '40');
    await click(modalTop().querySelector('[data-act=save]'), 1500);
    await go('catalog', 'labels'); await pause(400);
    await say('Barcode / QR labels — tick many products (or all), set copies and print them all in one go', '', 2600);
    await click('[data-lt="qr"]', 1000);
    await click('[data-lt="code128"]', 400);
    await select('#lcat', 'Snacks'); await pause(600);
    await click('[data-act="selall"]', 600);
    await type('#lall', '5'); await click('[data-act="setall"]', 800);
    await click('#lprint', 1800);
    await say('Label print preview (50 × 30 mm)', '', 2000);
    await closeModals();

    // ===== 4. CASHIER SHIFT =====
    step('4 · Shift open');
    await logoutNow();
    await say('Morning shift — cashier Muhammad Khan logs in', '', 2400);
    await login('khan');
    await nav('shifts');
    await say('Open the shift before selling — enter the opening cash in the drawer', '', 2400);
    await select('#sname', 'Morning'); await type('#ocash', '5000');
    await click('[data-act=open]', 1500);

    // ===== 5. POS CASH SALE =====
    step('5 · POS — Cash sale');
    await say('POS screen — add products with the barcode scanner or by typing the name', 'F2 search · F4 pay · F8 hold', 3000);
    await type('#scan', '8901000000073', { enter: true });
    await type('#scan', '8901000000035', { enter: true });
    await type('#scan', '3*8901000000103', { enter: true });
    await say('Typing "3*barcode" adds a quantity of 3', '', 2200);
    await type('#scan', 'fresh mil'); await pause(700);
    await click('#sugg [data-pick]', 900);
    await click('#cart-rows tr:first-child [data-q="1"]', 700);
    await say('Quantity +/−, item discount and bill discount', '', 2000);
    await type('#bdisc', '25'); await pause(600);
    await click('[data-act=pay]', 1000);
    await say('Payment — the customer gave 2,000, change is calculated automatically', 'Cash, card, Easypaisa, JazzCash', 2400);
    await click(modalTop().querySelector('[data-act=q][data-v="2000"]') || modalTop().querySelector('[data-act=q]'), 900);
    await click(modalTop().querySelector('[data-act=done]'), 1800);
    await say('Sale complete — the change to return is shown in large text', '', 2400);
    modalTop().remove(); await pause(300);
    await say('The receipt shows invoice no, date, CASHIER name and shift', '', 4200);
    await closeModals(); await pause(300);

    // ===== 6. WHATSAPP DELIVERY + CREDIT =====
    step('6 · WhatsApp order + Delivery');
    await say('An order came on WhatsApp — just type the customer\'s number', 'For an existing customer the full record loads automatically', 3000);
    await click('#src [data-src=whatsapp]', 700);
    await type('#cphone', '03001234567', { delay: 70 }); await pause(1600);
    await say('Ahmed Ali\'s name, address, khata balance, limit and past orders are loaded', 'Delivery is on and delivery charges are added to the bill', 3600);
    await type('#scan', '8901000000011', { enter: true });
    await type('#scan', '8901000000028', { enter: true });
    await type('#scan', '8901000000165', { enter: true });
    await click('[data-type=credit]', 900);
    await say('The customer is buying on credit → select "Credit (Khata)"', 'The limit bar shows how much credit is already used', 3200);
    await click('[data-act=pay]', 1000);
    await click(modalTop().querySelector('[data-act=done]'), 1800);
    modalTop().remove(); await pause(300);
    await say('Bill added to khata — the receipt shows khata balance and delivery address', '', 4000);
    await closeModals();

    // ===== 7. CREDIT LIMIT ALERT =====
    step('7 · Credit limit alert');
    await type('#cphone', '03001234567', { delay: 40 }); await pause(1400);
    await type('#scan', '8901000000011', { enter: true });
    await click('[data-type=credit]', 1200);
    await say('Ahmed Ali\'s limit is 5,000 — a red alert appears as soon as it is crossed', '', 3600);
    await click('[data-act=pay]', 900);
    await click(modalTop().querySelector('[data-act=done]'), 1500);
    await say('A cashier cannot give credit beyond the limit — only the owner/manager can approve', '', 3800);
    await closeModals();
    Cart.reset(); await go('pos'); await pause(500);

    // ===== 8. DELIVERIES =====
    step('8 · Deliveries');
    await nav('deliveries');
    await say('Deliveries — address, rider, payment and status for every order', '', 2800);
    const riderIn = document.querySelector('[data-rider]');
    if (riderIn) { await type(riderIn, 'Asif (rider)'); }
    const st = document.querySelector('[data-st]');
    if (st) { await select(st, 'Out for delivery'); await pause(1000); }
    await say('Status: Pending → Packed → Out for delivery → Delivered', '', 2600);

    // ===== 9. KHATA =====
    step('9 · Customers & Khata');
    await nav('customers');
    await say('Customers & Khata — how much each customer owes', '', 2800);
    await click('[data-open]', 1400);
    await say('Ledger: every credit and payment entry, with running balance', '', 3200);
    await click(modalTop().querySelector('[data-act=pay]'), 1000);
    await type(modalTop().querySelector('[name=amount]'), '2000');
    await say('The customer paid back 2,000 → receive payment', '', 2000);
    await click(modalTop().querySelector('[data-act=save]'), 1600);
    await say('A payment slip is printed and the balance goes down', '', 3000);
    await closeModals(); await go('customers'); await pause(1200);

    // ===== 10. EXPENSE =====
    step('10 · Expenses');
    await nav('expenses');
    await type('#ea', '300'); await type('#en', 'Chai / staff');
    await select('#ec', 'Tea / Food');
    await click('[data-act=add]', 1200);
    await say('Shop expense — deducted from the shift\'s cash', '', 2600);

    // ===== 11. SHIFT CLOSE =====
    step('11 · Shift close');
    await nav('shifts');
    await say('Shift summary: cash sales, credit sales, collections, expenses and expected cash', '', 3800);
    await type('#ccash', '7700');
    await click('[data-act=close]', 1000);
    await say('Counted drawer cash vs expected — the difference (short/excess) is calculated automatically', '', 3000);
    await click(modalTop().querySelector('[data-act=ok]'), 1800);
    await say('Shift report printed — the cashier\'s accounts are complete', '', 3200);
    await closeModals();

    // ===== 12. SECOND CASHIER =====
    step('12 · Second shift');
    await logoutNow();
    await say('Shift change — Ibrar now takes over the evening shift', '', 2400);
    await login('ibrar');
    await nav('shifts');
    await select('#sname', 'Evening'); await type('#ocash', '3000');
    await click('[data-act=open]', 1500);
    await type('#scan', '8901000000066', { enter: true });
    await type('#scan', '8901000000117', { enter: true });
    await click('[data-act=pay]', 900);
    await click(modalTop().querySelector('[data-act=done]'), 1800);
    modalTop().remove(); await pause(300);
    await say('The receipt now prints cashier "Ibrar" and shift "Evening"', '', 4000);
    await closeModals();

    // ===== 13. OWNER REVIEW =====
    step('13 · Owner view');
    await logoutNow();
    await login('admin');
    await say('Owner dashboard — shift-wise sales: Morning (Muhammad Khan) and Evening (Ibrar)', '', 4200);
    const shiftCard = Array.from(document.querySelectorAll('.card')).find((c) => c.textContent.includes('Shift-wise'));
    if (shiftCard) await point(shiftCard);
    await pause(1500);
    await nav('sales');
    await say('Sales History — every invoice, cashier, shift; reprint or return', '', 3000);
    await click('[data-view]', 1400);
    await say('Invoice detail — the owner/manager can return items (stock goes back)', '', 2800);
    await closeModals();

    step('14 · Stock');
    await nav('inventory');
    await say('Inventory — stock value, low stock alerts and full movement history', '', 3200);
    await nav('purchases', 'new');
    await say('Purchases — stock received from a supplier, stock and cost update automatically', '', 1600);
    await type('#padd', 'potato'); await pause(600);
    await click('#psug [data-pp]', 600);
    const q = document.querySelector('#pitems [data-k=qty]'); if (q) await type(q, '48');
    await click('[data-act=savep]', 1600);
    await say('Purchase saved — Potato Chips stock increased by 48', '', 2400);

    step('15 · Reports');
    await nav('reports', 'daily');
    await say('Reports — Daily sales, Shift/Cashier, Product, Category', '', 2600);
    await go('reports', 'shift'); await pause(2400);
    await go('reports', 'pl'); await pause(400);
    await say('Profit & Loss — sales, cost of goods, expenses and net profit', '', 3000);
    await go('reports', 'credit'); await pause(400);
    await say('Credit report — credit given, collected and outstanding', 'Every report can be exported to CSV and printed on A4', 3200);

    step('16 · Backup');
    await nav('settings', 'backup');
    await say('Backup & Restore — all data in one file, take it on USB or to another computer', '', 3400);
    cap.style.opacity = 0; stepEl.style.display = 'none';

    await titleCard('Shine Care POS', 'Fast billing · Shift tracking · Delivery · Khata · Reports',
      ['Offline — no internet needed', 'Windows desktop app', 'Can be taken online later'], 5000);
  } catch (e) {
    console.error('demo failed: ' + (e && e.stack));
  }

  await api.demoSave();
})();
