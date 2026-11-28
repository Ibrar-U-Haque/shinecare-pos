/* Products & Catalog: products, categories, brands, units, barcode/QR labels */
let catalogTab = 'products';

Pages.catalog = async (el, arg) => {
  if (arg) catalogTab = arg;
  const tabs = [['products', 'Products'], ['categories', 'Categories'], ['brands', 'Brands'], ['units', 'Units'], ['labels', 'Barcode / QR Labels']];
  el.innerHTML = `<div class="page-head"><div><h1>Products & Catalog</h1><p>Products, categories, brands, units and barcode labels in one place.</p></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${catalogTab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div id="cat-body"></div>`;
  on(el, 'click', '[data-tab]', (_e, t) => go('catalog', t.dataset.tab));
  const body = $('#cat-body', el);
  if (catalogTab === 'products') return productsTab(body);
  if (catalogTab === 'labels') return labelsTab(body);
  return lookupTab(body, catalogTab);
};

async function productsTab(body) {
  const [cats, brands, units] = await Promise.all([api.all('SELECT * FROM categories ORDER BY name'), api.all('SELECT * FROM brands ORDER BY name'), api.all('SELECT * FROM units ORDER BY name')]);
  body.innerHTML = `<div class="card">
    <div class="row" style="margin-bottom:12px"><input id="psearch" placeholder="Search name, SKU or barcode…" style="max-width:380px">
      <select id="pcatf" style="width:180px">${options(cats, '', { blank: 'All categories' })}</select>
      <label class="check small"><input type="checkbox" id="parch"> Archived</label>
      <span class="spacer"></span><span class="muted small" id="pcount"></span>
      <button class="btn" data-act="csv">Export CSV</button><button class="btn primary" data-act="add">+ Add Product</button></div>
    <div class="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Barcode</th><th>Category</th><th>Brand</th><th class="right">Stock</th><th class="right">Cost</th><th class="right">Sale</th><th class="right">Margin</th><th></th></tr></thead>
    <tbody id="prows"></tbody></table></div></div>`;
  let rows = [];
  const load = async () => {
    const q = `%${$('#psearch').value.trim()}%`;
    rows = await api.all(`SELECT p.*, c.name category, b.name brand, u.name unit FROM products p LEFT JOIN categories c ON c.id=p.category_id
      LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN units u ON u.id=p.unit_id
      WHERE p.active=? AND (p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?) ${$('#pcatf').value ? 'AND p.category_id=' + num($('#pcatf').value) : ''} ORDER BY p.name`,
      [$('#parch').checked ? 0 : 1, q, q, q]);
    $('#pcount').textContent = `${rows.length} results`;
    $('#prows').innerHTML = rows.map((p) => `<tr>
      <td><b>${esc(p.name)}</b></td><td>${esc(p.sku)}</td><td class="num">${esc(p.barcode)}</td><td>${esc(p.category || '')}</td><td>${esc(p.brand || '')}</td>
      <td class="right"><span class="badge ${p.stock <= p.min_stock ? 'red' : 'green'}">${p.stock} ${esc(p.unit || '')}</span></td>
      <td class="right num">${fmt(p.cost)}</td><td class="right num"><b>${fmt(p.price)}</b></td>
      <td class="right small">${p.price ? Math.round(((p.price - p.cost) / p.price) * 100) : 0}%</td>
      <td class="right" style="white-space:nowrap"><button class="btn sm" data-edit="${p.id}">Edit</button> <button class="btn sm" data-label="${p.id}">Label</button>
      <button class="btn sm ${p.active ? 'ghost-danger' : ''}" data-arch="${p.id}">${p.active ? 'Archive' : 'Restore'}</button></td></tr>`).join('') || '<tr><td colspan="10" class="empty">No products</td></tr>';
  };
  $('#psearch').oninput = load; $('#pcatf').onchange = load; $('#parch').onchange = load;
  on(body, 'click', '[data-act=add]', () => productDialog({}, { cats, brands, units }, load));
  on(body, 'click', '[data-edit]', (_e, t) => productDialog(rows.find((r) => r.id == t.dataset.edit), { cats, brands, units }, load));
  on(body, 'click', '[data-label]', (_e, t) => { labelProduct = t.dataset.label; go('catalog', 'labels'); });
  on(body, 'click', '[data-arch]', async (_e, t) => {
    const p = rows.find((r) => r.id == t.dataset.arch);
    await api.run('UPDATE products SET active=? WHERE id=?', [p.active ? 0 : 1, p.id]);
    toast(p.active ? 'Archived' : 'Restored', 'ok'); load();
  });
  on(body, 'click', '[data-act=csv]', () => api.exportCsv('products.csv', toCsv(rows, [['name', 'Product'], ['sku', 'SKU'], ['barcode', 'Barcode'], ['category', 'Category'], ['brand', 'Brand'], ['unit', 'Unit'], ['stock', 'Stock'], ['cost', 'Cost'], ['price', 'Sale price']])));
  load();
}

