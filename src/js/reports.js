/* Reports (owner/manager) */
let repType = 'daily', repFrom = null, repTo = null;
const REPORTS = [
  ['daily', 'Daily sales'], ['shift', 'Shift / Cashier'], ['product', 'Product-wise'], ['category', 'Category-wise'],
  ['pl', 'Profit & Loss'], ['credit', 'Credit (Khata)'], ['delivery', 'Deliveries'], ['stock', 'Stock'], ['audit', 'Audit log'],
];

Pages.reports = async (el, arg) => {
  if (arg) repType = arg;
  repFrom = repFrom || today().slice(0, 8) + '01';
  repTo = repTo || today();
  el.innerHTML = `<div class="page-head"><div><h1>Reports</h1><p>Complete store accounts — select a date range.</p></div></div>
    <div class="tabs">${REPORTS.map(([k, l]) => `<button class="tab ${repType === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div class="card"><div class="row wrap" style="margin-bottom:14px">
      <label class="field"><span>From</span><input type="date" id="rf" value="${repFrom}"></label><label class="field"><span>To</span><input type="date" id="rt" value="${repTo}"></label>
      <div class="row" style="align-self:flex-end">${[['Today', 0], ['Yesterday', 1], ['7 days', 6], ['This month', 'm']].map(([l, v]) => `<button class="btn sm" data-q="${v}">${l}</button>`).join('')}</div>
      <span class="spacer"></span><button class="btn" data-act="csv">Export CSV</button><button class="btn" data-act="print">Print (A4)</button></div>
    <div id="rsum" class="grid g4" style="margin-bottom:14px"></div><div class="table-wrap" id="rbody"></div></div>`;
  on(el, 'click', '[data-tab]', (_e, t) => go('reports', t.dataset.tab));
  on(el, 'click', '[data-q]', (_e, t) => {
    const v = t.dataset.q, d = new Date();
    if (v === 'm') { repFrom = today().slice(0, 8) + '01'; repTo = today(); }
    else { const f = new Date(d - num(v) * 864e5); const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; repFrom = iso(f); repTo = v === '1' ? iso(f) : iso(d); }
    go('reports');
  });
  $('#rf').onchange = (e) => { repFrom = e.target.value; go('reports'); };
  $('#rt').onchange = (e) => { repTo = e.target.value; go('reports'); };
  const R = await buildReport(repType, repFrom, repTo);
  $('#rsum').innerHTML = (R.stats || []).map(([l, v, c]) => `<div class="stat ${c || ''}"><label>${l}</label><b>${v}</b></div>`).join('');
  $('#rbody').innerHTML = `<table><tr>${R.cols.map((c) => `<th class="${c[2] ? 'right' : ''}">${c[1]}</th>`).join('')}</tr>
    ${R.rows.map((r) => `<tr>${R.cols.map((c) => `<td class="${c[2] ? 'right num' : ''}">${c[2] === 'm' ? fmt(r[c[0]]) : esc(r[c[0]] ?? '')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${R.cols.length}" class="empty">No data in this range</td></tr>`}</table>`;
  on(el, 'click', '[data-act=csv]', () => api.exportCsv(`${repType}-${repFrom}-to-${repTo}.csv`, toCsv(R.rows, R.cols)));
  on(el, 'click', '[data-act=print]', () => doPrint(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:12mm} body{font-family:Arial;font-size:11px}
    table{width:100%;border-collapse:collapse} th,td{border-bottom:1px solid #ccc;padding:4px;text-align:left} .r{text-align:right} h1{font-size:18px;margin:0}</style></head><body>
    <h1>${esc(App.settings.store_name)}</h1><div>${esc(REPORTS.find((r) => r[0] === repType)[1])} report · ${repFrom} to ${repTo}</div>
    <p>${(R.stats || []).map(([l, v]) => `<b>${l}:</b> ${v}`).join(' &nbsp; | &nbsp; ')}</p>
    <table><tr>${R.cols.map((c) => `<th class="${c[2] ? 'r' : ''}">${c[1]}</th>`).join('')}</tr>${R.rows.map((r) => `<tr>${R.cols.map((c) => `<td class="${c[2] ? 'r' : ''}">${c[2] === 'm' ? fmt(r[c[0]]) : esc(r[c[0]] ?? '')}</td>`).join('')}</tr>`).join('')}</table>
    <p style="color:#777">Printed by ${esc(App.user.name)} on ${new Date().toLocaleString()}</p></body></html>`, 'a4'));
};

async function buildReport(type, f, t) {
  const P = [f, t];
  const W = "status='completed' AND date(created_at) BETWEEN ? AND ?";
  if (type === 'daily') {
    const rows = await api.all(`SELECT date(created_at) day, count(*) bills, sum(CASE WHEN sale_type='cash' THEN total-ret_amount ELSE 0 END) cash, sum(CASE WHEN sale_type='credit' THEN total-ret_amount ELSE 0 END) credit,
      sum(discount+item_discount) disc, sum(delivery_charges) delivery, sum(ret_amount) returns, sum(total-ret_amount) total, sum(total-ret_amount-(cost_total-ret_cost)-delivery_charges) profit FROM sales WHERE ${W} GROUP BY day ORDER BY day DESC`, P);
    const s = (k) => rows.reduce((a, r) => a + r[k], 0);
    return { stats: [['Total sale', money(s('total'))], ['Cash', money(s('cash')), 'info'], ['Credit', money(s('credit')), 'warn'], ['Gross profit', money(s('profit'))]],
      cols: [['day', 'Date'], ['bills', 'Bills', 1], ['cash', 'Cash', 'm'], ['credit', 'Credit', 'm'], ['disc', 'Discount', 'm'], ['delivery', 'Delivery', 'm'], ['returns', 'Item returns', 'm'], ['total', 'Net total', 'm'], ['profit', 'Profit', 'm']], rows };
  }
  if (type === 'shift') {
    const rows = await api.all(`SELECT sh.id, sh.name shift, u.name cashier, sh.opened_at, coalesce(sh.closed_at,'open') closed_at,
      (SELECT count(*) FROM sales WHERE shift_id=sh.id AND status='completed') bills,
      (SELECT coalesce(sum(total-ret_amount),0) FROM sales WHERE shift_id=sh.id AND status='completed' AND sale_type='cash') cash,
      (SELECT coalesce(sum(total-ret_amount),0) FROM sales WHERE shift_id=sh.id AND status='completed' AND sale_type='credit') credit,
      (SELECT coalesce(sum(total-ret_amount),0) FROM sales WHERE shift_id=sh.id AND status='completed') total,
      sh.opening_cash, sh.expected_cash, sh.closing_cash, sh.difference
      FROM shifts sh LEFT JOIN users u ON u.id=sh.user_id WHERE date(sh.opened_at) BETWEEN ? AND ? ORDER BY sh.id DESC`, P);
    const byUser = {};
    rows.forEach((r) => { byUser[r.cashier] = (byUser[r.cashier] || 0) + r.total; });
    return { stats: Object.entries(byUser).slice(0, 4).map(([k, v]) => [k, money(v)]),
      cols: [['id', '#'], ['shift', 'Shift'], ['cashier', 'Cashier'], ['opened_at', 'Opened'], ['closed_at', 'Closed'], ['bills', 'Bills', 1], ['cash', 'Cash', 'm'], ['credit', 'Credit', 'm'], ['total', 'Total', 'm'], ['expected_cash', 'Expected', 'm'], ['closing_cash', 'Counted', 'm'], ['difference', 'Diff', 'm']], rows };
  }
  if (type === 'product' || type === 'category') {
    const g = type === 'product' ? 'si.product_id' : 'p.category_id';
    const rows = await api.all(`SELECT ${type === 'product' ? 'si.name' : "coalesce(c.name,'—')"} name, sum(si.qty-si.returned_qty) qty, sum(si.total-si.returned_amount) sales, sum((si.qty-si.returned_qty)*si.cost) cost, sum(si.total-si.returned_amount - (si.qty-si.returned_qty)*si.cost) profit
      FROM sale_items si JOIN sales s ON s.id=si.sale_id LEFT JOIN products p ON p.id=si.product_id LEFT JOIN categories c ON c.id=p.category_id
      WHERE s.status='completed' AND date(s.created_at) BETWEEN ? AND ? GROUP BY ${g} ORDER BY sales DESC`, P);
    return { stats: [['Items', rows.length], ['Qty sold', rows.reduce((a, r) => a + r.qty, 0)], ['Sales', money(rows.reduce((a, r) => a + r.sales, 0))], ['Profit', money(rows.reduce((a, r) => a + r.profit, 0))]],
      cols: [['name', type === 'product' ? 'Product' : 'Category'], ['qty', 'Qty', 1], ['sales', 'Sales', 'm'], ['cost', 'Cost', 'm'], ['profit', 'Profit', 'm']], rows };
  }
  if (type === 'pl') {
    const s = await api.get(`SELECT coalesce(sum(total),0) total, coalesce(sum(cost_total),0) cost, coalesce(sum(delivery_charges),0) del, coalesce(sum(discount+item_discount),0) disc, coalesce(sum(tax),0) tax FROM sales WHERE ${W}`, P);
    const ex = await api.all('SELECT category, sum(amount) amount FROM expenses WHERE amount>0 AND date(created_at) BETWEEN ? AND ? GROUP BY category', P);
    const exT = ex.reduce((a, r) => a + r.amount, 0);
    const gross = s.total - s.tax - s.cost;
    const rows = [{ k: 'Sales (incl. delivery)', v: s.total }, { k: 'Less: tax collected', v: -s.tax }, { k: 'Less: cost of goods sold', v: -s.cost }, { k: 'Gross profit', v: gross },
      ...ex.map((e) => ({ k: 'Expense: ' + e.category, v: -e.amount })), { k: 'NET PROFIT', v: gross - exT }];
    return { stats: [['Sales', money(s.total)], ['Gross profit', money(gross)], ['Expenses', money(exT), 'danger'], ['Net profit', money(gross - exT), gross - exT < 0 ? 'danger' : '']],
      cols: [['k', 'Item'], ['v', 'Amount', 'm']], rows };
  }
  if (type === 'credit') {
    const rows = await api.all(`SELECT c.name, c.phone, c.area, c.credit_limit,
      (SELECT coalesce(sum(debit),0) FROM customer_ledger WHERE customer_id=c.id AND date(created_at) BETWEEN ? AND ?) given,
      (SELECT coalesce(sum(credit),0) FROM customer_ledger WHERE customer_id=c.id AND date(created_at) BETWEEN ? AND ?) received,
      c.balance FROM customers c WHERE c.balance<>0 OR EXISTS(SELECT 1 FROM customer_ledger WHERE customer_id=c.id AND date(created_at) BETWEEN ? AND ?) ORDER BY c.balance DESC`, [f, t, f, t, f, t]);
    const s = (k) => rows.reduce((a, r) => a + r[k], 0);
    return { stats: [['Credit given (period)', money(s('given')), 'warn'], ['Collected (period)', money(s('received')), 'info'], ['Total outstanding (now)', money(s('balance')), 'danger'], ['Customers', rows.length]],
      cols: [['name', 'Customer'], ['phone', 'Phone'], ['area', 'Area'], ['credit_limit', 'Limit', 'm'], ['given', 'Credit given', 'm'], ['received', 'Collected', 'm'], ['balance', 'Balance', 'm']], rows };
  }
  if (type === 'delivery') {
    const rows = await api.all(`SELECT s.invoice_no, s.created_at, coalesce(c.name,s.delivery_name) customer, coalesce(c.phone,s.delivery_phone) phone, s.delivery_address, s.order_source, s.rider, s.delivery_status, s.delivery_charges, s.total
      FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.is_delivery=1 AND s.${W.replace(/created_at/, 's.created_at').replace('status', 'status')} ORDER BY s.id DESC`, P);
    return { stats: [['Orders', rows.length], ['Delivered', rows.filter((r) => r.delivery_status === 'Delivered').length], ['Delivery charges', money(rows.reduce((a, r) => a + r.delivery_charges, 0))], ['Order value', money(rows.reduce((a, r) => a + r.total, 0))]],
      cols: [['invoice_no', 'Invoice'], ['created_at', 'Date'], ['customer', 'Customer'], ['phone', 'Phone'], ['delivery_address', 'Address'], ['order_source', 'Source'], ['rider', 'Rider'], ['delivery_status', 'Status'], ['delivery_charges', 'Charges', 'm'], ['total', 'Total', 'm']], rows };
  }
  if (type === 'stock') {
    const rows = await api.all(`SELECT p.name, c.name category, p.stock, p.min_stock, p.cost, p.price, p.stock*p.cost value,
      (SELECT coalesce(-sum(qty),0) FROM stock_moves WHERE product_id=p.id AND type='sale' AND date(created_at) BETWEEN ? AND ?) sold
      FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active=1 ORDER BY p.name`, P);
    return { stats: [['Products', rows.length], ['Stock value', money(rows.reduce((a, r) => a + r.value, 0))], ['Low stock', rows.filter((r) => r.stock <= r.min_stock).length, 'danger'], ['Units sold', rows.reduce((a, r) => a + r.sold, 0)]],
      cols: [['name', 'Product'], ['category', 'Category'], ['stock', 'Stock', 1], ['min_stock', 'Min', 1], ['sold', 'Sold (period)', 1], ['cost', 'Cost', 'm'], ['price', 'Price', 'm'], ['value', 'Value', 'm']], rows };
  }
  if (type === 'audit') {
    const rows = await api.all('SELECT a.created_at, u.name user, a.action, a.details FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE date(a.created_at) BETWEEN ? AND ? ORDER BY a.id DESC LIMIT 2000', P);
    return { stats: [], cols: [['created_at', 'Time'], ['user', 'User'], ['action', 'Action'], ['details', 'Details']], rows };
  }
}
