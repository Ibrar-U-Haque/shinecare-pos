/* Owner dashboard */
Pages.dashboard = async (el) => {
  const d = await api.svc('dashboard');
  const rc = await api.svc('recoveryStatus');
  const max = Math.max(1, ...d.last7.map((x) => x.total));
  el.innerHTML = `
  <div class="page-head"><div><h1>Today's Summary</h1><p>${new Date().toDateString()} — owner view of sales, shifts, khata and stock</p></div>
    <span class="spacer"></span><button class="btn primary" data-go="pos">+ New Sale</button></div>
  ${rc.owner && !rc.has ? `<div class="alert amber rc-nag"><span>🔐 <b>No recovery code yet.</b> If you forget your owner password you will be locked out. Create a recovery code and keep it safe.</span>
    <button class="btn sm warn" data-act="mkrc">Create recovery code</button></div>` : ''}
  <div class="grid g4">
    <div class="stat"><label>Today's sale (${d.sales.cnt} bills)</label><b>${money(d.sales.total)}</b></div>
    <div class="stat info"><label>Cash sale</label><b>${money(d.sales.cash)}</b></div>
    <div class="stat warn"><label>Credit sale</label><b>${money(d.sales.credit)}</b></div>
    <div class="stat"><label>Gross profit (est.)</label><b>${money(d.sales.profit)}</b></div>
    <div class="stat info"><label>Khata received today</label><b>${money(d.received)}</b></div>
    <div class="stat danger"><label>Expenses today</label><b>${money(d.expenses)}</b></div>
    <div class="stat warn"><label>Total credit outstanding</label><b>${money(d.outstanding)}</b></div>
    <div class="stat ${d.pendingDel ? 'danger' : ''}" data-go="deliveries" style="cursor:pointer"><label>Pending deliveries</label><b>${d.pendingDel}</b></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><div class="card-head"><h3>Shift-wise sale (today)</h3></div>
      ${d.shifts.length ? `<table><tr><th>Shift</th><th>Cashier</th><th>Time</th><th class="right">Bills</th><th class="right">Sale</th><th></th></tr>
      ${d.shifts.map((s) => `<tr><td>#${s.id} ${esc(s.name || '')}</td><td>${esc(s.user_name)}</td><td class="small">${s.opened_at.slice(11, 16)} – ${s.closed_at ? s.closed_at.slice(11, 16) : 'now'}</td>
        <td class="right">${s.cnt}</td><td class="right num">${fmt(s.total)}</td><td><span class="badge ${s.status === 'open' ? 'green' : ''}">${s.status}</span></td></tr>`).join('')}</table>`
        : '<div class="empty">No shift opened today</div>'}
    </div>
    <div class="card"><div class="card-head"><h3>Last 7 days</h3></div>
      <div class="bars">${d.last7.map((x) => `<div class="bar" title="${fmt(x.total)}"><span class="num">${Math.round(x.total / 1000)}k</span><div style="height:${(x.total / max) * 120}px"></div><span>${x.d.slice(5)}</span></div>`).join('') || '<div class="empty grow">No data yet</div>'}</div>
    </div>
    <div class="card"><div class="card-head"><h3>⚠ Credit limit alerts</h3><span class="spacer"></span><button class="btn sm" data-go="customers">Khata</button></div>
      ${d.overLimit.length ? `<table><tr><th>Customer</th><th>Phone</th><th class="right">Balance</th><th class="right">Limit</th></tr>
      ${d.overLimit.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td class="right ledger-pos">${fmt(c.balance)}</td><td class="right">${fmt(c.credit_limit)}</td></tr>`).join('')}</table>`
        : '<div class="empty">No customer is near their limit</div>'}
    </div>
    <div class="card"><div class="card-head"><h3>Low stock</h3><span class="spacer"></span><button class="btn sm" data-go="inventory">Inventory</button></div>
      ${d.lowStock.length ? `<table><tr><th>Product</th><th class="right">Stock</th><th class="right">Min</th></tr>
      ${d.lowStock.map((p) => `<tr><td>${esc(p.name)}</td><td class="right"><span class="badge red">${p.stock}</span></td><td class="right">${p.min_stock}</td></tr>`).join('')}</table>`
        : '<div class="empty">All stock levels are fine</div>'}
    </div>
    <div class="card"><div class="card-head"><h3>Top selling today</h3></div>
      ${d.top.length ? `<table>${d.top.map((t) => `<tr><td>${esc(t.name)}</td><td class="right">${t.qty}</td><td class="right num">${fmt(t.total)}</td></tr>`).join('')}</table>` : '<div class="empty">No sales yet</div>'}
    </div>
  </div>`;
  on(el, 'click', '[data-go]', (_e, t) => go(t.dataset.go));
  on(el, 'click', '[data-act=mkrc]', () => makeRecoveryCode(false));
};
