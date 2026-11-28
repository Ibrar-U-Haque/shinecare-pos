/* Customers & Khata, Sales history, Deliveries, Shifts */

function customerDialog(c = {}, done) {
  modal({
    title: c.id ? 'Edit customer' : 'New customer', size: 'wide',
    body: `<div class="grid g2">
      <label class="field"><span>Name *</span><input name="name" value="${esc(c.name || '')}"></label>
      <label class="field"><span>Phone *</span><input name="phone" value="${esc(c.phone || '')}" placeholder="03xxxxxxxxx"></label>
      <label class="field"><span>WhatsApp</span><input name="whatsapp" value="${esc(c.whatsapp || '')}" placeholder="same as phone"></label>
      <label class="field"><span>Area / Neighborhood</span><input name="area" value="${esc(c.area || '')}"></label>
      <label class="field" style="grid-column:span 2"><span>Address</span><input name="address" value="${esc(c.address || '')}"></label>
      <label class="field"><span>Credit limit (0 = no limit)</span><input name="credit_limit" value="${c.credit_limit ?? 0}" ${isManager() ? '' : 'readonly'}></label>
      <label class="field"><span>Notes</span><input name="notes" value="${esc(c.notes || '')}"></label></div>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Save', cls: 'primary', act: 'save' }],
    onAction: async (_a, el, close) => {
      const f = formData(el);
      f.phone = f.phone.replace(/[^\d+]/g, '');
      if (!f.name.trim() || !f.phone) throw new Error('Name and phone are required');
      const dup = await api.get('SELECT name FROM customers WHERE phone=? AND id<>?', [f.phone, c.id || 0]);
      if (dup) throw new Error(`This number already belongs to ${dup.name}`);
      const saved = await api.svc('saveCustomer', { ...f, id: c.id });
      toast('Customer saved', 'ok'); close(); done && done(saved);
    },
  });
}

let custTab = 'all';
Pages.customers = async (el, arg) => {
  if (arg) custTab = arg;
  el.innerHTML = `<div class="page-head"><div><h1>Customers & Khata</h1><p>Customer records, credit limits, khata ledger and payment collection.</p></div>
    <span class="spacer"></span><button class="btn primary" data-act="add">+ New Customer</button></div>
    <div class="tabs">${[['all', 'All customers'], ['due', 'Outstanding (khata)'], ['alert', 'Limit alerts']].map(([k, l]) => `<button class="tab ${custTab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div id="csum" class="grid g3" style="margin-bottom:14px"></div>
    <div class="card"><div class="row" style="margin-bottom:12px"><input id="cs" placeholder="Search name, phone, area…" style="max-width:380px"><span class="spacer"></span><button class="btn" data-act="csv">Export CSV</button></div>
    <div class="table-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Area</th><th class="right">Credit balance</th><th class="right">Limit</th><th style="width:140px">Used</th><th>Last activity</th><th></th></tr></thead><tbody id="crows"></tbody></table></div></div>`;
  const sum = await api.get(`SELECT count(*) n, coalesce(sum(balance),0) bal, count(CASE WHEN balance>0 THEN 1 END) due,
    count(CASE WHEN credit_limit>0 AND balance>=credit_limit THEN 1 END) over FROM customers`);
  $('#csum').innerHTML = `<div class="stat"><label>Total customers</label><b>${sum.n}</b></div>
    <div class="stat warn"><label>Total outstanding (${sum.due} customers)</label><b>${money(sum.bal)}</b></div>
    <div class="stat danger"><label>Limit cross</label><b>${sum.over}</b></div>`;
  let rows = [];
  const load = async () => {
    const q = `%${$('#cs').value.trim()}%`;
    const where = custTab === 'due' ? 'AND balance>0' : custTab === 'alert' ? `AND credit_limit>0 AND balance >= credit_limit*${num(App.settings.credit_alert_percent || 80)}/100.0` : '';
    rows = await api.all(`SELECT c.*, (SELECT max(created_at) FROM customer_ledger WHERE customer_id=c.id) last_act FROM customers c
      WHERE (name LIKE ? OR phone LIKE ? OR area LIKE ?) ${where} ORDER BY ${custTab === 'all' ? 'name' : 'balance DESC'}`, [q, q, q]);
    $('#crows').innerHTML = rows.map((c) => {
      const pct = c.credit_limit > 0 ? Math.min(100, (c.balance / c.credit_limit) * 100) : 0;
      return `<tr class="click" data-open="${c.id}"><td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td><td>${esc(c.area)}</td>
      <td class="right num ${c.balance > 0 ? 'ledger-pos' : ''}">${fmt(c.balance)}</td><td class="right num">${c.credit_limit > 0 ? fmt(c.credit_limit) : '—'}</td>
      <td>${c.credit_limit > 0 ? `<div class="progress ${pct >= 100 ? 'red' : pct >= 80 ? 'amber' : ''}"><div style="width:${pct}%"></div></div>` : ''}</td>
      <td class="small muted">${dt(c.last_act)}</td><td class="right"><button class="btn sm primary" data-pay="${c.id}" ${c.balance > 0 ? '' : 'disabled'}>Receive</button></td></tr>`;
    }).join('') || '<tr><td colspan="8" class="empty">No customers</td></tr>';
  };
  $('#cs').oninput = load;
  on(el, 'click', '[data-tab]', (_e, t) => go('customers', t.dataset.tab));
  on(el, 'click', '[data-act=add]', () => customerDialog({}, () => load()));
  on(el, 'click', '[data-pay]', (e, t) => { e.stopPropagation(); receivePaymentDialog(rows.find((r) => r.id == t.dataset.pay), () => go('customers')); });
  on(el, 'click', '[data-open]', (e, t) => { if (!e.target.closest('[data-pay]')) ledgerDialog(t.dataset.open); });
  on(el, 'click', '[data-act=csv]', () => api.exportCsv('customers-khata.csv', toCsv(rows, [['name', 'Name'], ['phone', 'Phone'], ['area', 'Area'], ['address', 'Address'], ['balance', 'Balance'], ['credit_limit', 'Limit']])));
  load();
};

function receivePaymentDialog(c, done) {
  modal({
    title: `Payment receive — ${esc(c.name)}`,
    body: `<div class="col"><div class="alert amber">Current credit balance: <b>${money(c.balance)}</b></div>
      <label class="field"><span>Amount *</span><input name="amount" value="${c.balance > 0 ? c.balance : ''}" style="font-size:20px"></label>
      <label class="field"><span>Method</span><select name="method">${['cash', 'easypaisa', 'jazzcash', 'bank transfer', 'card'].map((m) => `<option>${m}</option>`).join('')}</select></label>
      <label class="field"><span>Note</span><input name="note"></label>
      <label class="check"><input type="checkbox" name="print" checked> Print receipt</label></div>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Receive payment', cls: 'primary', act: 'save' }],
    onAction: async (_a, el, close) => {
      const f = formData(el);
      if (num(f.amount) <= 0) throw new Error('Enter an amount');
      const r = await api.svc('receivePayment', { customer_id: c.id, amount: num(f.amount), method: f.method, note: f.note, user_id: App.user.id });
      toast(`${money(r.amount)} received. Remaining: ${money(r.balance)}`, 'ok');
      if (f.print) doPrint(paymentSlipHtml(r, c), 'receipt');
      close(); done && done();
    },
  });
}

async function ledgerDialog(id) {
  const c = await api.get('SELECT * FROM customers WHERE id=?', [id]);
  const led = await api.all('SELECT l.*, u.name user_name FROM customer_ledger l LEFT JOIN users u ON u.id=l.user_id WHERE customer_id=? ORDER BY l.id DESC LIMIT 500', [id]);
  const orders = await api.all("SELECT * FROM sales WHERE customer_id=? ORDER BY id DESC LIMIT 50", [id]);
  const m = modal({
    title: `${esc(c.name)} — Khata`, size: 'xwide',
    body: `<div class="grid g4" style="margin-bottom:14px">
      <div class="stat ${c.balance > 0 ? 'danger' : ''}"><label>Credit balance</label><b>${money(c.balance)}</b></div>
      <div class="stat"><label>Limit</label><b>${c.credit_limit > 0 ? money(c.credit_limit) : 'No limit'}</b></div>
      <div class="stat info"><label>Phone / WhatsApp</label><b style="font-size:16px">${esc(c.phone)}</b></div>
      <div class="stat"><label>Total orders</label><b>${orders.length}</b></div></div>
      <div class="small muted" style="margin-bottom:10px">📍 ${esc([c.address, c.area].filter(Boolean).join(', ') || 'No address')}</div>
      <h3 style="margin-bottom:6px">Ledger</h3>
      <div class="table-wrap" style="max-height:300px"><table><tr><th>Date</th><th>Type</th><th>Ref</th><th class="right">Credit (+)</th><th class="right">Paid (−)</th><th class="right">Balance</th><th>By</th><th>Note</th></tr>
      ${led.map((l) => `<tr><td class="small">${dt(l.created_at)}</td><td><span class="badge ${l.debit ? 'red' : 'green'}">${esc(l.type)}</span></td><td>${esc(l.ref)}</td>
        <td class="right num">${l.debit ? fmt(l.debit) : ''}</td><td class="right num">${l.credit ? fmt(l.credit) : ''}</td><td class="right num"><b>${fmt(l.balance_after)}</b></td>
        <td class="small">${esc(l.user_name || '')}</td><td class="small">${esc(l.method || '')} ${esc(l.note || '')}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No entries</td></tr>'}</table></div>
      <h3 style="margin:14px 0 6px">Orders</h3>
      <div class="table-wrap" style="max-height:220px"><table><tr><th>Invoice</th><th>Date</th><th>Type</th><th class="right">Total</th><th>Delivery</th><th></th></tr>
      ${orders.map((o) => `<tr><td>${esc(o.invoice_no)}</td><td class="small">${dt(o.created_at)}</td><td>${o.sale_type}</td><td class="right num">${fmt(o.total)}</td><td>${o.is_delivery ? esc(o.delivery_status) : ''}</td>
        <td class="right"><button class="btn sm" data-act="view" data-id="${o.id}">View</button></td></tr>`).join('')}</table></div>`,
    buttons: [{ label: 'Edit customer', act: 'edit' }, { label: 'Print statement', act: 'stmt' }, { label: 'Receive payment', cls: 'primary', act: 'pay' }],
    onAction: async (act, _el, close, t) => {
      if (act === 'view') return saleViewDialog(t.dataset.id);
      if (act === 'edit') return customerDialog(c, () => { close(); go('customers'); });
      if (act === 'pay') return receivePaymentDialog(c, () => { close(); go('customers'); });
      if (act === 'stmt') {
        const rows = led.slice().reverse().map((l) => `<tr><td>${l.created_at.slice(0, 10)}</td><td>${esc(l.ref)}</td><td class="rt">${l.debit ? fmt(l.debit) : ''}</td><td class="rt">${l.credit ? fmt(l.credit) : ''}</td><td class="rt">${fmt(l.balance_after)}</td></tr>`).join('');
        doPrint(`<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss()} td{font-size:10px}</style></head><body><div class="r">${storeHeader()}
          <div class="c b">KHATA STATEMENT</div><div>${esc(c.name)} · ${esc(c.phone)}</div><hr>
          <table><tr class="b"><td>Date</td><td>Ref</td><td class="rt">Dr</td><td class="rt">Cr</td><td class="rt">Bal</td></tr>${rows}</table><hr>
          <table class="tot"><tr class="grand"><td>Balance due</td><td class="rt">${fmt(c.balance)}</td></tr></table></div></body></html>`, 'receipt');
      }
    },
  });
  return m;
}

/* ---------- Sales history ---------- */
Pages.sales = async (el) => {
  const users = await api.all('SELECT id,name FROM users ORDER BY name');
  el.innerHTML = `<div class="page-head"><div><h1>Sales History</h1><p>View invoices, reprint, or process returns.</p></div><span class="spacer"></span>
    ${isManager() ? '<button class="btn warn" data-act="quickret">↩ Item return</button>' : ''}</div>
    <div class="card"><div class="row wrap" style="margin-bottom:12px">
      <label class="field"><span>From</span><input type="date" id="sf" value="${today()}"></label>
      <label class="field"><span>To</span><input type="date" id="st" value="${today()}"></label>
      <label class="field"><span>Cashier</span><select id="su" ${isManager() ? '' : 'disabled'}>${options(users, isManager() ? '' : App.user.id, { blank: 'All' })}</select></label>
      <label class="field"><span>Type</span><select id="sty"><option value="">All</option><option value="cash">Cash</option><option value="credit">Credit</option><option value="delivery">Delivery</option><option value="returned">Returned (full / items)</option></select></label>
      <label class="field grow"><span>Search</span><input id="sq" placeholder="Invoice / customer / phone"></label></div>
      <div id="stot" class="row wrap" style="margin-bottom:10px"></div>
      <div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Cashier</th><th>Shift</th><th>Customer</th><th>Type</th><th class="right">Total</th><th>Status</th><th></th></tr></thead><tbody id="srows"></tbody></table></div></div>`;
  const load = async () => {
    const ty = $('#sty').value;
    const q = `%${$('#sq').value.trim()}%`;
    const rows = await api.all(`SELECT s.*, u.name cashier, c.name cname, c.phone cphone, sh.name shift_name FROM sales s LEFT JOIN users u ON u.id=s.user_id
      LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN shifts sh ON sh.id=s.shift_id
      WHERE date(s.created_at) BETWEEN ? AND ? ${$('#su').value ? 'AND s.user_id=' + num($('#su').value) : ''}
      ${ty === 'cash' || ty === 'credit' ? `AND s.sale_type='${ty}'` : ty === 'delivery' ? 'AND s.is_delivery=1' : ty === 'returned' ? "AND (s.status='returned' OR s.ret_amount>0)" : ''}
      AND (s.invoice_no LIKE ? OR coalesce(c.name,s.delivery_name,'') LIKE ? OR coalesce(c.phone,s.delivery_phone,'') LIKE ?) ORDER BY s.id DESC LIMIT 1000`,
      [$('#sf').value, $('#st').value, q, q, q]);
    const ok = rows.filter((r) => r.status === 'completed');
    const net = (r) => r.total - (r.ret_amount || 0);
    const retSum = ok.reduce((a, r) => a + (r.ret_amount || 0), 0);
    $('#stot').innerHTML = `<span class="badge">${ok.length} bills</span><span class="badge green">Net total ${money(ok.reduce((a, r) => a + net(r), 0))}</span>
      <span class="badge blue">Cash ${money(ok.filter((r) => r.sale_type === 'cash').reduce((a, r) => a + net(r), 0))}</span>
      <span class="badge amber">Credit ${money(ok.filter((r) => r.sale_type === 'credit').reduce((a, r) => a + net(r), 0))}</span>
      ${retSum ? `<span class="badge red">Item returns −${money(retSum)}</span>` : ''}`;
    $('#srows').innerHTML = rows.map((s) => `<tr class="click" data-view="${s.id}"><td><b>${esc(s.invoice_no)}</b></td><td class="small">${dt(s.created_at)}</td><td>${esc(s.cashier)}</td>
      <td class="small">${esc(s.shift_name || '#' + s.shift_id)}</td><td>${esc(s.cname || s.delivery_name || 'Walk-in')}</td>
      <td><span class="badge ${s.sale_type === 'credit' ? 'amber' : 'blue'}">${s.sale_type}</span> ${s.is_delivery ? '<span class="badge">🛵</span>' : ''}</td>
      <td class="right num"><b>${fmt(s.total - (s.ret_amount && s.status === 'completed' ? s.ret_amount : 0))}</b>${s.ret_amount && s.status === 'completed' ? `<div class="small muted"><s>${fmt(s.total)}</s></div>` : ''}</td><td>${saleStatusBadge(s)}</td><td class="right"><button class="btn sm" data-reprint="${s.id}">Print</button></td></tr>`).join('') || '<tr><td colspan="9" class="empty">No sales</td></tr>';
  };
  ['sf', 'st', 'su', 'sty'].forEach((i) => ($('#' + i).onchange = load));
  $('#sq').oninput = load;
  on(el, 'click', '[data-reprint]', async (e, t) => { e.stopPropagation(); printReceipt(await api.svc('getSale', { id: num(t.dataset.reprint) })); });
  on(el, 'click', '[data-view]', (e, t) => { if (!e.target.closest('[data-reprint]')) saleViewDialog(t.dataset.view, load); });
  on(el, 'click', '[data-act=quickret]', () => findBillForReturn(load));
  load();
};

const saleStatusBadge = (s) => s.status === 'returned' ? '<span class="badge red">returned</span>'
  : s.ret_amount > 0 ? '<span class="badge amber">items returned</span>' : '<span class="badge green">completed</span>';

/* Ask for invoice no. (type or scan the barcode on the receipt) and open the return screen */
function findBillForReturn(done) {
  modal({
    title: '↩ Item return — find bill',
    body: `<p class="muted" style="margin-top:0">Scan the barcode on the receipt or type the invoice number.</p>
      <label class="field"><span>Invoice no.</span><input name="inv" placeholder="${esc(App.settings.invoice_prefix || 'INV-')}000123" autocomplete="off" style="font-size:18px;letter-spacing:.04em"></label>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Open bill →', cls: 'primary', act: 'find' }],
    onOpen: (bg) => { $('[name=inv]', bg).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-act=find]', bg).click(); }); },
    onAction: async (_a, bg, close) => {
      let v = $('[name=inv]', bg).value.trim().toUpperCase();
      if (!v) return toast('Enter an invoice number', 'err');
      let s = await api.svc('getSale', { invoice_no: v });
      if (!s && /^\d+$/.test(v)) s = await api.svc('getSale', { invoice_no: (App.settings.invoice_prefix || 'INV-') + v.padStart(6, '0') });
      if (!s) return toast('Bill not found', 'err');
      if (s.status !== 'completed') return toast('This bill has already been fully returned', 'err');
      close();
      returnItemsDialog(s, done);
    },
  });
}

/* Item-wise return screen */
function returnItemsDialog(s, done) {
  const base = s.items.reduce((a, i) => a + i.total, 0);
  const factor = base > 0 ? (s.total - s.delivery_charges) / base : 0;
  const rows = s.items.map((i) => {
    const left = r2(i.qty - (i.returned_qty || 0));
    const net = r2(i.total * factor);
    return { ...i, left, net, unit: i.qty ? net / i.qty : 0 };
  });
  const dueLeft = s.sale_type === 'credit' && s.customer ? r2(s.due - (s.returns || []).reduce((a, r) => a + r.khata_credit, 0)) : 0;
  const REASONS = ['Expired / spoiled', 'Damaged packing', 'Wrong item', 'Customer changed mind', 'Other'];
  const daysOld = Math.floor((Date.now() - new Date(String(s.created_at).replace(' ', 'T')).getTime()) / 86400000);

  const m = modal({
    title: `↩ Item return — ${esc(s.invoice_no)}`, size: 'wide',
    body: `<div class="ret-head">
        <div class="chip"><label>Bill date</label><b>${dt(s.created_at)}</b></div>
        <div class="chip"><label>Customer</label><b>${esc(s.customer ? s.customer.name : s.delivery_name || 'Walk-in')}</b></div>
        <div class="chip"><label>Type</label><b>${s.sale_type === 'credit' ? 'Credit (khata)' : 'Cash'} · ${esc(s.payment_method)}</b></div>
        <div class="chip"><label>Bill total</label><b>${money(s.total)}</b></div>
        ${s.ret_amount ? `<div class="chip bad"><label>Already returned</label><b>−${money(s.ret_amount)}</b></div>` : ''}
        ${daysOld > 0 ? `<span class="badge amber" style="align-self:center">${daysOld} day(s) old bill</span>` : ''}
      </div>
      <div class="table-wrap"><table class="ret-table">
        <thead><tr><th>Item</th><th class="right">Sold</th><th class="right">Returned</th><th class="right">Rate (net)</th><th class="center">Return qty</th><th class="right">Refund</th></tr></thead>
        <tbody>${rows.map((r) => `<tr data-row="${r.id}" class="${r.left <= 0 ? 'done' : ''}">
          <td><b>${esc(r.name)}</b>${r.net < r.qty * r.price - 0.005 ? '<div class="small muted">rate after discount</div>' : ''}</td>
          <td class="right num">${r.qty}</td>
          <td class="right num">${r.returned_qty ? `<span class="badge red">${r.returned_qty}</span>` : '—'}</td>
          <td class="right num">${fmt(r.unit)}</td>
          <td class="center">${r.left > 0 ? `<span class="qty"><button type="button" data-step="-1">−</button><input class="rq" type="number" min="0" max="${r.left}" step="any" value="0"><button type="button" data-step="1">+</button></span>
            <div class="small muted">max ${r.left}</div>` : '<span class="badge">all returned</span>'}</td>
          <td class="right num ramt">—</td></tr>`).join('')}</tbody></table></div>
      <div class="row wrap" style="gap:6px;margin:10px 0 4px"><button class="btn sm" data-act="all">Select all</button><button class="btn sm" data-act="none">Clear</button></div>
      <div class="ret-grid">
        <div>
          <div class="field"><span>Reason</span><div class="ret-reasons">${REASONS.map((x, k) => `<button type="button" class="pill ${k === 0 ? 'on' : ''}" data-reason="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
          <label class="field" style="margin-top:8px"><span>Note (optional)</span><input name="note" placeholder="more details"></label>
          <label class="row" style="gap:8px;margin-top:10px;cursor:pointer"><input type="checkbox" name="slip" checked> Print return slip</label>
          <label class="row" style="gap:8px;margin-top:6px;cursor:pointer"><input type="checkbox" name="bill"> Also print updated bill (remaining items)</label>
        </div>
        <div class="ret-sum" id="rsum"></div>
      </div>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: '↩ Confirm return', cls: 'danger', act: 'ok' }],
    onOpen: (bg) => {
      const inputs = $$('.rq', bg);
      const recalc = () => {
        let total = 0, lines = 0, qty = 0;
        $$('[data-row]', bg).forEach((tr) => {
          const r = rows.find((x) => x.id === num(tr.dataset.row));
          const inp = $('.rq', tr);
          if (!inp) return;
          let q = num(inp.value);
          if (q < 0) q = 0;
          if (q > r.left) { q = r.left; inp.value = q; }
          const a = q <= 0 ? 0 : q >= r.left ? r2(r.net - (r.returned_amount || 0)) : r2(r.net * q / r.qty);
          tr.classList.toggle('sel', q > 0);
          $('.ramt', tr).innerHTML = q > 0 ? `<b>${fmt(a)}</b>` : '—';
          if (q > 0) { total += a; lines++; qty += q; }
        });
        const allBack = rows.every((r) => { const tr = $(`[data-row="${r.id}"]`, bg); const inp = tr && $('.rq', tr); return r.left <= 0 || (inp && num(inp.value) >= r.left); });
        const del = allBack && s.delivery_charges ? s.delivery_charges : 0;
        total = r2(total + del);
        const khata = s.sale_type === 'credit' && s.customer ? Math.max(0, Math.min(total, dueLeft)) : 0;
        const cash = r2(total - khata);
        $('#rsum', bg).innerHTML = `
          <div class="rs-row"><span>Items</span><b>${lines} item · ${r2(qty)} qty</b></div>
          ${del ? `<div class="rs-row"><span>Delivery charges refunded</span><b>${fmt(del)}</b></div>` : ''}
          ${khata ? `<div class="rs-row"><span>Deducted from khata</span><b>${fmt(khata)}</b></div>` : ''}
          <div class="rs-big"><span>${cash > 0 ? `Refund to customer (${esc(s.payment_method)})` : 'Refund'}</span><b>${money(cash)}</b></div>
          <div class="rs-row muted"><span>Return total</span><b>${money(total)}</b></div>
          ${allBack ? '<div class="alert amber small" style="margin-top:8px">All items returned — the whole bill will be marked "returned".</div>' : ''}`;
        const ok = $('[data-act=ok]', bg);
        ok.disabled = lines === 0;
        ok.textContent = lines ? `↩ Confirm return — ${money(total)}` : '↩ Confirm return';
      };
      on(bg, 'click', '[data-step]', (_e, b) => { const inp = $('.rq', b.parentElement); inp.value = Math.max(0, r2(num(inp.value) + num(b.dataset.step))); recalc(); });
      on(bg, 'click', '[data-reason]', (_e, b) => { $$('[data-reason]', bg).forEach((x) => x.classList.toggle('on', x === b)); });
      on(bg, 'click', '[data-act=all]', () => { inputs.forEach((i) => (i.value = i.max)); recalc(); });
      on(bg, 'click', '[data-act=none]', () => { inputs.forEach((i) => (i.value = 0)); recalc(); });
      inputs.forEach((i) => { i.addEventListener('input', recalc); i.addEventListener('focus', () => i.select()); });
      if (rows.filter((r) => r.left > 0).length === 1) { inputs[0].value = Math.min(1, rows.find((r) => r.left > 0).left); }
      recalc();
      if (inputs[0]) setTimeout(() => inputs[0].focus(), 40);
    },
    onAction: async (act, bg, close) => {
      if (act !== 'ok') return;
      const items = $$('[data-row]', bg).map((tr) => ({ sale_item_id: num(tr.dataset.row), qty: num(($('.rq', tr) || {}).value) })).filter((x) => x.qty > 0);
      if (!items.length) return toast('Enter a quantity for at least 1 item', 'err');
      const f = formData(bg);
      const reasonBtn = $('[data-reason].on', bg);
      const reason = [reasonBtn ? reasonBtn.dataset.reason : '', f.note].filter(Boolean).join(' — ');
      const res = await api.svc('returnItems', { sale_id: s.id, items, user_id: App.user.id, reason });
      close();
      toast(`${res.ret.return_no}: ${money(res.ret.amount)} returned`, 'ok');
      if (f.slip) await doPrint(returnSlipHtml(res.sale, res.ret), 'receipt');
      if (f.bill && res.sale.status === 'completed') await printReceipt(res.sale);
      done && done();
    },
  });
  return m;
}

async function saleViewDialog(id, done) {
  const s = await api.svc('getSale', { id: num(id) });
  modal({
    title: `Invoice ${esc(s.invoice_no)}`, size: 'wide',
    body: `<div class="grid g3" style="margin-bottom:12px">
      <div><div class="muted small">Date</div><b>${dt(s.created_at)}</b></div><div><div class="muted small">Cashier / shift</div><b>${esc(s.cashier)}</b> · ${esc(s.shift ? s.shift.name || '#' + s.shift.id : '')}</div>
      <div><div class="muted small">Customer</div><b>${esc(s.customer ? s.customer.name + ' · ' + s.customer.phone : s.delivery_name || 'Walk-in')}</b></div></div>
      ${s.is_delivery ? `<div class="alert blue" style="margin-bottom:10px">🛵 ${esc(s.delivery_address)} · Status: <b>${esc(s.delivery_status)}</b> ${s.rider ? '· Rider: ' + esc(s.rider) : ''} · Source: ${esc(s.order_source)}</div>` : ''}
      <table><tr><th>Item</th><th class="right">Qty</th><th class="right">Rate</th><th class="right">Disc</th><th class="right">Total</th></tr>
      ${s.items.map((i) => `<tr><td>${esc(i.name)}${i.returned_qty ? ` <span class="badge red">${i.returned_qty} returned</span>` : ''}</td><td class="right">${i.qty}</td><td class="right">${fmt(i.price)}</td><td class="right">${fmt(i.discount)}</td><td class="right">${fmt(i.total)}</td></tr>`).join('')}
      <tr><td colspan="4" class="right">Discount</td><td class="right">${fmt(s.discount)}</td></tr>
      ${s.tax ? `<tr><td colspan="4" class="right">Tax</td><td class="right">${fmt(s.tax)}</td></tr>` : ''}
      ${s.is_delivery ? `<tr><td colspan="4" class="right">Delivery</td><td class="right">${fmt(s.delivery_charges)}</td></tr>` : ''}
      <tr><td colspan="4" class="right"><b>Total</b></td><td class="right"><b>${money(s.total)}</b></td></tr>
      <tr><td colspan="4" class="right">Paid (${esc(s.payment_method)})</td><td class="right">${fmt(s.paid)}</td></tr>
      ${s.sale_type === 'credit' ? `<tr><td colspan="4" class="right">Added to khata</td><td class="right">${fmt(s.due)}</td></tr>` : `<tr><td colspan="4" class="right">Change</td><td class="right">${fmt(s.change_due)}</td></tr>`}</table>
      ${s.ret_amount && s.status === 'completed' ? `<div class="row" style="justify-content:flex-end;gap:18px;margin-top:6px"><span class="muted">Item returns</span><b style="color:var(--danger)">−${fmt(s.ret_amount)}</b><span class="muted">Net bill</span><b>${money(s.total - s.ret_amount)}</b></div>` : ''}
      ${(s.returns || []).length ? `<h3 style="margin:14px 0 6px">↩ Returns</h3><table class="small">
        <tr><th>Return #</th><th>Date</th><th>By</th><th>Items</th><th>Reason</th><th class="right">Khata</th><th class="right">Refund</th><th></th></tr>
        ${s.returns.map((r) => `<tr><td><b>${esc(r.return_no)}</b></td><td>${dt(r.created_at)}</td><td>${esc(r.user_name || '')}</td>
          <td>${r.items.map((x) => `${esc(x.name)} ×${x.qty}`).join('<br>')}</td><td>${esc(r.reason || '')}</td>
          <td class="right">${r.khata_credit ? fmt(r.khata_credit) : '—'}</td><td class="right"><b>${fmt(r.refund)}</b></td>
          <td class="right"><button class="btn sm" data-act="slip" data-rid="${r.id}">Slip</button></td></tr>`).join('')}</table>` : ''}
      ${s.status === 'returned' ? `<div class="alert red" style="margin-top:10px">Full bill returned. ${esc(s.notes || '')}</div>` : ''}`,
    buttons: [...(isManager() && s.status === 'completed' ? [{ label: 'Return full bill', cls: 'ghost-danger', act: 'ret' }, { label: '↩ Item return', cls: 'warn', act: 'iret' }] : []), { label: 'Print', cls: 'primary', act: 'print' }],
    onAction: async (act, _el, close, btn) => {
      if (act === 'print') return printReceipt(s);
      if (act === 'slip') return doPrint(returnSlipHtml(s, s.returns.find((r) => r.id === num(btn.dataset.rid))), 'receipt');
      if (act === 'iret') { close(); return returnItemsDialog(s, done); }
      if (act === 'ret') {
        modal({
          title: 'Return full bill',
          body: `<p>Return <b>all remaining items</b> of ${esc(s.invoice_no)}? Stock will be added back${s.sale_type === 'credit' ? ' and the amount deducted from khata' : ''}.</p>
            <p class="muted small">To return only 1–2 items, use "↩ Item return".</p>
            <label class="field"><span>Reason</span><input name="reason"></label>`,
          buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Return full bill', cls: 'danger', act: 'ok' }],
          onAction: async (_a, el2, close2) => {
            const res = await api.svc('returnSale', { id: s.id, user_id: App.user.id, reason: formData(el2).reason });
            toast(`Bill returned — ${money(res.ret.amount)}`, 'ok'); close2(); close();
            if (await confirmBox('Return slip', 'Print the return slip?', 'Print')) await doPrint(returnSlipHtml(res.sale, res.ret), 'receipt');
            done && done();
          },
        });
      }
    },
  });
}

/* ---------- Deliveries ---------- */
const DSTAT = ['Pending', 'Packed', 'Out for delivery', 'Delivered', 'Cancelled'];
Pages.deliveries = async (el) => {
  el.innerHTML = `<div class="page-head"><div><h1>Deliveries</h1><p>WhatsApp / phone orders and home delivery tracking.</p></div><span class="spacer"></span>
    <button class="btn primary" data-act="new">+ New delivery order</button></div>
    <div class="card"><div class="row wrap" style="margin-bottom:12px"><div class="seg" id="dfilter">
      ${['Active', ...DSTAT].map((s, i) => `<button data-f="${s}" class="${i === 0 ? 'on' : ''}">${s}</button>`).join('')}</div>
      <span class="spacer"></span><input type="date" id="dd" value="" style="width:170px" title="Date filter (optional)"></div>
    <div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Time</th><th>Customer</th><th>Address</th><th>Source</th><th class="right">Total</th><th>Payment</th><th>Rider</th><th>Status</th><th></th></tr></thead><tbody id="drows"></tbody></table></div></div>`;
  let f = 'Active';
  const load = async () => {
    const rows = await api.all(`SELECT s.*, c.name cname, c.phone cphone FROM sales s LEFT JOIN customers c ON c.id=s.customer_id
      WHERE s.is_delivery=1 AND s.status='completed' ${f === 'Active' ? "AND s.delivery_status NOT IN ('Delivered','Cancelled')" : 'AND s.delivery_status=?'}
      ${$('#dd').value ? `AND date(s.created_at)='${$('#dd').value}'` : ''} ORDER BY s.id DESC LIMIT 500`, f === 'Active' ? [] : [f]);
    $('#drows').innerHTML = rows.map((s) => `<tr><td><b>${esc(s.invoice_no)}</b></td><td class="small">${dt(s.created_at)}</td>
      <td>${esc(s.cname || s.delivery_name || '')}<div class="small muted">${esc(s.cphone || s.delivery_phone || '')}</div></td>
      <td class="small" style="max-width:220px">${esc(s.delivery_address)}</td><td><span class="badge">${esc(s.order_source)}</span></td>
      <td class="right num"><b>${fmt(s.total)}</b><div class="small muted">incl. ${fmt(s.delivery_charges)} delivery</div></td>
      <td><span class="badge ${s.sale_type === 'credit' ? 'amber' : 'blue'}">${s.sale_type === 'credit' ? 'Khata' : s.paid >= s.total ? 'Paid' : 'Cash on delivery'}</span></td>
      <td><input class="mini" style="width:110px;text-align:left" data-rider="${s.id}" value="${esc(s.rider || '')}" placeholder="rider"></td>
      <td><select data-st="${s.id}" style="width:150px">${DSTAT.map((x) => `<option ${x === s.delivery_status ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td class="right"><button class="btn sm" data-print="${s.id}">Print</button></td></tr>`).join('') || '<tr><td colspan="10" class="empty">No deliveries</td></tr>';
  };
  on(el, 'click', '#dfilter [data-f]', (_e, t) => { f = t.dataset.f; $$('#dfilter button').forEach((b) => b.classList.toggle('on', b === t)); load(); });
  $('#dd').onchange = load;
  on(el, 'change', '[data-st]', async (_e, t) => {
    await api.svc('updateDelivery', { id: num(t.dataset.st), status: t.value, rider: $(`[data-rider="${t.dataset.st}"]`).value, user_id: App.user.id });
    toast('Status: ' + t.value, 'ok'); load();
  });
  on(el, 'change', '[data-rider]', async (_e, t) => {
    await api.run('UPDATE sales SET rider=? WHERE id=?', [t.value, num(t.dataset.rider)]); toast('Rider save', 'ok');
  });
  on(el, 'click', '[data-print]', async (_e, t) => printReceipt(await api.svc('getSale', { id: num(t.dataset.print) })));
  on(el, 'click', '[data-act=new]', () => { Cart.delivery = true; Cart.source = 'whatsapp'; applyDeliveryDefaults(); go('pos'); });
  load();
};

/* ---------- Shifts ---------- */
Pages.shifts = async (el) => {
  const s = App.shift = await api.svc('currentShift');
  renderTopbar();
  const t = s ? await api.svc('shiftSummary', { shift_id: s.id }) : null;
  const names = (App.settings.shift_names || 'Morning,Evening').split(',').map((x) => x.trim()).filter(Boolean);
  const hist = await api.all(`SELECT s.*, u.name user_name, (SELECT coalesce(sum(total-ret_amount),0) FROM sales WHERE shift_id=s.id AND status='completed') total,
    (SELECT count(*) FROM sales WHERE shift_id=s.id AND status='completed') cnt FROM shifts s LEFT JOIN users u ON u.id=s.user_id
    ${isManager() ? '' : 'WHERE s.user_id=' + App.user.id} ORDER BY s.id DESC LIMIT 100`);
  const mine = s && (s.user_id === App.user.id || isManager());
  el.innerHTML = `<div class="page-head"><div><h1>Shifts & Cash Register</h1><p>Each cashier opens/closes their own shift — their name prints on the receipt.</p></div></div>
  <div class="grid g2">
    <div class="card col">
      ${s ? `<div class="row"><h3>Current shift: ${esc(s.name || '')} #${s.id}</h3><span class="spacer"></span><span class="badge green">OPEN</span></div>
        <div class="muted">Cashier <b>${esc(s.user_name)}</b> · opened ${dt(s.opened_at)}</div>
        <div class="grid g2">
          <div class="stat"><label>Bills / Sale</label><b>${t.sales.cnt} · ${fmt(t.sales.total)}</b></div>
          <div class="stat info"><label>Cash sale</label><b>${fmt(t.sales.cash_sales)}</b></div>
          <div class="stat warn"><label>Credit sale</label><b>${fmt(t.sales.credit_sales)}</b></div>
          <div class="stat"><label>Khata collected (cash)</label><b>${fmt(t.credit_received.cash)}</b></div>
          <div class="stat danger"><label>Expenses</label><b>${fmt(t.expenses)}</b></div>
          <div class="stat danger"><label>Return refunds (cash)</label><b>${fmt(t.returns)}</b></div>
          <div class="stat"><label>Expected cash in drawer</label><b>${fmt(t.expected_cash)}</b></div></div>
        ${mine ? `<div class="row"><label class="field grow"><span>Counted cash (count the drawer and enter)</span><input id="ccash" value=""></label></div>
          <label class="field"><span>Notes</span><input id="cnote"></label>
          <div class="row"><button class="btn" data-act="xprint">Print X-report</button><span class="spacer"></span><button class="btn danger" data-act="close">Close shift</button></div>`
          : `<div class="alert amber">This shift belongs to ${esc(s.user_name)}. Once they close it, you can open your own shift.</div>`}`
      : `<h3>Open shift</h3><div class="muted">Login: <b>${esc(App.user.name)}</b></div>
        <label class="field"><span>Shift</span><select id="sname">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
        <label class="field"><span>Opening cash (in drawer)</span><input id="ocash" value="0"></label>
        <button class="btn primary lg" data-act="open">Open shift</button>`}
    </div>
    <div class="card"><h3 style="margin-bottom:10px">Shift history</h3><div class="table-wrap" style="max-height:520px"><table>
      <tr><th>#</th><th>Shift</th><th>Cashier</th><th>Opened</th><th>Closed</th><th class="right">Sale</th><th class="right">Diff</th><th></th></tr>
      ${hist.map((h) => `<tr><td>${h.id}</td><td>${esc(h.name || '')}</td><td>${esc(h.user_name)}</td><td class="small">${dt(h.opened_at)}</td><td class="small">${dt(h.closed_at) || '<span class="badge green">open</span>'}</td>
        <td class="right num">${fmt(h.total)}</td><td class="right num ${h.difference < 0 ? 'ledger-pos' : ''}">${h.difference != null ? fmt(h.difference) : ''}</td>
        <td><button class="btn sm" data-rep="${h.id}">Report</button></td></tr>`).join('')}</table></div></div>
  </div>`;
  on(el, 'click', '[data-act=open]', async () => {
    await safe(() => api.svc('openShift', { user_id: App.user.id, name: $('#sname').value, opening_cash: num($('#ocash').value) }));
    toast('Shift opened', 'ok'); await refreshShift(); go('pos');
  });
  on(el, 'click', '[data-act=xprint]', () => doPrint(shiftReportHtml(t), 'receipt'));
  on(el, 'click', '[data-act=close]', async () => {
    if ($('#ccash').value === '') return toast('Enter the counted cash', 'err');
    const cc = num($('#ccash').value);
    const diff = r2(cc - t.expected_cash);
    if (!(await confirmBox('Close shift', `Expected: <b>${fmt(t.expected_cash)}</b><br>Counted: <b>${fmt(cc)}</b><br>Difference: <b style="color:${diff < 0 ? 'var(--danger)' : 'inherit'}">${fmt(diff)}</b>`, 'Close shift', 'danger'))) return;
    const res = await safe(() => api.svc('closeShift', { shift_id: s.id, closing_cash: cc, notes: $('#cnote').value, user_id: App.user.id }));
    doPrint(shiftReportHtml(res), 'receipt');
    toast('Shift closed', 'ok'); await refreshShift(); go('shifts');
  });
  on(el, 'click', '[data-rep]', async (_e, b) => {
    const r = await api.svc('shiftSummary', { shift_id: num(b.dataset.rep) });
    modal({ title: `Shift #${r.shift.id} report`, body: shiftReportHtml(r).replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, '').replace(/class="r"/, 'style="max-width:340px;margin:auto"'),
      buttons: [{ label: 'Print', cls: 'primary', act: 'p' }], onAction: () => doPrint(shiftReportHtml(r), 'receipt') });
  });
};
