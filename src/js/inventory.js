/* Inventory, Purchases & Suppliers, Expenses */
Pages.inventory = async (el) => {
  el.innerHTML = `<div class="page-head"><div><h1>Inventory</h1><p>Stock levels, adjustments (damage/expiry/count) and stock movement history.</p></div></div>
    <div id="isum" class="grid g4" style="margin-bottom:14px"></div>
    <div class="grid" style="grid-template-columns:1.4fr 1fr">
      <div class="card"><div class="row" style="margin-bottom:10px"><input id="is" placeholder="Search…" style="max-width:300px"><label class="check small"><input type="checkbox" id="ilow"> Low stock only</label></div>
        <div class="table-wrap" style="max-height:560px"><table><thead><tr><th>Product</th><th class="right">Stock</th><th class="right">Min</th><th class="right">Stock value</th><th></th></tr></thead><tbody id="irows"></tbody></table></div></div>
      <div class="card"><h3 style="margin-bottom:10px">Recent stock movements</h3><div class="table-wrap" style="max-height:560px"><table id="moves"></table></div></div>
    </div>`;
  const s = await api.get('SELECT count(*) n, coalesce(sum(stock*cost),0) cv, coalesce(sum(stock*price),0) sv, count(CASE WHEN stock<=min_stock THEN 1 END) low FROM products WHERE active=1');
  $('#isum').innerHTML = `<div class="stat"><label>Active products</label><b>${s.n}</b></div><div class="stat info"><label>Stock value (cost)</label><b>${money(s.cv)}</b></div>
    <div class="stat"><label>Stock value (sale)</label><b>${money(s.sv)}</b></div><div class="stat danger"><label>Low stock items</label><b>${s.low}</b></div>`;
  let rows = [];
  const load = async () => {
    const q = `%${$('#is').value}%`;
    rows = await api.all(`SELECT * FROM products WHERE active=1 AND (name LIKE ? OR barcode LIKE ?) ${$('#ilow').checked ? 'AND stock<=min_stock' : ''} ORDER BY stock<=min_stock DESC, name`, [q, q]);
    $('#irows').innerHTML = rows.map((p) => `<tr><td>${esc(p.name)}</td><td class="right"><span class="badge ${p.stock <= p.min_stock ? 'red' : 'green'}">${p.stock}</span></td>
      <td class="right">${p.min_stock}</td><td class="right num">${fmt(p.stock * p.cost)}</td><td class="right"><button class="btn sm" data-adj="${p.id}">Adjust</button></td></tr>`).join('');
  };
  const mv = await api.all(`SELECT m.*, p.name, u.name uname FROM stock_moves m LEFT JOIN products p ON p.id=m.product_id LEFT JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 150`);
  $('#moves').innerHTML = `<tr><th>Date</th><th>Product</th><th>Type</th><th class="right">Qty</th><th>Ref</th></tr>` + mv.map((m) => `<tr><td class="small">${dt(m.created_at)}</td><td class="small">${esc(m.name)}</td>
    <td><span class="badge ${m.qty > 0 ? 'green' : 'red'}">${esc(m.type)}</span></td><td class="right">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="small">${esc(m.ref)} ${esc(m.note || '')}</td></tr>`).join('');
  $('#is').oninput = load; $('#ilow').onchange = load;
  on(el, 'click', '[data-adj]', (_e, t) => {
    const p = rows.find((r) => r.id == t.dataset.adj);
    modal({
      title: `Stock adjust — ${esc(p.name)}`,
      body: `<div class="col"><div class="muted">Current stock: <b>${p.stock}</b></div>
        <label class="field"><span>Type</span><select name="mode"><option value="add">Add (+) / Remove (−) quantity</option><option value="set">Set exact count (physical count)</option></select></label>
        <label class="field"><span>Quantity (use minus to remove, e.g. -2)</span><input name="qty"></label>
        <label class="field"><span>Reason</span><select name="note"><option>Physical count</option><option>Damaged</option><option>Expired</option><option>Opening stock</option><option>Other</option></select></label></div>`,
      buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Save', cls: 'primary', act: 'save' }],
      onAction: async (_a, m, close) => {
        const f = formData(m);
        if (f.qty === '') throw new Error('Enter a quantity');
        await api.svc('adjustStock', { product_id: p.id, qty: num(f.qty), mode: f.mode, note: f.note, user_id: App.user.id });
        toast('Stock update', 'ok'); close(); go('inventory');
      },
    });
  });
  load();
};

