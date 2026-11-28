# Shine Care POS: Offline Retail Point of Sale

A full-featured **offline Windows desktop POS** for a general store. Built with **Electron** and **SQLite (sql.js)**.
It covers billing, shifts, home delivery, customer credit (khata), inventory, purchases, expenses and reports in one app.

> Screenshots use sample data only.

![POS / Billing](screenshots/pos.png)

![Products & Catalog](screenshots/products.png)

![Customer ledger](screenshots/khata.png)

## Features

**POS / Billing**
- **Search:** barcode scanning (`3*barcode` adds quantity 3), search and quick-pick.
- **Discounts and tax:** item and bill discounts, plus tax.
- **Payments:** hold/resume bills, and pay by cash, card, Easypaisa or JazzCash with change calculation.
- **Receipts:** printed on 80mm or 58mm paper.
- **Keyboard shortcuts:** F2 search, F4 pay, F8 hold.

**Shifts & Cash**
- Each cashier opens a shift with opening cash.
- Closing compares expected cash with counted cash and gives an X/Z shift report.
- The cashier's name prints on every receipt.

**Home delivery**
- Orders come from WhatsApp, a phone call or the counter.
- Entering the phone number auto-fills the customer's address, balance and past orders.
- Delivery charges, rider assignment and status tracking: Pending → Packed → Out for delivery → Delivered.

**Customers & Khata (credit)**
- Per-customer credit limit, with an alert when a customer is near or over the limit.
- Only an owner or manager can approve over-limit sales.
- Payment slips, a full ledger and printable statements.

**Products & Catalog**
- Products, categories, brands and units.
- Automatic barcode generation, with Code128 or QR label printing (50×30mm).

**Inventory**
- Stock levels and low-stock alerts.
- Adjustments for damage, expiry or a count difference.
- Stock movement history.

**Purchases & Suppliers**
- A purchase entry updates stock and the weighted average cost.
- Tracks how much is owed to each supplier.

**Expenses**
- Shop expenses are deducted from the shift's cash.

**Reports**
- Daily sales, shift/cashier, product, category, profit & loss, credit, deliveries, stock and audit log.
- CSV export and A4 printing.

**Settings**
- Store profile, receipt footer, tax and delivery charges.
- Separate printers for receipts, labels and A4.
- Users and roles, plus backup and restore.

## Security

- Passwords are hashed with **scrypt**, using a separate salt for each user. Older hashes upgrade on login.
- A forced password change on first login, plus a check against weak passwords.
- **Roles are enforced in the Electron main process, not just in the UI.** Cashiers cannot:
  - return sales
  - approve over-limit credit
  - adjust stock or enter purchases
  - change settings or take backups
- `contextIsolation` with a minimal `preload.js` bridge. The renderer never touches the database directly.

## Architecture

```
main.js        Electron main process: window, printing, IPC, role checks
preload.js     secure bridge (contextBridge) exposing the service API
services.js    all business logic + SQLite (sql.js) data layer
src/           renderer UI: vanilla JS modules (pos, catalog, inventory, people, reports, settings, print)
demo/demo.js   automated UI walkthrough that records a demo video (npm run demo)
```

All data access goes through `services.js`. The app could move online later by putting these functions behind an HTTP API, without changing the UI.

## Run

```bash
npm install
npm start          # run the app
npm run demo       # automated feature walkthrough (uses a temporary database)
npm run dist       # build Windows installer + portable exe
```

The data is stored in `%APPDATA%\shinecare-pos\shinecare.db`.
On a fresh install, log in as `admin` with the factory password set in `services.js`. The app then forces you to set a new password.

## Tech stack

| Area | Technology |
|---|---|
| Desktop app | Electron 31 |
| Database | SQLite (sql.js) |
| UI | Vanilla JavaScript, HTML and CSS |
| Barcodes / QR | JsBarcode, qrcode-generator |
| Packaging | electron-builder (NSIS installer + portable) |

---
Built by **Ibrar Ul Haque**.

## License

© 2026 Ibrar Ul Haque. All rights reserved. The code is shared for portfolio review only; commercial use, resale or redistribution is not permitted without written permission. See [LICENSE](LICENSE).
