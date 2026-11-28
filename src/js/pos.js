/* POS / Billing */
const Cart = {
  items: [], customer: null, sale_type: 'cash', discount: 0, source: 'counter',
  delivery: false, delivery_name: '', delivery_phone: '', delivery_address: '', delivery_charges: 0, rider: '', notes: '',
  reset() { Object.assign(this, { items: [], customer: null, sale_type: 'cash', discount: 0, source: 'counter', delivery: false, delivery_name: '', delivery_phone: '', delivery_address: '', delivery_charges: 0, rider: '', notes: '' }); },
  totals() {
    const sub = r2(this.items.reduce((a, i) => a + i.qty * i.price, 0));
    const idisc = r2(this.items.reduce((a, i) => a + num(i.discount), 0));
    const taxable = sub - idisc - num(this.discount);
    const tax = r2(taxable * num(App.settings.tax_percent) / 100);
    const del = this.delivery ? num(this.delivery_charges) : 0;
    return { sub, idisc, disc: num(this.discount), tax, del, total: r2(taxable + tax + del), qty: this.items.reduce((a, i) => a + num(i.qty), 0) };
  },
};
let posProducts = [];
let posCat = '';

Pages.pos = async (el) => {
  posProducts = await api.all(`SELECT p.*, c.name category, u.name unit FROM products p LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN units u ON u.id=p.unit_id WHERE p.active=1 ORDER BY p.name`);
  const cats = await api.all('SELECT * FROM categories ORDER BY name');
  const held = (await api.get('SELECT count(*) c FROM held_sales')).c;
  el.innerHTML = `
  ${!App.shift ? `<div class="alert red" style="margin-bottom:10px">⚠ No shift is open — <a href="#" data-act="openshift"><b>open a shift</b></a> before making a sale.</div>` : ''}
  <div class="pos">
    <div class="pos-left">
      <div class="scan rel">
        <input id="scan" placeholder="Scan barcode, SKU or type product name…  (F2)" autocomplete="off" />
        <div id="sugg" class="suggest" hidden></div>
      </div>
      <div class="card cart">
        <div class="cart-head"><b>Current Sale</b><span class="small" id="cart-count" style="opacity:.7"></span><span class="spacer"></span>
          <button class="btn sm" data-act="held">Held (${held})</button><button class="btn sm" data-act="hold">Hold <span class="kbd">F8</span></button><button class="btn sm" data-act="clear">Clear</button></div>
        <div class="cart-body"><table><thead><tr><th>#</th><th>Item</th><th>Qty</th><th class="right">Rate</th><th class="right">Disc</th><th class="right">Total</th><th></th></tr></thead><tbody id="cart-rows"></tbody></table></div>
      </div>
      <div class="card" style="padding:10px">
        <div class="row" style="margin-bottom:8px"><select id="pcat" style="width:200px">${options(cats, posCat, { blank: 'All categories' })}</select>
          <span class="muted small">Quick pick — click to add</span></div>
        <div class="prod-grid" id="pgrid" style="max-height:170px;overflow:auto"></div>
      </div>
    </div>
    <div class="pos-right" id="pos-right"></div>
  </div>`;
  renderCart();
  renderRight();
  renderGrid();
  bindPos(el);
  setTimeout(() => $('#scan') && $('#scan').focus(), 30);
};

function renderGrid() {
  const g = $('#pgrid');
  if (!g) return;
  const list = posProducts.filter((p) => !posCat || String(p.category_id) === String(posCat));
  g.innerHTML = list.map((p) => `<button class="prod ${p.stock <= p.min_stock ? 'low' : ''}" data-add="${p.id}"><b>${esc(p.name)}</b>
    <span class="p">${fmt(p.price)}</span> <span class="small muted">· stock ${p.stock}</span></button>`).join('');
}

function addToCart(p, qty = 1) {
  const ex = Cart.items.find((i) => i.product_id === p.id);
  if (ex) ex.qty = r2(ex.qty + qty);
  else Cart.items.push({ product_id: p.id, name: p.name, barcode: p.barcode, unit: p.unit, price: p.price, qty, discount: 0, stock: p.stock });
  if (p.stock - (ex ? ex.qty : qty) < 0) toast(`${p.name}: out of stock / low stock (${p.stock})`, 'err');
  renderCart(p.id);
  renderRight();
}