async function nextBarcode() {
  // internal EAN-13 style barcode with 890 prefix and valid check digit
  const r = await api.get("SELECT max(CAST(substr(barcode,4,9) AS INTEGER)) m FROM products WHERE barcode LIKE '890%' AND length(barcode)=13");
  const base = '890' + String((r.m || 100000000) + 1).padStart(9, '0');
  const sum = base.split('').reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (sum % 10)) % 10);
}

async function productDialog(p, { cats, brands, units }, done) {
  const isNew = !p.id;
  if (isNew) { p = { min_stock: 5, stock: 0, barcode: await nextBarcode() }; const n = await api.get('SELECT count(*)+1001 n FROM products'); p.sku = 'SKU-' + n.n; }
  modal({
    title: isNew ? 'Add product' : 'Edit product', size: 'wide',
    body: `<div class="grid g2">
      <label class="field" style="grid-column:span 2"><span>Product name *</span><input name="name" value="${esc(p.name || '')}"></label>
      <label class="field"><span>Barcode</span><div class="row"><input name="barcode" value="${esc(p.barcode || '')}"><button class="btn sm" data-act="gen">Generate</button></div></label>
      <label class="field"><span>SKU</span><input name="sku" value="${esc(p.sku || '')}"></label>
      <label class="field"><span>Category</span><select name="category_id">${options(cats, p.category_id, { blank: '—' })}</select></label>
      <label class="field"><span>Brand</span><select name="brand_id">${options(brands, p.brand_id, { blank: '—' })}</select></label>
      <label class="field"><span>Unit</span><select name="unit_id">${options(units, p.unit_id, { blank: '—' })}</select></label>
      <label class="field"><span>Min stock (alert)</span><input name="min_stock" value="${p.min_stock ?? 5}"></label>
      <label class="field"><span>Cost price</span><input name="cost" value="${p.cost ?? ''}"></label>
      <label class="field"><span>Sale price *</span><input name="price" value="${p.price ?? ''}"></label>
      ${isNew ? `<label class="field"><span>Opening stock</span><input name="stock" value="0"></label>` : `<div class="field"><span>Stock</span><div class="muted">${p.stock} — adjust stock from the Inventory screen</div></div>`}
    </div>`,
    buttons: [{ label: 'Cancel', act: 'cancel' }, { label: 'Save', cls: 'primary', act: 'save' }],
    onAction: async (act, el, close) => {
      if (act === 'gen') { $('[name=barcode]', el).value = await nextBarcode(); return; }
      const f = formData(el);
      if (!f.name.trim() || !num(f.price)) throw new Error('Name and sale price are required');
      if (f.barcode) {
        const dup = await api.get('SELECT id,name FROM products WHERE barcode=? AND id<>?', [f.barcode, p.id || 0]);
        if (dup) throw new Error(`This barcode already belongs to "${dup.name}"`);
      }
      const vals = [f.name.trim(), f.sku, f.barcode || null, f.category_id || null, f.brand_id || null, f.unit_id || null, num(f.cost), num(f.price), num(f.min_stock)];
      if (isNew) {
        const r = await api.run('INSERT INTO products(name,sku,barcode,category_id,brand_id,unit_id,cost,price,min_stock,stock,created_at) VALUES(?,?,?,?,?,?,?,?,?,0,datetime(\'now\',\'localtime\'))', vals);
        if (num(f.stock)) await api.svc('adjustStock', { product_id: r.lastId, qty: num(f.stock), note: 'Opening stock', user_id: App.user.id });
      } else {
        if (num(f.price) !== p.price) await api.run('INSERT INTO audit_log(created_at,user_id,action,details) VALUES(datetime(\'now\',\'localtime\'),?,?,?)', [App.user.id, 'price_change', `${p.name}: ${p.price} -> ${f.price}`]);
        await api.run('UPDATE products SET name=?,sku=?,barcode=?,category_id=?,brand_id=?,unit_id=?,cost=?,price=?,min_stock=? WHERE id=?', [...vals, p.id]);
      }
      toast('Product saved', 'ok'); close(); done();
    },
  });
}

