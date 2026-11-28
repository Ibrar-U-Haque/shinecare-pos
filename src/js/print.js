/* Printing: receipts, payment slips, shift reports, barcode/QR labels */
function barcodeSvg(code, opts = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    JsBarcode(svg, String(code), { format: 'CODE128', width: 1.6, height: 48, fontSize: 13, margin: 0, displayValue: true, ...opts });
  } catch (e) { return `<div style="color:red">Invalid barcode</div>`; }
  return svg.outerHTML;
}
function qrSvg(text, cell = 3) {
  const q = qrcode(0, 'M');
  q.addData(String(text));
  q.make();
  return q.createSvgTag({ cellSize: cell, margin: 0 });
}

function receiptCss() {
  const w = App.settings.receipt_width === '58mm' ? '48mm' : '72mm';
  return `@page{margin:0} body{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#000}
  .r{width:${w};margin:0 auto;padding:3mm 0}
  .c{text-align:center} .b{font-weight:700} h1{font-size:16px;margin:0} .sm{font-size:10px}
  hr{border:0;border-top:1px dashed #000;margin:5px 0}
  table{width:100%;border-collapse:collapse} td{padding:1px 0;vertical-align:top} .rt{text-align:right}
  .tot td{font-size:12px} .grand td{font-size:15px;font-weight:700;border-top:1px solid #000;border-bottom:1px solid #000;padding:3px 0}
  svg{max-width:100%}`;
}
function storeHeader() {
  const s = App.settings;
  return `<div class="c"><h1>${esc(s.store_name)}</h1>
    <div class="sm">${esc(s.store_address)}</div><div class="sm">Ph: ${esc(s.store_phone)}</div></div><hr>`;
}

function receiptHtml(sale) {
  const s = App.settings;
  const c = sale.customer;
  const items = sale.items.map((i) => `<tr><td colspan="3">${esc(i.name)}</td></tr>
    <tr><td>${i.qty} x ${fmt(i.price)}${i.discount ? ` <span class="sm">(-${fmt(i.discount)})</span>` : ''}</td><td></td><td class="rt">${fmt(i.total)}</td></tr>
    ${i.returned_qty ? `<tr><td colspan="2" class="sm">&nbsp;&nbsp;↩ ${i.returned_qty} returned</td><td class="rt sm">-${fmt(i.returned_amount)}</td></tr>` : ''}`).join('');
  const partRet = sale.status === 'completed' && sale.ret_amount > 0;
  const row = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="rt">${v}</td></tr>`;
  const prevBal = c && sale.sale_type === 'credit' ? r2(c.balance) : null;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss()}</style></head><body><div class="r">
    ${storeHeader()}
    <div class="c b">${sale.status === 'returned' ? 'RETURNED — ' : ''}${sale.sale_type === 'credit' ? 'CREDIT (KHATA) INVOICE' : 'CASH RECEIPT'}${sale.is_delivery ? ' · HOME DELIVERY' : ''}</div>
    <table class="sm">
      <tr><td>Invoice:</td><td class="rt b">${esc(sale.invoice_no)}</td></tr>
      <tr><td>Date:</td><td class="rt">${esc(dt(sale.created_at))}</td></tr>
      <tr><td>Cashier:</td><td class="rt b">${esc(sale.cashier)}</td></tr>
      ${sale.shift ? `<tr><td>Shift:</td><td class="rt">${esc(sale.shift.name || '#' + sale.shift.id)}</td></tr>` : ''}
      ${c ? `<tr><td>Customer:</td><td class="rt">${esc(c.name)}</td></tr><tr><td>Phone:</td><td class="rt">${esc(c.phone || '')}</td></tr>` : ''}
      ${sale.is_delivery ? `${!c && sale.delivery_name ? `<tr><td>Name:</td><td class="rt">${esc(sale.delivery_name)}</td></tr>` : ''}
        ${!c && sale.delivery_phone ? `<tr><td>Phone:</td><td class="rt">${esc(sale.delivery_phone)}</td></tr>` : ''}
        <tr><td colspan="2">Address: ${esc(sale.delivery_address || '')}</td></tr>` : ''}
    </table><hr>
    <table><tr class="b"><td>Item</td><td></td><td class="rt">Amount</td></tr>${items}</table><hr>
    <table class="tot">
      ${row('Subtotal', fmt(sale.subtotal))}
      ${sale.item_discount ? row('Item discount', '-' + fmt(sale.item_discount)) : ''}
      ${sale.discount ? row('Discount', '-' + fmt(sale.discount)) : ''}
      ${sale.tax ? row(`Tax (${s.tax_percent}%)`, fmt(sale.tax)) : ''}
      ${sale.is_delivery ? row('Delivery charges', fmt(sale.delivery_charges)) : ''}
      ${row('TOTAL', `${esc(s.currency)} ${fmt(sale.total)}`, 'grand')}
      ${sale.sale_type === 'cash'
        ? row(`Paid (${esc(sale.payment_method)})`, fmt(sale.paid)) + row('Change', fmt(sale.change_due))
        : row('Paid now', fmt(sale.paid)) + row('Added to khata', fmt(sale.due)) + (prevBal !== null ? row('<b>Total khata balance</b>', `<b>${fmt(prevBal)}</b>`) : '')}
      ${partRet ? row('Items returned', '-' + fmt(sale.ret_amount)) + row('NET BILL', `${esc(s.currency)} ${fmt(sale.total - sale.ret_amount)}`, 'grand') : ''}
    </table>
    ${partRet ? '<div class="c sm b" style="margin-top:3px">UPDATED BILL (after return)</div>' : ''}
    <div class="sm" style="margin-top:4px">Items: ${sale.items.length} · Qty: ${sale.items.reduce((a, i) => a + i.qty, 0)}</div>
    <hr><div class="c sm" style="white-space:pre-line">${esc(s.receipt_footer)}</div>
    <div class="c" style="margin-top:6px">${barcodeSvg(sale.invoice_no, { height: 32, width: 1.3, fontSize: 10 })}</div>
    <div class="c sm">Software: Shine Care POS</div>
  </div></body></html>`;
}