function renderCart(flashId) {
  const tb = $('#cart-rows');
  if (!tb) return;
  tb.innerHTML = Cart.items.length ? Cart.items.map((i, n) => `<tr data-i="${n}" ${i.product_id === flashId ? 'style="background:#e3f4ef"' : ''}>
    <td class="muted">${n + 1}</td>
    <td><b>${esc(i.name)}</b><div class="small muted">${esc(i.barcode || '')} ${i.unit ? '/ ' + esc(i.unit) : ''}</div></td>
    <td><span class="qty"><button data-q="-1">−</button><input data-f="qty" value="${i.qty}"><button data-q="1">+</button></span></td>
    <td class="right"><input class="mini" data-f="price" value="${i.price}" ${isManager() ? '' : 'readonly'}></td>
    <td class="right"><input class="mini" data-f="discount" value="${i.discount}"></td>
    <td class="right num"><b>${fmt(i.qty * i.price - i.discount)}</b></td>
    <td><button class="x" data-del>✕</button></td></tr>`).join('')
    : `<tr><td colspan="7" class="empty">Cart is empty — scan a barcode or search for a product</td></tr>`;
  const t = Cart.totals();
  $('#cart-count').textContent = `${Cart.items.length} items · ${t.qty} qty`;
}

function renderRight() {
  const r = $('#pos-right');
  if (!r) return;
  const t = Cart.totals();
  const c = Cart.customer;
  let credit = '';
  if (c) {
    const pct = c.credit_limit > 0 ? Math.min(100, (c.balance / c.credit_limit) * 100) : 0;
    const after = Cart.sale_type === 'credit' ? r2(c.balance + t.total) : c.balance;
    const over = c.credit_limit > 0 && after > c.credit_limit;
    const near = c.credit_limit > 0 && after >= c.credit_limit * num(App.settings.credit_alert_percent || 80) / 100;
    credit = `<div class="row small" style="margin-top:6px"><span>Khata: <b class="${c.balance > 0 ? 'ledger-pos' : ''}">${fmt(c.balance)}</b></span><span class="spacer"></span>
      <span>Limit: <b>${c.credit_limit > 0 ? fmt(c.credit_limit) : 'No limit'}</b></span></div>
      ${c.credit_limit > 0 ? `<div class="progress ${over ? 'red' : near ? 'amber' : ''}" style="margin-top:4px"><div style="width:${pct}%"></div></div>` : ''}
      ${over ? `<div class="alert red" style="margin-top:8px">⚠ Credit limit exceeded! Balance after this bill: ${fmt(after)} (limit ${fmt(c.credit_limit)}).</div>`
        : near && Cart.sale_type === 'credit' ? `<div class="alert amber" style="margin-top:8px">Near credit limit: ${fmt(after)} / ${fmt(c.credit_limit)}</div>` : ''}
      ${c.last_orders && c.last_orders.length ? `<div class="small muted" style="margin-top:6px">Recent orders: ${c.last_orders.slice(0, 3).map((o) => `${o.created_at.slice(0, 10)} (${fmt(o.total)})`).join(', ')}</div>` : ''}`;
  }
  r.innerHTML = `
  <div class="card col">
    <div class="row"><h3>Customer</h3><span class="spacer"></span>
      <div class="seg" id="src">${[['counter', 'Counter'], ['whatsapp', 'WhatsApp'], ['phone', 'Call']].map(([k, l]) => `<button data-src="${k}" class="${Cart.source === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    ${c ? `<div class="cust-box"><div class="row"><div><b>${esc(c.name)}</b><div class="small muted">${esc(c.phone || '')} · ${esc(c.area || '')}</div></div><span class="spacer"></span>
        <button class="btn sm" data-act="editcust">Edit</button><button class="btn sm ghost-danger" data-act="rmcust">✕</button></div>${credit}</div>`
      : `<div class="row rel"><input id="cphone" placeholder="Enter phone / WhatsApp number…" autocomplete="off"><button class="btn" data-act="newcust">+ New</button>
         <div id="csugg" class="suggest" hidden></div></div>
         <div class="small muted">Walk-in customer. Type a phone number to load an existing customer.</div>`}
    <div class="row"><span class="field grow"><span>Sale type</span>
      <div class="seg"><button data-type="cash" class="${Cart.sale_type === 'cash' ? 'on' : ''}">💵 Cash</button><button data-type="credit" class="${Cart.sale_type === 'credit' ? 'on' : ''}">📒 Credit (Khata)</button></div></span></div>
    <label class="check"><input type="checkbox" id="isdel" ${Cart.delivery ? 'checked' : ''}> <b>🛵 Home delivery order</b></label>
    ${Cart.delivery ? `<div class="col cust-box">
      ${!c ? `<div class="row"><input data-d="delivery_name" placeholder="Customer name" value="${esc(Cart.delivery_name)}"><input data-d="delivery_phone" placeholder="Phone" value="${esc(Cart.delivery_phone)}"></div>` : ''}
      <textarea data-d="delivery_address" placeholder="Delivery address">${esc(Cart.delivery_address)}</textarea>
      <div class="row"><label class="field grow"><span>Delivery charges</span><input data-d="delivery_charges" value="${Cart.delivery_charges}"></label>
      <label class="field grow"><span>Rider</span><input data-d="rider" value="${esc(Cart.rider)}" placeholder="optional"></label></div>
      ${num(App.settings.free_delivery_above) > 0 ? `<div class="small muted">Free delivery on bills above ${money(App.settings.free_delivery_above)}.</div>` : ''}
    </div>` : ''}
  </div>
  <div class="card col">
    <div class="totals">
      <span>Subtotal</span><span class="right">${fmt(t.sub)}</span>
      ${t.idisc ? `<span>Item discount</span><span class="right">-${fmt(t.idisc)}</span>` : ''}
      <span>Bill discount</span><span class="right"><input id="bdisc" class="mini" style="width:90px;text-align:right" value="${Cart.discount}"></span>
      ${t.tax ? `<span>Tax (${App.settings.tax_percent}%)</span><span class="right">${fmt(t.tax)}</span>` : ''}
      ${Cart.delivery ? `<span>Delivery charges</span><span class="right">${fmt(t.del)}</span>` : ''}
    </div>
    <div class="grand"><span>GRAND TOTAL</span><b>${money(t.total)}</b></div>
    <button class="btn primary lg" data-act="pay" ${Cart.items.length ? '' : 'disabled'}>${Cart.sale_type === 'credit' ? 'Complete Credit Sale' : 'Pay / Complete Sale'} <span class="kbd">F4</span></button>
  </div>`;
}