async function lookupTab(body, table) {
  const label = { categories: 'Category', brands: 'Brand', units: 'Unit' }[table];
  const rows = await api.all(`SELECT t.*, (SELECT count(*) FROM products WHERE ${table === 'categories' ? 'category_id' : table === 'brands' ? 'brand_id' : 'unit_id'}=t.id) used FROM ${table} t ORDER BY name`);
  body.innerHTML = `<div class="card" style="max-width:640px">
    <div class="row" style="margin-bottom:12px"><input id="lk" placeholder="New ${label.toLowerCase()} name"><button class="btn primary" data-act="add">Add ${label}</button></div>
    <table><tr><th>${label}</th><th class="right">Products</th><th></th></tr>
    ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="right">${r.used}</td><td class="right"><button class="btn sm" data-ren="${r.id}">Rename</button> <button class="btn sm ghost-danger" data-del="${r.id}" ${r.used ? 'disabled title="In use"' : ''}>Delete</button></td></tr>`).join('')}</table></div>`;
  const reload = () => go('catalog', table);
  on(body, 'click', '[data-act=add]', async () => {
    const v = $('#lk').value.trim(); if (!v) return;
    try { await api.run(`INSERT INTO ${table}(name) VALUES(?)`, [v]); reload(); } catch { toast('This name already exists', 'err'); }
  });
  $('#lk').addEventListener('keydown', (e) => { if (e.key === 'Enter') body.querySelector('[data-act=add]').click(); });
  on(body, 'click', '[data-ren]', (_e, t) => {
    const r = rows.find((x) => x.id == t.dataset.ren);
    modal({ title: 'Rename', body: `<input name="name" value="${esc(r.name)}">`, buttons: [{ label: 'Save', cls: 'primary', act: 'save' }],
      onAction: async (_a, el, close) => { await api.run(`UPDATE ${table} SET name=? WHERE id=?`, [formData(el).name.trim(), r.id]); close(); reload(); } });
  });
  on(body, 'click', '[data-del]', async (_e, t) => { if (await confirmBox('Delete', 'Delete this item?')) { await api.run(`DELETE FROM ${table} WHERE id=?`, [t.dataset.del]); reload(); } });
}

/* Labels: pick many products (or all), set copies per product, print everything in one job */
const labelSel = new Map(); // product id -> copies (kept while switching tabs)
let labelType = 'code128';
const LABEL_MAX = 2000;
async function labelsTab(body) {
  const prods = await api.all(`SELECT p.*, c.name cat FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active=1 ORDER BY p.name`);
  const cats = [...new Set(prods.map((p) => p.cat).filter(Boolean))].sort();
  const codeOf = (p) => p.barcode || p.sku || '';
  body.innerHTML = `<div class="lbl-wrap">
    <div class="card col" style="min-width:0">
      <div class="lbl-tools">
        <input id="lq" placeholder="Search name, SKU or barcode…">
        <select id="lcat"><option value="">All categories</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
        <span class="spacer"></span>
        <button class="btn sm" data-act="selall">☑ Select all shown</button>
        <button class="btn sm" data-act="clear">Clear</button>
      </div>
      <div class="lbl-tools">
        <span class="small muted">Copies for selected:</span>
        <input id="lall" type="number" min="1" value="1" style="width:70px">
        <button class="btn sm" data-act="setall">Apply</button>
        <button class="btn sm" data-act="stock" title="Copies = current stock of each product">= Stock qty</button>
      </div>
      <div class="table-wrap lbl-list"><table>
        <thead><tr><th style="width:34px"><input type="checkbox" id="lchk"></th><th>Product</th><th>Category</th><th>Barcode</th><th class="right">Price</th><th class="right">Stock</th><th class="center" style="width:110px">Copies</th></tr></thead>
        <tbody id="lrows"></tbody></table></div>
    </div>
    <div class="card col lbl-side">
      <label class="field"><span>Label type</span><div class="seg" id="lt">
        <button data-lt="code128" class="${labelType === 'code128' ? 'on' : ''}">Barcode</button><button data-lt="qr" class="${labelType === 'qr' ? 'on' : ''}">QR Code</button></div></label>
      <div class="lbl-sum" id="lsum"></div>
      <button class="btn primary lg" id="lprint">🖨 Print labels</button>
      <div class="small muted">Label size: 50mm × 30mm. Set the label printer in Settings → Printing.</div>
      <h3 style="margin:6px 0 0">Preview</h3><div id="lprev" class="lbl-prev"></div>
    </div></div>`;

  const shown = () => {
    const q = $('#lq').value.trim().toLowerCase(), c = $('#lcat').value;
    return prods.filter((p) => (!c || p.cat === c) && (!q || `${p.name} ${p.sku || ''} ${p.barcode || ''}`.toLowerCase().includes(q)));
  };
  const renderRows = () => {
    const list = shown();
    $('#lrows').innerHTML = list.map((p) => {
      const on = labelSel.has(p.id), code = codeOf(p);
      return `<tr data-id="${p.id}" class="${on ? 'lbl-on' : ''}">
        <td><input type="checkbox" class="lsel" ${on ? 'checked' : ''} ${code ? '' : 'disabled'}></td>
        <td><b>${esc(p.name)}</b></td><td class="small">${esc(p.cat || '—')}</td>
        <td class="small">${code ? esc(code) : '<span class="badge red">no barcode</span>'}</td>
        <td class="right num">${fmt(p.price)}</td><td class="right num">${p.stock}</td>
        <td class="center"><input class="lcopies" type="number" min="1" value="${on ? labelSel.get(p.id) : 1}" ${on ? '' : 'disabled'}></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No products found</td></tr>';
    const sel = list.filter((p) => codeOf(p));
    $('#lchk').checked = sel.length > 0 && sel.every((p) => labelSel.has(p.id));
    summary();
  };
  const oneLabel = (p) => `<div class="label-preview sm"><b>${esc(p.name)}</b><b style="font-size:15px">${money(p.price)}</b>
    ${labelType === 'qr' ? qrSvg(codeOf(p), 3) + `<div class="small">${esc(codeOf(p))}</div>` : barcodeSvg(codeOf(p), { height: 34, width: 1.3, fontSize: 11 })}</div>`;
  const summary = () => {
    const picked = prods.filter((p) => labelSel.has(p.id));
    const total = picked.reduce((a, p) => a + labelSel.get(p.id), 0);
    $('#lsum').innerHTML = `<div><b>${picked.length}</b><span>products</span></div><div><b>${total}</b><span>labels</span></div>`;
    const btn = $('#lprint');
    btn.disabled = !total || total > LABEL_MAX;
    btn.textContent = total > LABEL_MAX ? `Too many labels (max ${LABEL_MAX})` : total ? `🖨 Print ${total} label${total > 1 ? 's' : ''}` : '🖨 Select products to print';
    $('#lprev').innerHTML = picked.length
      ? picked.slice(0, 6).map(oneLabel).join('') + (picked.length > 6 ? `<div class="small muted" style="align-self:center">+ ${picked.length - 6} more products</div>` : '')
      : '<div class="empty" style="padding:16px">Tick products on the left</div>';
  };
  const setCopies = (fn) => { for (const id of labelSel.keys()) { const p = prods.find((x) => x.id === id); if (p) labelSel.set(id, fn(p)); } renderRows(); };

  $('#lq').oninput = renderRows;
  $('#lcat').onchange = renderRows;
  $('#lchk').onchange = (e) => { shown().filter((p) => codeOf(p)).forEach((p) => (e.target.checked ? labelSel.set(p.id, labelSel.get(p.id) || 1) : labelSel.delete(p.id))); renderRows(); };
  on(body, 'click', '[data-act=selall]', () => { shown().filter((p) => codeOf(p)).forEach((p) => labelSel.set(p.id, labelSel.get(p.id) || Math.max(1, num($('#lall').value)))); renderRows(); });
  on(body, 'click', '[data-act=clear]', () => { labelSel.clear(); renderRows(); });
  on(body, 'click', '[data-act=setall]', () => { if (!labelSel.size) return toast('Select products first', 'err'); const n = Math.max(1, Math.floor(num($('#lall').value))); setCopies(() => n); });
  on(body, 'click', '[data-act=stock]', () => { if (!labelSel.size) return toast('Select products first', 'err'); setCopies((p) => Math.max(1, Math.floor(p.stock))); });
  on(body, 'click', '[data-lt]', (_e, b) => { labelType = b.dataset.lt; $$('[data-lt]', body).forEach((x) => x.classList.toggle('on', x === b)); summary(); });
  on(body, 'change', '.lsel', (_e, t) => { const id = num(t.closest('tr').dataset.id); t.checked ? labelSel.set(id, 1) : labelSel.delete(id); renderRows(); });
  on(body, 'input', '.lcopies', (_e, t) => { const id = num(t.closest('tr').dataset.id); if (labelSel.has(id)) { labelSel.set(id, Math.max(1, Math.floor(num(t.value)) || 1)); summary(); } });
  on(body, 'click', 'tbody tr[data-id] td:not(:first-child):not(:last-child)', (_e, td) => { const c = $('.lsel', td.closest('tr')); if (!c.disabled) { c.checked = !c.checked; c.dispatchEvent(new Event('change', { bubbles: true })); } });
  $('#lprint').onclick = async () => {
    const list = prods.filter((p) => labelSel.has(p.id)).map((p) => ({ p, copies: labelSel.get(p.id) }));
    const total = list.reduce((a, x) => a + x.copies, 0);
    if (!total) return;
    if (total > 50 && !(await confirmBox('Print labels', `Print <b>${total}</b> labels for <b>${list.length}</b> products?`, 'Print'))) return;
    const r = await doPrint(labelsHtml(list, labelType), 'label');
    if (r && r.success) toast(`${total} labels sent to printer`, 'ok');
  };
  renderRows();
}