function returnSlipHtml(sale, r) {
  const s = App.settings;
  const row = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="rt">${v}</td></tr>`;
  const c = sale.customer;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss()}</style></head><body><div class="r">
    ${storeHeader()}<div class="c b">SALE RETURN SLIP</div>
    <table class="sm">
      <tr><td>Return #:</td><td class="rt b">${esc(r.return_no)}</td></tr>
      <tr><td>Bill:</td><td class="rt">${esc(sale.invoice_no)}</td></tr>
      <tr><td>Bill date:</td><td class="rt">${esc(dt(sale.created_at))}</td></tr>
      <tr><td>Return date:</td><td class="rt">${esc(dt(r.created_at))}</td></tr>
      <tr><td>By:</td><td class="rt">${esc(r.user_name || App.user.name)}</td></tr>
      ${c ? `<tr><td>Customer:</td><td class="rt">${esc(c.name)}</td></tr>` : ''}
      ${r.reason ? `<tr><td colspan="2">Reason: ${esc(r.reason)}</td></tr>` : ''}
    </table><hr>
    <table><tr class="b"><td>Returned item</td><td class="rt">Qty</td><td class="rt">Amount</td></tr>
      ${r.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="rt">${i.qty}</td><td class="rt">${fmt(i.amount)}</td></tr>`).join('')}
      ${r.delivery_refund ? `<tr><td>Delivery charges</td><td></td><td class="rt">${fmt(r.delivery_refund)}</td></tr>` : ''}
    </table><hr>
    <table class="tot">
      ${row('Return total', fmt(r.amount))}
      ${r.khata_credit ? row('Deducted from khata', fmt(r.khata_credit)) : ''}
      ${row(`REFUND (${esc(r.method || 'cash')})`, `${esc(s.currency)} ${fmt(r.refund)}`, 'grand')}
      ${c && sale.sale_type === 'credit' ? row('Khata balance now', fmt(c.balance)) : ''}
    </table>
    <div style="margin-top:14px" class="sm">Customer sign: ____________________</div>
    <div class="c" style="margin-top:6px">${barcodeSvg(r.return_no, { height: 28, width: 1.2, fontSize: 9 })}</div>
  </div></body></html>`;
}

function paymentSlipHtml(p, cust) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss()}</style></head><body><div class="r">
    ${storeHeader()}<div class="c b">KHATA PAYMENT RECEIPT</div><hr>
    <table><tr><td>Ref</td><td class="rt">${esc(p.ref)}</td></tr><tr><td>Date</td><td class="rt">${esc(dt(p.date))}</td></tr>
    <tr><td>Customer</td><td class="rt">${esc(cust.name)}</td></tr><tr><td>Phone</td><td class="rt">${esc(cust.phone || '')}</td></tr>
    <tr><td>Received by</td><td class="rt">${esc(App.user.name)}</td></tr><tr><td>Method</td><td class="rt">${esc(p.method)}</td></tr></table><hr>
    <table class="tot"><tr class="grand"><td>Amount received</td><td class="rt">${fmt(p.amount)}</td></tr>
    <tr><td>Remaining balance</td><td class="rt b">${fmt(p.balance)}</td></tr></table>
    <hr><div class="c sm">Thank you!</div></div></body></html>`;
}