function bindPos(el) {
  const scan = $('#scan'), sugg = $('#sugg');
  let hl = 0, matches = [];
  const showSugg = () => {
    const q = scan.value.trim().toLowerCase();
    if (!q) { sugg.hidden = true; return; }
    matches = posProducts.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q) || (p.sku || '').toLowerCase().includes(q)).slice(0, 12);
    hl = 0;
    sugg.innerHTML = matches.map((p, i) => `<div data-pick="${p.id}" class="${i === 0 ? 'hl' : ''}"><b class="grow">${esc(p.name)}</b><span class="muted small">${esc(p.barcode || '')}</span><b>${fmt(p.price)}</b></div>`).join('') || '<div class="muted">No product found</div>';
    sugg.hidden = false;
  };
  scan.addEventListener('input', showSugg);
  scan.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      hl = Math.max(0, Math.min(matches.length - 1, hl + (e.key === 'ArrowDown' ? 1 : -1)));
      $$('#sugg [data-pick]').forEach((d, i) => d.classList.toggle('hl', i === hl));
    }
    if (e.key === 'Enter') {
      const q = scan.value.trim();
      if (!q) return;
      // "3*barcode" multiplies qty
      let qty = 1, code = q;
      const m = q.match(/^(\d+(?:\.\d+)?)\*(.+)$/);
      if (m) { qty = num(m[1]); code = m[2]; }
      const exact = posProducts.find((p) => p.barcode === code || (p.sku || '').toLowerCase() === code.toLowerCase());
      const p = exact || matches[hl];
      if (p) { addToCart(p, qty); scan.value = ''; sugg.hidden = true; }
      else toast('Product not found: ' + code, 'err');
    }
    if (e.key === 'Escape') { scan.value = ''; sugg.hidden = true; }
  });
  on(el, 'click', '[data-pick]', (_e, t) => { addToCart(posProducts.find((p) => p.id == t.dataset.pick)); scan.value = ''; sugg.hidden = true; scan.focus(); });
  on(el, 'click', '[data-add]', (_e, t) => { addToCart(posProducts.find((p) => p.id == t.dataset.add)); scan.focus(); });
  $('#pcat').onchange = (e) => { posCat = e.target.value; renderGrid(); };

  // cart edits
  on(el, 'click', '[data-q]', (_e, t) => {
    const i = Cart.items[t.closest('tr').dataset.i];
    i.qty = r2(i.qty + num(t.dataset.q));
    if (i.qty <= 0) Cart.items.splice(t.closest('tr').dataset.i, 1);
    renderCart(); renderRight();
  });
  on(el, 'click', '[data-del]', (_e, t) => { Cart.items.splice(t.closest('tr').dataset.i, 1); renderCart(); renderRight(); });
  on(el, 'change', '[data-f]', (_e, t) => {
    const i = Cart.items[t.closest('tr').dataset.i];
    i[t.dataset.f] = Math.max(0, num(t.value));
    if (i.qty <= 0) Cart.items.splice(t.closest('tr').dataset.i, 1);
    renderCart(); renderRight();
  });

  // right panel
  on(el, 'click', '[data-src]', (_e, t) => {
    Cart.source = t.dataset.src;
    if (Cart.source !== 'counter' && !Cart.delivery) { Cart.delivery = true; applyDeliveryDefaults(); }
    renderRight();
    if (!Cart.customer) setTimeout(() => $('#cphone') && $('#cphone').focus(), 10);
  });
  on(el, 'click', '[data-type]', (_e, t) => {
    if (t.dataset.type === 'credit' && !Cart.customer) { toast('Select a customer first for a credit sale', 'err'); $('#cphone') && $('#cphone').focus(); }
    Cart.sale_type = t.dataset.type; renderRight();
  });
  on(el, 'change', '#isdel', (_e, t) => { Cart.delivery = t.checked; if (t.checked) applyDeliveryDefaults(); renderRight(); });
  on(el, 'change', '[data-d]', (_e, t) => { Cart[t.dataset.d] = t.dataset.d === 'delivery_charges' ? num(t.value) : t.value; renderRight(); });
  on(el, 'change', '#bdisc', (_e, t) => { Cart.discount = Math.max(0, num(t.value)); renderRight(); });
  on(el, 'click', '[data-act=rmcust]', () => { Cart.customer = null; if (Cart.sale_type === 'credit') Cart.sale_type = 'cash'; renderRight(); });
  on(el, 'click', '[data-act=newcust]', () => customerDialog({ phone: ($('#cphone') || {}).value || '' }, (c) => { setCartCustomer(c); }));
  on(el, 'click', '[data-act=editcust]', () => customerDialog(Cart.customer, (c) => { setCartCustomer(c); }));
  on(el, 'click', '[data-act=openshift]', (e) => { e.preventDefault(); go('shifts'); });

  // customer phone lookup
  on(el, 'input', '#cphone', async (_e, t) => {
    const q = t.value.replace(/\D/g, '');
    const box = $('#csugg');
    if (q.length < 3 && t.value.length < 2) { box.hidden = true; return; }
    const exact = q.length >= 10 ? await api.svc('findCustomerByPhone', { phone: q }) : null;
    if (exact) { setCartCustomer(exact); toast(`Existing customer found: ${exact.name}`, 'ok'); return; }
    const like = `%${t.value.trim()}%`;
    const list = await api.all(`SELECT * FROM customers WHERE phone LIKE ? OR whatsapp LIKE ? OR name LIKE ? ORDER BY name LIMIT 8`, [`%${q || '#'}%`, `%${q || '#'}%`, like]);
    box.innerHTML = list.map((c) => `<div data-cust="${c.id}"><b class="grow">${esc(c.name)}</b><span class="muted">${esc(c.phone || '')}</span>${c.balance > 0 ? `<span class="badge red">${fmt(c.balance)}</span>` : ''}</div>`).join('')
      + `<div data-act="newcust" class="muted">+ New customer "${esc(t.value)}"</div>`;
    box.hidden = false;
  });
  on(el, 'click', '[data-cust]', async (_e, t) => {
    const c = await api.get('SELECT * FROM customers WHERE id=?', [t.dataset.cust]);
    setCartCustomer(await api.svc('findCustomerByPhone', { phone: c.phone }) || c);
  });

  on(el, 'click', '[data-act=pay]', () => payDialog());
  on(el, 'click', '[data-act=clear]', async () => { if (Cart.items.length && !(await confirmBox('Clear cart', 'Remove all items from the cart?'))) return; Cart.reset(); renderCart(); renderRight(); });
  on(el, 'click', '[data-act=hold]', () => holdSale());
  on(el, 'click', '[data-act=held]', () => heldDialog());
}

