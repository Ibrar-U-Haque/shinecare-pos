const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const services = require('./services');

let win;

// Demo / smoke runs use a throw-away data folder so the real shop data is never touched.
const DEMO = process.argv.includes('--demo');
if (DEMO || process.argv.includes('--smoke')) {
  const tmp = path.join(require('os').tmpdir(), 'shinecare-demo-data');
  fs.rmSync(tmp, { recursive: true, force: true });
  app.setPath('userData', tmp);
}

function createWindow() {
  win = new BrowserWindow({
    width: DEMO ? 1600 : 1366,
    height: DEMO ? 900 : 820,
    useContentSize: DEMO,
    minWidth: 1100,
    minHeight: 680,
    title: 'Shine Care POS',
    backgroundColor: '#eef2f6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  Menu.setApplicationMenu(null);
  if (DEMO) win.center(); else win.maximize();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  if (process.argv.includes('--dev')) win.webContents.openDevTools();
  if (process.argv.includes('--smoke')) smokeTest();
  if (DEMO) demoRun();
}

// Records an automated walkthrough of every feature. Frames are grabbed from this
// window only (capturePage), then joined into an MP4 with ffmpeg.
function demoRun() {
  const FPS = 15;
  const frameDir = path.join(require('os').tmpdir(), 'shinecare-demo-frames');
  let timer = null, t0 = 0, written = 0, busy = false, last = null;
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[page]', msg); });
  ipcMain.handle('demo:start', () => {
    fs.rmSync(frameDir, { recursive: true, force: true });
    fs.mkdirSync(frameDir, { recursive: true });
    t0 = Date.now();
    timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const img = await win.webContents.capturePage();
        if (!img.isEmpty()) last = img.toJPEG(88);
        // keep real-time pacing: duplicate the last frame if capture fell behind
        const due = Math.floor(((Date.now() - t0) / 1000) * FPS);
        while (last && written <= due) fs.writeFileSync(path.join(frameDir, `f${String(written++).padStart(6, '0')}.jpg`), last);
      } finally { busy = false; }
    }, 1000 / FPS);
  });
  ipcMain.handle('demo:save', async () => {
    clearInterval(timer);
    await new Promise((r) => setTimeout(r, 300));
    const out = path.join(__dirname, 'demo', 'Shine Care POS - Demo.mp4');
    const { spawnSync } = require('child_process');
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(frameDir, 'f%06d.jpg'),
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
    console.log(r.status === 0 ? 'DEMO SAVED ' + out : 'FFMPEG FAILED ' + (r.stderr || r.error));
    fs.rmSync(frameDir, { recursive: true, force: true });
    setTimeout(() => app.quit(), 300);
  });
  win.webContents.once('did-finish-load', () => {
    const code = fs.readFileSync(path.join(__dirname, 'demo', 'demo.js'), 'utf8');
    win.setAlwaysOnTop(true, 'screen-saver');
    win.focus();
    const speed = Number(process.env.DEMO_SPEED || 1);
    setTimeout(() => win.webContents.executeJavaScript(`window.DEMO_SPEED=${speed};\n` + code, true).catch((e) => console.log('DEMO ERR', e.message)), 1200);
  });
}

// Automated UI check: logs in, visits every page, reports errors, then quits.
function smokeTest() {
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  win.webContents.on('did-finish-load', async () => {
    const js = `(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      await wait(500);
      document.querySelector('[name=username]').value = 'admin';
      document.querySelector('[name=password]').value = 'admin123';
      document.querySelector('#lf').requestSubmit();
      await wait(800);
      const out = [];
      if (!App.shift) { await api.svc('openShift', { user_id: App.user.id, name: 'Morning', opening_cash: 500 }); await refreshShift(); }
      const pages = ['dashboard','pos','sales','deliveries','shifts','customers','catalog','inventory','purchases','expenses','reports','settings'];
      for (const p of pages) { await go(p); await wait(250); const t = document.querySelector('#content').innerText; out.push(p + ':' + (t.includes('Error') || t.length < 20 ? 'BAD ' + t.slice(0,200) : 'ok')); }
      for (const t of ['categories','labels']) { await go('catalog', t); await wait(200); out.push('catalog/'+t+':ok'); }
      for (const t of ['shift','product','pl','credit','delivery','stock','audit']) { await go('reports', t); await wait(200); out.push('report/'+t+':'+(document.querySelector('#rbody table') ? 'ok':'BAD')); }
      for (const t of ['pos','users','printing','backup']) { await go('settings', t); await wait(200); }
      await go('pos'); await wait(200);
      const scan = document.querySelector('#scan'); scan.value = '8901000000073'; scan.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'}));
      await wait(100); out.push('cart items: ' + Cart.items.length + ' total ' + Cart.totals().total);
      return out.join('\\n');
    })()`;
    try {
      const res = await win.webContents.executeJavaScript(js);
      await win.webContents.capturePage().then((img) => require('fs').writeFileSync(require('path').join(app.getPath('temp'), 'shinecare-smoke.png'), img.toPNG()));
      console.log('SMOKE RESULT\n' + res);
    } catch (e) { console.log('SMOKE EXCEPTION', e.message); }
    console.log('CONSOLE ERRORS:', errors.length ? errors.join('\n') : 'none');
    app.quit();
  });
}