function shiftReportHtml(t) {
  const s = t.shift;
  const row = (l, v) => `<tr><td>${l}</td><td class="rt">${v}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss()}</style></head><body><div class="r">
    ${storeHeader()}<div class="c b">SHIFT REPORT #${s.id} ${esc(s.name || '')}</div><hr>
    <table>${row('Cashier', esc(t.user ? t.user.name : ''))}${row('Opened', dt(s.opened_at))}${row('Closed', dt(s.closed_at) || '—')}</table><hr>
    <table>${row('Bills', t.sales.cnt)}${row('Total sale', fmt(t.sales.total))}${row('Cash sale', fmt(t.sales.cash_sales))}
    ${row('Credit (khata) sale', fmt(t.sales.credit_sales))}${row('Delivery charges', fmt(t.sales.delivery))}
    ${row('Khata received (cash)', fmt(t.credit_received.cash))}${row('Expenses', fmt(t.expenses))}${row('Return refunds (cash)', fmt(t.returns))}</table><hr>
    <table>${row('Opening cash', fmt(s.opening_cash))}${row('Expected cash', fmt(t.expected_cash))}
    ${s.closing_cash != null ? row('Counted cash', fmt(s.closing_cash)) + row('<b>Difference</b>', `<b>${fmt(s.difference)}</b>`) : ''}</table>
    <hr><div class="c sm">Printed ${new Date().toLocaleString()}</div></div></body></html>`;
}

function labelHtml(p, type, copies) { return labelsHtml([{ p, copies }], type); }
// list: [{p, copies}] — all labels in one print job
function labelsHtml(list, type) {
  const oneOf = (p) => `<div class="lbl"><div class="n">${esc(p.name)}</div><div class="p">${esc(App.settings.currency)} ${fmt(p.price)}</div>
    ${type === 'qr' ? `<div>${qrSvg(p.barcode || p.sku, 3)}</div><div class="s">${esc(p.barcode || p.sku)}</div>` : barcodeSvg(p.barcode || p.sku, { height: 38, width: 1.5, fontSize: 11 })}
    <div class="s">${esc(App.settings.store_name)}</div></div>`;
  const all = list.map(({ p, copies }) => { const one = oneOf(p); return Array(copies).fill(one).join(''); }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{margin:0} body{margin:0;font-family:Arial,sans-serif}
    .lbl{width:50mm;height:30mm;box-sizing:border-box;padding:1.5mm;display:flex;flex-direction:column;align-items:center;justify-content:center;page-break-after:always;overflow:hidden}
    .n{font-size:10px;font-weight:700;text-align:center;white-space:nowrap;overflow:hidden;max-width:100%} .p{font-size:12px;font-weight:700} .s{font-size:7px}
    svg{max-width:46mm;max-height:16mm}</style></head><body>${all}</body></html>`;
}

async function doPrint(html, kind = 'receipt') {
  const printer = App.settings[kind + '_printer'] || '';
  const r = await api.printHtml(html, { printer, kind, width: App.settings.receipt_width || '80mm' });
  if (!r.success && r.reason && r.reason !== 'cancelled') toast('Print failed: ' + r.reason, 'err');
  return r;
}
const printReceipt = (sale) => doPrint(receiptHtml(sale), 'receipt');