function applyDeliveryDefaults() {
  if (!num(Cart.delivery_charges)) Cart.delivery_charges = num(App.settings.default_delivery_charges);
  if (Cart.customer && !Cart.delivery_address) Cart.delivery_address = Cart.customer.address || '';
}
function setCartCustomer(c) {
  Cart.customer = c;
  if (c && c.address && !Cart.delivery_address) Cart.delivery_address = [c.address, c.area].filter(Boolean).join(', ');
  renderRight();
}

document.addEventListener('keydown', (e) => {
  if (!App.user || App.page !== 'pos' || $('#modal-root').children.length) return;
  if (e.key === 'F2') { e.preventDefault(); $('#scan') && $('#scan').focus(); }
  if (e.key === 'F4') { e.preventDefault(); if (Cart.items.length) payDialog(); }
  if (e.key === 'F8') { e.preventDefault(); holdSale(); }
});

async function holdSale() {
  if (!Cart.items.length) return toast('Cart is empty', 'err');
  const data = JSON.stringify({ ...Cart });
  const label = (Cart.customer ? Cart.customer.name : Cart.delivery_name || 'Walk-in') + ` · ${fmt(Cart.totals().total)}`;
  await api.run("INSERT INTO held_sales(created_at,user_id,label,data) VALUES(datetime('now','localtime'),?,?,?)",[App.user.id, label, data]);
  Cart.reset();
  toast('Sale put on hold', 'ok');
  go('pos');
}
async function heldDialog() {
  const list = await api.all('SELECT h.*, u.name user_name FROM held_sales h LEFT JOIN users u ON u.id=h.user_id ORDER BY id DESC');
  modal({
    title: 'Held sales', size: 'wide',
    body: list.length ? `<table><tr><th>Time</th><th>Label</th><th>By</th><th></th></tr>${list.map((h) => `<tr><td>${dt(h.created_at)}</td><td>${esc(h.label)}</td><td>${esc(h.user_name)}</td>
      <td class="right"><button class="btn sm primary" data-act="resume" data-id="${h.id}">Resume</button> <button class="btn sm ghost-danger" data-act="drop" data-id="${h.id}">Delete</button></td></tr>`).join('')}</table>` : '<div class="empty">No held sales</div>',
    onAction: async (act, _el, close, t) => {
      const h = list.find((x) => x.id == t.dataset.id);
      if (act === 'resume') {
        if (Cart.items.length) await holdSale();
        Object.assign(Cart, JSON.parse(h.data));
      }
      await api.run('DELETE FROM held_sales WHERE id=?', [h.id]);
      close(); go('pos');
    },
  });
}

