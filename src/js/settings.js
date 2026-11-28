/* Settings (owner only) */
let setTab = 'general';
Pages.settings = async (el, arg) => {
  if (arg) setTab = arg;
  const tabs = [['general', 'General'], ['pos', 'POS & Khata'], ['users', 'Users & Roles'], ['printing', 'Printing'], ['backup', 'Backup & Restore'], ['about', 'About']];
  el.innerHTML = `<div class="page-head"><div><h1>Settings</h1><p>Business profile, POS, printers, users, backup and application information.</p></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${setTab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div><div id="sb"></div>`;
  on(el, 'click', '[data-tab]', (_e, t) => go('settings', t.dataset.tab));
  const b = $('#sb');
  const S = App.settings;
  const save = async (root) => {
    const f = formData(root);
    for (const [k, v] of Object.entries(f)) await api.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, String(v)]);
    await loadSettings();
    toast('Settings saved', 'ok');
  };
  const field = (k, l, extra = '') => `<label class="field"><span>${l}</span><input name="${k}" value="${esc(S[k] || '')}" ${extra}></label>`;

  if (setTab === 'general') {
    b.innerHTML = `<div class="card col" style="max-width:760px"><div class="grid g2">
      ${field('store_name', 'Store name')}${field('store_phone', 'Phone')}
      <div style="grid-column:span 2">${field('store_address', 'Address')}</div>
      <div style="grid-column:span 2">${field('store_tagline', 'Tagline')}</div>
      ${field('currency', 'Currency symbol')}${field('invoice_prefix', 'Invoice prefix')}
      <label class="field" style="grid-column:span 2"><span>Receipt footer</span><textarea name="receipt_footer">${esc(S.receipt_footer)}</textarea></label></div>
      <div><button class="btn primary" data-act="save">Save</button></div></div>`;
  }
  if (setTab === 'pos') {
    b.innerHTML = `<div class="card col" style="max-width:760px"><div class="grid g2">
      ${field('tax_percent', 'Tax / GST %')}${field('shift_names', 'Shift names (comma separated)')}
      ${field('default_delivery_charges', 'Default delivery charges')}${field('free_delivery_above', 'Free delivery above (0 = off)')}
      ${field('credit_alert_percent', 'Credit alert at % of limit')}
      <label class="field"><span>Negative stock allow?</span><select name="allow_negative_stock"><option value="1" ${S.allow_negative_stock === '1' ? 'selected' : ''}>Yes (warning only)</option><option value="0" ${S.allow_negative_stock === '0' ? 'selected' : ''}>No (block sale)</option></select></label></div>
      <div class="small muted">Each customer's credit limit is set on the Customers screen. When a limit is crossed the cashier sees an alert, and only the owner/manager can approve.</div>
      <div><button class="btn primary" data-act="save">Save</button></div></div>`;
  }
  if (setTab === 'printing') {
    let printers = [];
    try { printers = await api.printers(); } catch { /* ignore */ }
    const sel = (k) => `<select name="${k}"><option value="">System default / dialog</option>${printers.map((p) => `<option ${S[k] === p.name ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`;
    b.innerHTML = `<div class="grid g3">
      <div class="card col"><h3>Receipt printer</h3><label class="field"><span>Paper width</span><select name="receipt_width"><option ${S.receipt_width === '80mm' ? 'selected' : ''}>80mm</option><option ${S.receipt_width === '58mm' ? 'selected' : ''}>58mm</option></select></label>
        <label class="field"><span>Printer</span>${sel('receipt_printer')}</label><button class="btn" data-test="receipt">Test receipt</button></div>
      <div class="card col"><h3>Label printer</h3><label class="field"><span>Printer</span>${sel('label_printer')}</label><div class="small muted">Label 50 × 30 mm</div><button class="btn" data-test="label">Test label printer</button></div>
      <div class="card col"><h3>A4 printer</h3><label class="field"><span>Printer</span>${sel('a4_printer')}</label><div class="small muted">For reports</div><button class="btn" data-test="a4">Test A4 printer</button></div></div>
      <div style="margin-top:14px"><button class="btn primary" data-act="save">Save printer settings</button></div>
      <p class="small muted">With a printer selected, receipts print directly (silent). With "System default / dialog" the print dialog opens.</p>`;
    on(b, 'click', '[data-test]', async (_e, t) => {
      await save(b);
      const k = t.dataset.test;
      if (k === 'receipt') doPrint(`<!doctype html><html><head><style>${receiptCss()}</style></head><body><div class="r">${storeHeader()}<div class="c b">TEST RECEIPT</div><div class="c">${new Date().toLocaleString()}</div><hr><div class="c">Printer is working ✓</div></div></body></html>`, 'receipt');
      if (k === 'label') doPrint(labelHtml({ name: 'Test Label', price: 100, barcode: '8901000000035' }, 'code128', 1), 'label');
      if (k === 'a4') doPrint(`<html><body style="font-family:Arial"><h1>${esc(S.store_name)}</h1><p>A4 test page — ${new Date().toLocaleString()}</p></body></html>`, 'a4');
    });
  }
  if (setTab === 'users') {
    const users = await api.all('SELECT id,name,username,role,active,created_at FROM users ORDER BY id');
    const rc = await api.svc('recoveryStatus');
    b.innerHTML = `<div class="card rc-card" style="max-width:900px;margin-bottom:14px">
      <div class="rc-ico">🔐</div>
      <div class="grow"><h3 style="margin:0 0 3px">Owner recovery code</h3>
        <div class="small muted">Lets <b>you (${esc(App.user.username)})</b> reset your own password from the login screen if you forget it. Only you should have it.</div>
        <div style="margin-top:6px">${rc.has ? `<span class="badge green">✓ Set up</span> <span class="small muted">created ${esc(dt(rc.created_at))}</span>` : '<span class="badge red">Not set up</span>'}</div></div>
      <button class="btn ${rc.has ? '' : 'primary'}" data-act="rc">${rc.has ? 'Create new code' : 'Create recovery code'}</button></div>
    <div class="card" style="max-width:900px"><div class="row" style="margin-bottom:10px"><div class="small muted">
      <b>Owner</b>: everything · <b>Manager</b>: everything except settings · <b>Cashier</b>: POS, customers/khata, deliveries, own shift, expenses</div><span class="spacer"></span><button class="btn primary" data-user="">+ Add user</button></div>
      <table><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr>${users.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.username)}</td><td style="text-transform:capitalize">${u.role}</td>
      <td><span class="badge ${u.active ? 'green' : 'red'}">${u.active ? 'Active' : 'Disabled'}</span></td><td class="right"><button class="btn sm" data-user="${u.id}">Edit</button></td></tr>`).join('')}</table></div>`;
    on(b, 'click', '[data-act=rc]', () => makeRecoveryCode(rc.has));
    on(b, 'click', '[data-user]', (_e, t) => {
      const u = users.find((x) => x.id == t.dataset.user) || { active: 1, role: 'cashier' };
      modal({
        title: u.id ? 'Edit user' : 'New user',
        body: `<div class="col"><label class="field"><span>Full name (shown on receipt)</span><input name="name" value="${esc(u.name || '')}"></label>
          <label class="field"><span>Username</span><input name="username" value="${esc(u.username || '')}"></label>
          <label class="field"><span>Password ${u.id ? '(leave blank to keep current)' : ''}</span><input name="password" type="password"></label>
          <label class="field"><span>Role</span><select name="role">${['cashier', 'manager', 'owner'].map((r) => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Active</label></div>`,
        buttons: [{ label: 'Save', cls: 'primary', act: 'save' }],
        onAction: async (_a, m, close) => {
          const f = formData(m);
          if (!f.name || !f.username) throw new Error('Name and username are required');
          if (u.id === App.user.id && (!f.active || f.role !== 'owner')) throw new Error('You cannot disable your own owner account');
          await api.svc('saveUser', { ...f, id: u.id });
          close(); go('settings', 'users');
        },
      });
    });
    return;
  }
  if (setTab === 'backup') {
    b.innerHTML = `<div class="card col" style="max-width:700px"><h3>Backup & Restore</h3>
      <p class="muted">All data (products, sales, khata, shifts) is saved in one file. Keep a daily backup on USB or Google Drive.</p>
      <div class="row"><button class="btn primary" data-act="bk">Create backup</button><button class="btn ghost-danger" data-act="rs">Restore from backup</button></div>
      <div class="alert amber">Restoring will replace the current data. Take a backup first.</div></div>`;
    on(b, 'click', '[data-act=bk]', async () => { const r = await safe(() => api.backup()); if (r.path) toast('Backup saved: ' + r.path, 'ok'); });
    on(b, 'click', '[data-act=rs]', async () => {
      if (!(await confirmBox('Restore', 'Current data will be replaced. Continue?', 'Restore', 'danger'))) return;
      const r = await safe(() => api.restore());
      if (r.path) { toast('Restore complete — please log in again', 'ok'); await loadSettings(); logout(); }
    });
    return;
  }
  if (setTab === 'about') {
    b.innerHTML = `<div class="card col" style="max-width:700px"><h3>Shine Care POS v1.0</h3>
      <p class="muted">Offline desktop POS for ${esc(S.store_name)}. Data is stored locally on this computer (SQLite).</p>
      <h3>Keyboard shortcuts (POS)</h3><table><tr><td><span class="kbd">F2</span></td><td>Search / scan</td></tr><tr><td><span class="kbd">F4</span></td><td>Pay / complete sale</td></tr>
      <tr><td><span class="kbd">F8</span></td><td>Hold sale</td></tr><tr><td><span class="kbd">3*barcode</span></td><td>Scan with quantity 3</td></tr><tr><td><span class="kbd">Esc</span></td><td>Close dialog</td></tr></table></div>`;
    return;
  }
  on(b, 'click', '[data-act=save]', () => save(b));
};
