"use strict";
const fs = require("node:fs");
const path = require("node:path");

function loadEnv(envPath) {
  try {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // .env optional if provided via process.env
  }
}

loadEnv(path.join(__dirname, "..", ".env"));

const E = process.env;
const ROOT_DIR = path.join(__dirname, "..");
const IS_VERCEL = Boolean(E.VERCEL);
const DATA_DIR = E.DATA_DIR || (IS_VERCEL ? "/tmp/maison-vera-data" : path.join(ROOT_DIR, "data"));

const config = {
  rootDir: ROOT_DIR,
  isVercel: IS_VERCEL,
  port: Number(E.PORT || 3000),
  host: E.HOST || "127.0.0.1",
  publicUrl: (E.PUBLIC_URL || (E.VERCEL_URL ? `https://${E.VERCEL_URL}` : `http://127.0.0.1:${E.PORT || 3000}`)).replace(/\/$/, ""),
  nodeEnv: E.NODE_ENV || "development",
  sessionSecret: E.SESSION_SECRET || "dev-fallback-session-secret-change-me-32chars",
  paymentMode: (E.PAYMENT_MODE || "test").toLowerCase(),
  gatewayWebhookSecret: E.GATEWAY_WEBHOOK_SECRET || "dev-gateway-webhook-secret-change-me-32",
  dbPath: E.DB_PATH || path.join(DATA_DIR, "fashion_store.sqlite"),
  uploadsDir: IS_VERCEL ? "/tmp/maison-vera-uploads" : path.join(ROOT_DIR, "public", "assets", "uploads"),
  payconfirm: {
    dir: E.PAYCONFIRM_DIR || "D:\\payment code",
    autostart: IS_VERCEL ? false : E.PAYCONFIRM_AUTOSTART !== "false",
    url: (E.PAYCONFIRM_URL || `http://127.0.0.1:${E.PAYCONFIRM_PORT || 8080}`).replace(/\/$/, ""),
    port: Number(E.PAYCONFIRM_PORT || 8080),
    host: E.PAYCONFIRM_HOST || "127.0.0.1",
    vpa: E.PAYCONFIRM_UPI_VPA || "6302694410@ybl",
    merchantName: E.PAYCONFIRM_MERCHANT_NAME || "ALLAM NAGA SIVA",
    apiKey: E.PAYCONFIRM_API_KEY || "mv-payconfirm-api-key-9876543210abcdef",
    watcherSecret: E.PAYCONFIRM_WATCHER_SECRET || "mv-payconfirm-watcher-secret-abcdef123456",
    callbackSecret: E.PAYCONFIRM_CALLBACK_SECRET || "mv-payconfirm-callback-secret-654321fedcba",
    accountLast4: E.PAYCONFIRM_ACCOUNT_LAST4 || "8666",
    dbPath: E.PAYCONFIRM_DB_PATH || path.join(DATA_DIR, "payconfirm.sqlite"),
  },
  settlementBank: {
    beneficiaryName: E.BANK_BENEFICIARY_NAME || "ALLAM NAGA SIVA",
    bankName: E.BANK_NAME || "India Post Payments Bank",
    accountLast4: E.BANK_ACCOUNT_LAST4 || "8666",
    ifsc: E.BANK_IFSC || "IPOS0000001",
  },
  adminSeed: {
    email: E.ADMIN_EMAIL || "admin@maisonvera.com",
    password: E.ADMIN_PASSWORD || "Admin@123456",
    name: E.ADMIN_NAME || "Atelier Director",
  },
};

module.exports = config;