function payDialog() {
  if (!App.shift) return toast('Please open a shift first (Shifts & Cash)', 'err');
  if (!Cart.items.length) return;
  if (Cart.sale_type === 'credit' && !Cart.customer) return toast('A customer is required for a credit sale', 'err');
  if (Cart.delivery && !Cart.delivery_address.trim()) return toast('Enter the delivery address', 'err');
  const t = Cart.totals();
  const credit = Cart.sale_type === 'credit';
  const quick = [t.total, Math.ceil(t.total / 100) * 100, Math.ceil(t.total / 500) * 500, Math.ceil(t.total / 1000) * 1000, 5000].filter((v, i, a) => v >= t.total && a.indexOf(v) === i);
  modal({
    title: credit ? 'Credit (khata) sale' : 'Payment',
    body: `<div class="col">
      <div class="grand"><span>Total</span><b>${money(t.total)}</b></div>
      ${credit ? `<div class="alert amber">This bill will be added to <b>${esc(Cart.customer.name)}</b>'s khata. If they are paying something now, enter it below.</div>` : ''}
      <label class="field"><span>Payment method</span><select name="method">
        ${['cash', 'card', 'easypaisa', 'jazzcash', 'bank transfer'].map((m) => `<option value="${m}">${m}</option>`).join('')}</select></label>
      <label class="field"><span>${credit ? 'Received now (optional)' : 'Received amount'}</span><input name="paid" id="paid" value="${credit ? 0 : t.total}" style="font-size:20px"></label>
      ${!credit ? `<div class="row wrap">${quick.map((q) => `<button class="btn sm" data-act="q" data-v="${q}">${fmt(q)}</button>`).join('')}</div>` : ''}
      <div class="grand" style="background:var(--brand-soft);color:var(--brand-dark)"><span id="chl">${credit ? 'Added to khata' : 'Change to return'}</span><b id="chg" style="color:var(--brand-dark)">0.00</b></div>
      <label class="check"><input type="checkbox" name="print" ${localStorage.getItem('autoprint') !== '0' ? 'checked' : ''}> Print receipt</label>
    </div>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Complete Sale ✓', cls: 'primary lg', act: 'done' }],
    onOpen: (el) => {
      const upd = () => {
        const p = num($('#paid', el).value);
        $('#chg', el).textContent = fmt(credit ? Math.max(0, t.total - p) : p - t.total);
        $('#chg', el).style.color = !credit && p < t.total ? 'var(--danger)' : '';
      };
      $('#paid', el).addEventListener('input', upd);
      $('#paid', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') el.querySelector('[data-act=done]').click(); });
      $('#paid', el).select();
      upd();
    },
    onAction: async (act, el, close, btn) => {
      if (act === 'q') { $('#paid', el).value = btn.dataset.v; $('#paid', el).dispatchEvent(new Event('input')); return; }
      if (act !== 'done') return;
      const f = formData(el);
      localStorage.setItem('autoprint', f.print ? '1' : '0');
      const payload = {
        user_id: App.user.id, customer_id: Cart.customer ? Cart.customer.id : null, sale_type: Cart.sale_type, payment_method: f.method,
        items: Cart.items.map((i) => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), discount: num(i.discount) })),
        discount: num(Cart.discount), paid: num(f.paid), is_delivery: Cart.delivery, delivery_charges: num(Cart.delivery_charges),
        delivery_name: Cart.customer ? Cart.customer.name : Cart.delivery_name, delivery_phone: Cart.customer ? Cart.customer.phone : Cart.delivery_phone,
        delivery_address: Cart.delivery_address, rider: Cart.rider, order_source: Cart.source,
      };
      btn.disabled = true;
      let sale;
      try {
        sale = await api.svc('createSale', payload);
      } catch (e) {
        btn.disabled = false;
        const m = errMsg(e);
        if (m.startsWith('LIMIT|')) {
          if (!isManager()) { modal({ title: '⚠ Credit limit alert', body: `<div class="alert red">${esc(m.slice(6))}</div><p>Get approval from the owner/manager, or take a payment from the customer.</p>` }); return; }
          const ok = await confirmBox('⚠ Credit limit alert', `<div class="alert red">${esc(m.slice(6))}</div><p>Give credit anyway? (Owner approval)</p>`, 'Yes, approve', 'danger');
          if (!ok) return;
          btn.disabled = true;
          sale = await api.svc('createSale', { ...payload, override_limit: true });
        } else throw e;
      }
      close();
      Cart.reset();
      if (f.print) printReceipt(sale);
      saleDoneDialog(sale);
      go('pos');
    },
  });
}

function saleDoneDialog(sale) {
  modal({
    title: '✓ Sale complete',
    body: `<div class="col center"><div class="muted">${esc(sale.invoice_no)} · ${esc(sale.cashier)}</div>
      <div style="font-size:30px;font-weight:700">${money(sale.total)}</div>
      ${sale.sale_type === 'cash' ? `<div class="alert green" style="font-size:18px">Change: <b>${money(sale.change_due)}</b></div>`
        : `<div class="alert amber">Added to khata: <b>${money(sale.due)}</b> · Total balance: <b>${money(sale.customer.balance)}</b></div>`}
      ${sale.is_delivery ? `<div class="alert blue">🛵 Delivery order created — update its status from the Deliveries screen.</div>` : ''}</div>`,
    buttons: [{ label: 'Print receipt', act: 'print' }, { label: 'New sale (Enter)', cls: 'primary', act: 'cancel' }],
    onAction: (act) => { if (act === 'print') printReceipt(sale); },
    onOpen: (el, close) => { const b = el.querySelector('[data-act=cancel]'); setTimeout(() => b.focus(), 50); },
  });
}
