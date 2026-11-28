# MAISON VÉRA — Luxury Fashion E-Commerce Platform

A full-stack luxury fashion e-commerce platform built on Node.js (`>=22.5`, `node:sqlite`, zero external runtime dependencies) and directly integrated with **PayConfirm** (`D:\payment code`).

---

## Project Folder Structure

```
d:\style fastion\
├── package.json
├── .env / .env.example
├── server.js                         # Main HTTP server, SPA host & PayConfirm lifecycle bridge
├── data/                             # SQLite databases (fashion_store.sqlite & payconfirm.sqlite)
├── server/
│   ├── config.js                     # Environment loader & typed config
│   ├── db.js                         # 16+ normalized SQLite tables & seeded fashion catalog
│   ├── middleware/auth.js            # JWT Bearer/Cookie auth & RBAC (Customer vs Admin)
│   ├── services/
│   │   ├── payconfirmClient.js       # Spawns/connects to D:\payment code\server.js & reuses parse.js
│   │   ├── paymentGateway.js         # UPI (PayConfirm), Card (3DS), Wallet, & Refund Gateway
│   │   └── productArt.js             # Studio garment artwork generator
│   ├── routes/
│   │   ├── auth.js                   # Register, Login, Forgot/Reset Password, Profile
│   │   ├── products.js               # Catalog search/filters, PDP, Related Recommendations, Wishlist
│   │   ├── cart.js                   # Persistent Bag & pricing calculations
│   │   ├── addresses.js              # 9-field validated customer addresses
│   │   ├── orders.js                 # Order placement, 7-stage tracking, cancellation
│   │   ├── payments.js               # Payment initiation, PayConfirm webhook receiver, Test simulator
│   │   ├── refunds.js                # Customer refund requests
│   │   └── admin.js                  # 18-module Host Dashboard APIs (Products, Orders, Refunds, Reports)
│   └── utils/                        # scrypt hashing, HMAC-SHA256 tokens, validation, offline QR SVG
├── public/
│   ├── index.html                    # SPA Shell
│   ├── css/                          # tokens.css, animations.css, styles.css
│   ├── assets/                       # Generated luxury lookbook JPGs, studio SVGs, & uploads/
│   └── js/                           # app.js, api.js, state.js, components/, pages/ (all 10 pages)
└── tests/
    └── e2e.test.js                   # 20-scenario automated E2E suite
```

---

## Installation & Running Locally

1. **Prerequisites**: Node.js `>=22.5.0` (verified with `v26.13.0`). Zero `npm install` packages required.
2. **Environment Configuration**:
   Copy `.env.example` to `.env` (already configured for local development in `d:\style fastion\.env`):
   - `PORT=3000`
   - `PAYMENT_MODE=test`
   - `PAYCONFIRM_DIR=D:\payment code`
   - `PAYCONFIRM_AUTOSTART=true`
3. **Run Automated End-to-End Tests**:
   ```bash
   npm test
   ```
4. **Start the Application**:
   ```bash
   npm start
   ```
   - **Storefront URL**: `http://127.0.0.1:3000`
   - **PayConfirm Gateway (auto-started from `D:\payment code`)**: `http://127.0.0.1:8080`

---

## Default Accounts (Development)

- **Admin / Host Login**: `admin@maisonvera.com` / `Admin@123456`
- **Demo Customer Login**: `ananya@example.com` / `Fashion@123`

*(Change `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET`, and PayConfirm keys in `.env` before deploying to production.)*

---

## PayConfirm (`D:\payment code`) Integration Details

- `D:\payment code` is preserved untouched.
- On startup, `server/services/payconfirmClient.js` launches `D:\payment code\server.js` with `DB_PATH` stored in `d:\style fastion\data\payconfirm.sqlite` and `CALLBACK_URL` pointed to `http://127.0.0.1:3000/api/payments/payconfirm-webhook`.
- When a customer selects **UPI** at checkout:
  1. Backend calls `POST /api/payments` on PayConfirm with server-side `PAYCONFIRM_API_KEY`.
  2. PayConfirm allocates a unique paise amount (e.g., `₹2,549.37`) and returns `upiLink`, `payUrl`, and `paymentId`.
  3. Frontend renders a crisp scannable QR SVG and polls `GET /api/payments/:id/status`.
  4. In `PAYMENT_MODE=test`, clicking **Simulate Bank Credit SMS** or **Simulate PhonePe Notification** triggers `D:\payment code` `/api/sms` using `PAYCONFIRM_WATCHER_SECRET`, running `parse.js` + amount matching + signed HMAC-SHA256 webhook verification.
- In production, run `D:\payment code\watcher\watcher.js` on your Android phone (see `D:\payment code\README.md`).

---

## Deployment Instructions

1. Provision a Linux VPS (Ubuntu 22.04/24.04) with Node.js 22.5+ and Caddy/Nginx for HTTPS termination.
2. Copy `d:\style fastion` and `D:\payment code` to `/opt/maison-vera` and `/opt/payconfirm`.
3. Update `.env`:
   - `NODE_ENV=production`
   - `PAYMENT_MODE=live`
   - Set strong 32+ char `SESSION_SECRET`, `GATEWAY_WEBHOOK_SECRET`, `PAYCONFIRM_API_KEY`, `PAYCONFIRM_WATCHER_SECRET`, `PAYCONFIRM_CALLBACK_SECRET`.
   - Set `PUBLIC_URL=https://yourdomain.com` and `PAYCONFIRM_UPI_VPA=yourmerchant@bank`.
4. Run under `systemd` or `pm2` (`pm2 start server.js --name maison-vera`) and back up `data/fashion_store.sqlite` & `data/payconfirm.sqlite` daily.