let purTab = 'new';
Pages.purchases = async (el, arg) => {
  if (arg) purTab = arg;
  const sups = await api.all('SELECT * FROM suppliers ORDER BY name');
  el.innerHTML = `<div class="page-head"><div><h1>Purchases & Suppliers</h1><p>Buying stock increases quantity and updates cost automatically.</p></div></div>
    <div class="tabs">${[['new', 'New purchase'], ['list', 'Purchase history'], ['suppliers', 'Suppliers']].map(([k, l]) => `<button class="tab ${purTab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div><div id="pb"></div>`;
  on(el, 'click', '[data-tab]', (_e, t) => go('purchases', t.dataset.tab));
  const b = $('#pb');
  if (purTab === 'suppliers') {
    b.innerHTML = `<div class="card" style="max-width:900px"><div class="row" style="margin-bottom:10px"><span class="spacer"></span><button class="btn primary" data-act="add">+ Supplier</button></div>
      <table><tr><th>Name</th><th>Phone</th><th>Address</th><th class="right">Payable</th><th></th></tr>${sups.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.phone)}</td><td>${esc(s.address)}</td>
      <td class="right num">${fmt(s.balance)}</td><td class="right"><button class="btn sm" data-edit="${s.id}">Edit</button> <button class="btn sm" data-paysup="${s.id}" ${s.balance > 0 ? '' : 'disabled'}>Pay</button></td></tr>`).join('')}</table></div>`;
    const dlg = (s = {}) => modal({
      title: s.id ? 'Edit supplier' : 'New supplier',
      body: `<div class="col"><label class="field"><span>Name</span><input name="name" value="${esc(s.name || '')}"></label><label class="field"><span>Phone</span><input name="phone" value="${esc(s.phone || '')}"></label>
        <label class="field"><span>Address</span><input name="address" value="${esc(s.address || '')}"></label></div>`,
      buttons: [{ label: 'Save', cls: 'primary', act: 'save' }],
      onAction: async (_a, m, close) => {
        const f = formData(m); if (!f.name.trim()) throw new Error('Enter a name');
        if (s.id) await api.run('UPDATE suppliers SET name=?,phone=?,address=? WHERE id=?', [f.name, f.phone, f.address, s.id]);
        else await api.run("INSERT INTO suppliers(name,phone,address,created_at) VALUES(?,?,?,datetime('now','localtime'))", [f.name, f.phone, f.address]);
        close(); go('purchases', 'suppliers');
      },
    });
    on(b, 'click', '[data-act=add]', () => dlg());
    on(b, 'click', '[data-edit]', (_e, t) => dlg(sups.find((s) => s.id == t.dataset.edit)));
    on(b, 'click', '[data-paysup]', (_e, t) => {
      const s = sups.find((x) => x.id == t.dataset.paysup);
      modal({ title: `Pay ${esc(s.name)}`, body: `<div class="col"><div>Payable: <b>${money(s.balance)}</b></div><label class="field"><span>Amount</span><input name="amt" value="${s.balance}"></label></div>`,
        buttons: [{ label: 'Pay', cls: 'primary', act: 'ok' }],
        onAction: async (_a, m, close) => {
          const a = num(formData(m).amt);
          await api.svc('paySupplier', { supplier_id: s.id, amount: a, user_id: App.user.id });
          close(); go('purchases', 'suppliers');
        } });
    });
    return;
  }
  if (purTab === 'list') {
    const list = await api.all('SELECT p.*, s.name sname, u.name uname FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 300');
    b.innerHTML = `<div class="card"><table><tr><th>#</th><th>Date</th><th>Supplier</th><th>Ref</th><th class="right">Total</th><th class="right">Paid</th><th>By</th><th></th></tr>
      ${list.map((p) => `<tr><td>PUR-${p.id}</td><td>${dt(p.created_at)}</td><td>${esc(p.sname || '')}</td><td>${esc(p.ref)}</td><td class="right num">${fmt(p.total)}</td><td class="right num">${fmt(p.paid)}</td><td>${esc(p.uname)}</td>
      <td><button class="btn sm" data-v="${p.id}">Items</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">No purchases</td></tr>'}</table></div>`;
    on(b, 'click', '[data-v]', async (_e, t) => {
      const it = await api.all('SELECT * FROM purchase_items WHERE purchase_id=?', [t.dataset.v]);
      modal({ title: 'PUR-' + t.dataset.v, body: `<table><tr><th>Item</th><th class="right">Qty</th><th class="right">Cost</th><th class="right">Total</th></tr>${it.map((i) => `<tr><td>${esc(i.name)}</td><td class="right">${i.qty}</td><td class="right">${fmt(i.cost)}</td><td class="right">${fmt(i.total)}</td></tr>`).join('')}</table>` });
    });
    return;
  }
  // new purchase
  const prods = await api.all('SELECT id,name,barcode,cost,stock FROM products WHERE active=1 ORDER BY name');
  const items = [];
  b.innerHTML = `<div class="card col">
    <div class="row wrap"><label class="field"><span>Supplier</span><select id="psup" style="width:240px">${options(sups, '', { blank: '—' })}</select></label>
      <label class="field"><span>Bill / ref no.</span><input id="pref" style="width:180px"></label>
      <label class="field grow rel"><span>Add product (scan / search)</span><input id="padd" placeholder="Barcode or name…"><div id="psug" class="suggest" hidden></div></label></div>
    <table><thead><tr><th>Product</th><th class="right">Current stock</th><th class="right">Qty</th><th class="right">Cost / unit</th><th class="right">Total</th><th></th></tr></thead><tbody id="pitems"></tbody></table>
    <div class="row"><span class="spacer"></span><label class="field"><span>Paid now</span><input id="ppaid" value="0" style="width:160px"></label>
      <div class="grand" style="min-width:280px"><span>Total</span><b id="ptot">0.00</b></div></div>
    <div class="row"><span class="spacer"></span><button class="btn primary lg" data-act="savep">Save purchase & update stock</button></div></div>`;
  const draw = () => {
    $('#pitems').innerHTML = items.map((i, n) => `<tr data-n="${n}"><td>${esc(i.name)}</td><td class="right">${i.stock}</td><td class="right"><input class="mini" data-k="qty" value="${i.qty}"></td>
      <td class="right"><input class="mini" data-k="cost" value="${i.cost}"></td><td class="right num">${fmt(i.qty * i.cost)}</td><td><button class="x" data-rm>✕</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Add products</td></tr>';
    $('#ptot').textContent = fmt(items.reduce((a, i) => a + i.qty * i.cost, 0));
  };
  const add = (p) => { const ex = items.find((i) => i.product_id === p.id); if (ex) ex.qty++; else items.push({ product_id: p.id, name: p.name, stock: p.stock, qty: 1, cost: p.cost }); $('#padd').value = ''; $('#psug').hidden = true; draw(); };
  $('#padd').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase(); if (!q) { $('#psug').hidden = true; return; }
    const m = prods.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q)).slice(0, 10);
    $('#psug').innerHTML = m.map((p) => `<div data-pp="${p.id}"><b class="grow">${esc(p.name)}</b><span class="muted">${fmt(p.cost)}</span></div>`).join(''); $('#psug').hidden = !m.length;
  });
  $('#padd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const p = prods.find((x) => x.barcode === e.target.value.trim()); if (p) add(p); else { const f = $('#psug [data-pp]'); if (f) f.click(); } } });
  on(b, 'click', '[data-pp]', (_e, t) => add(prods.find((p) => p.id == t.dataset.pp)));
  on(b, 'change', '[data-k]', (_e, t) => { items[t.closest('tr').dataset.n][t.dataset.k] = num(t.value); draw(); });
  on(b, 'click', '[data-rm]', (_e, t) => { items.splice(t.closest('tr').dataset.n, 1); draw(); });
  on(b, 'click', '[data-act=savep]', async () => {
    const r = await safe(() => api.svc('createPurchase', { supplier_id: $('#psup').value || null, ref: $('#pref').value, items, paid: num($('#ppaid').value), user_id: App.user.id }));
    toast(`Purchase PUR-${r.id} saved — stock updated`, 'ok'); go('purchases', 'list');
  });
  draw();
};

Pages.expenses = async (el) => {
  const cats = ['Rent', 'Electricity', 'Salary', 'Delivery / Fuel', 'Tea / Food', 'Maintenance', 'Other'];
  el.innerHTML = `<div class="page-head"><div><h1>Expenses</h1><p>Daily shop expenses — deducted from the shift's cash.</p></div></div>
    <div class="grid" style="grid-template-columns:360px 1fr">
      <div class="card col"><h3>Add expense</h3>
        <label class="field"><span>Category</span><select id="ec">${cats.map((c) => `<option>${c}</option>`).join('')}</select></label>
        <label class="field"><span>Amount</span><input id="ea"></label><label class="field"><span>Note</span><input id="en"></label>
        <button class="btn primary" data-act="add">Save expense</button></div>
      <div class="card"><div class="row" style="margin-bottom:10px"><input type="date" id="ef" value="${today().slice(0, 8)}01" style="width:170px"><input type="date" id="et" value="${today()}" style="width:170px"><span class="spacer"></span><b id="etot"></b></div>
        <table id="erows"></table></div></div>`;
  const load = async () => {
    const rows = await api.all('SELECT e.*, u.name uname FROM expenses e LEFT JOIN users u ON u.id=e.user_id WHERE date(e.created_at) BETWEEN ? AND ? AND amount>0 ORDER BY e.id DESC', [$('#ef').value, $('#et').value]);
    $('#etot').textContent = 'Total: ' + money(rows.reduce((a, r) => a + r.amount, 0));
    $('#erows').innerHTML = `<tr><th>Date</th><th>Category</th><th>Note</th><th>By</th><th class="right">Amount</th><th></th></tr>` + rows.map((r) => `<tr><td class="small">${dt(r.created_at)}</td><td>${esc(r.category)}</td><td>${esc(r.note)}</td><td>${esc(r.uname)}</td>
      <td class="right num">${fmt(r.amount)}</td><td>${isManager() ? `<button class="x" data-del="${r.id}">✕</button>` : ''}</td></tr>`).join('');
  };
  $('#ef').onchange = load; $('#et').onchange = load;
  on(el, 'click', '[data-act=add]', async () => {
    if (num($('#ea').value) <= 0) return toast('Enter an amount', 'err');
    await api.svc('addExpense', { category: $('#ec').value, amount: num($('#ea').value), note: $('#en').value, user_id: App.user.id });
    $('#ea').value = ''; $('#en').value = ''; toast('Expense save', 'ok'); load();
  });
  on(el, 'click', '[data-del]', async (_e, t) => { if (await confirmBox('Delete', 'Delete this expense?')) { await api.run('DELETE FROM expenses WHERE id=?', [t.dataset.del]); load(); } });
  load();
};