app.whenReady().then(async () => {
  const dbPath = path.join(app.getPath('userData'), 'shinecare.db');
  await services.init(dbPath, { sample: DEMO });

  // Generic data access
  // Guarded data access: SELECT-only reads, role-checked writes (see services.js)
  ipcMain.handle('db:all', (_e, sql, params) => services.safeAll(sql, params));
  ipcMain.handle('db:get', (_e, sql, params) => services.safeGet(sql, params));
  ipcMain.handle('db:run', (_e, sql, params) => services.uiWrite(sql, params));
  // Business operations
  ipcMain.handle('svc', (_e, name, payload) => {
    const fn = services.api[name];
    if (!fn) throw new Error('Unknown service: ' + name);
    if (!['login', 'logout', 'recoverPassword', 'setupInfo'].includes(name)) services.requireLogin();
    return fn(payload);
  });

  // Printing
  ipcMain.handle('print:list', async () => {
    const list = await win.webContents.getPrintersAsync();
    return list.map((p) => ({ name: p.name, isDefault: p.isDefault }));
  });
  ipcMain.handle('print:html', async (_e, html, opts = {}) => {
    const kind = opts.kind || 'receipt';
    // Is the saved printer actually installed? If not, fall back to the preview.
    let printer = opts.printer || '';
    if (printer) {
      const list = await win.webContents.getPrintersAsync();
      if (!list.some((p) => p.name === printer)) printer = '';
    }
    const pw = new BrowserWindow({
      show: false, width: kind === 'a4' ? 900 : 480, height: 760, parent: win, modal: !printer,
      title: 'Shine Care POS - Print Preview', autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, javascript: true },
    });
    pw.on('page-title-updated', (e) => e.preventDefault());
    await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));

    // Paper size: receipt = 80/58mm wide and as tall as the content; label = 50x30mm; A4 otherwise.
    let pageSize = 'A4';
    if (kind === 'receipt') {
      const mm = parseInt(opts.width, 10) === 58 ? 58 : 80;
      const px = await pw.webContents.executeJavaScript('document.documentElement.scrollHeight');
      const heightMicrons = Math.max(Math.ceil((px * 25400) / 96) + 5000, 50000);
      pageSize = { width: mm * 1000, height: heightMicrons };
    } else if (kind === 'label') pageSize = { width: 50000, height: 30000 };

    const doPrint = (silent) => new Promise((resolve) => {
      pw.webContents.print(
        { silent, deviceName: silent ? printer : undefined, printBackground: true, margins: { marginType: 'none' }, pageSize, copies: 1 },
        (success, reason) => resolve({ success, reason })
      );
    });

    if (printer) {
      const r = await doPrint(true);
      pw.close();
      return r;
    }

    // No printer set (or not found): show our own preview with Print / Cancel buttons.
    await pw.webContents.insertCSS(`#__pbar{position:sticky;top:0;display:flex;gap:8px;justify-content:center;padding:10px;background:#1f2937;z-index:99999}
      #__pbar button{font:600 14px Arial;padding:8px 22px;border:0;border-radius:6px;cursor:pointer}
      #__pbar .p{background:#16a34a;color:#fff} #__pbar .c{background:#e5e7eb}
      #__pbar span{color:#fde68a;font:12px Arial;align-self:center}
      @media print{#__pbar{display:none!important}}`);
    await pw.webContents.executeJavaScript(`(() => {
      const b = document.createElement('div'); b.id='__pbar';
      b.innerHTML = '<button class="p">🖨 Print</button><button class="c">Cancel</button><span>No printer set — Settings &gt; Printing</span>';
      document.body.prepend(b);
      b.querySelector('.p').onclick = () => { document.title = '__PRINT__'; };
      b.querySelector('.c').onclick = () => { document.title = '__CANCEL__'; };
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.title = '__CANCEL__'; if (e.key === 'Enter') document.title = '__PRINT__'; });
    })()`);
    pw.show();
    return new Promise((resolve) => {
      let done = false;
      const finish = (r) => { if (done) return; done = true; if (!pw.isDestroyed()) pw.close(); resolve(r); };
      pw.webContents.on('page-title-updated', async (_ev, t) => {
        if (t === '__CANCEL__') return finish({ success: false, reason: 'cancelled' });
        if (t === '__PRINT__') {
          await pw.webContents.executeJavaScript("document.title='Shine Care POS - Print'");
          const r = await doPrint(false);
          finish(r);
        }
      });
      pw.on('closed', () => finish({ success: false, reason: 'cancelled' }));
    });
  });

  // Backup / restore
  ipcMain.handle('backup:create', async () => {
    services.isOwnerSession();
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const r = await dialog.showSaveDialog(win, {
      title: 'Save backup',
      defaultPath: `ShineCare-Backup-${stamp}.db`,
      filters: [{ name: 'Database', extensions: ['db'] }],
    });
    if (r.canceled) return { canceled: true };
    fs.writeFileSync(r.filePath, services.exportDb());
    return { path: r.filePath };
  });
  ipcMain.handle('backup:restore', async () => {
    services.isOwnerSession();
    const r = await dialog.showOpenDialog(win, {
      title: 'Restore backup',
      filters: [{ name: 'Database', extensions: ['db'] }],
      properties: ['openFile'],
    });
    if (r.canceled) return { canceled: true };
    await services.importDb(fs.readFileSync(r.filePaths[0]));
    services.api.logout();
    return { path: r.filePaths[0] };
  });
  ipcMain.handle('export:csv', async (_e, name, csv) => {
    const r = await dialog.showSaveDialog(win, {
      defaultPath: name,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (r.canceled) return { canceled: true };
    fs.writeFileSync(r.filePath, '﻿' + csv, 'utf8');
    return { path: r.filePath };
  });

  createWindow();
});

app.on('before-quit', () => services.flush());
app.on('window-all-closed', () => app.quit());
