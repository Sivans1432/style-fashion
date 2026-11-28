"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const config = require("../config");
const { verifyHmac } = require("../utils/crypto");
const { fail } = require("../utils/http");

let parseCredit = null;
try {
  ({ parseCredit } = require(path.join(config.payconfirm.dir, "parse.js")));
} catch {
  parseCredit = null;
}

let childProc = null;

async function isHealthy(baseUrl = config.payconfirm.url) {
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return false;
    const json = await res.json().catch(() => ({}));
    return Boolean(json.ok);
  } catch {
    return false;
  }
}

async function ensurePayConfirmRunning() {
  if (await isHealthy()) {
    return { running: true, managed: Boolean(childProc), url: config.payconfirm.url };
  }
  if (!config.payconfirm.autostart) {
    return { running: false, managed: false, url: config.payconfirm.url };
  }

  const serverScript = path.join(config.payconfirm.dir, "server.js");
  if (!fs.existsSync(serverScript)) {
    throw new Error(`PayConfirm server.js not found at ${serverScript}`);
  }

  fs.mkdirSync(path.dirname(config.payconfirm.dbPath), { recursive: true });
  const env = {
    ...process.env,
    PORT: String(config.payconfirm.port),
    HOST: config.payconfirm.host,
    PUBLIC_URL: config.payconfirm.url,
    UPI_VPA: config.payconfirm.vpa,
    MERCHANT_NAME: config.payconfirm.merchantName,
    API_KEY: config.payconfirm.apiKey,
    WATCHER_SECRET: config.payconfirm.watcherSecret,
    ACCOUNT_LAST4: config.payconfirm.accountLast4,
    CALLBACK_URL: `${config.publicUrl}/api/payments/payconfirm-webhook`,
    CALLBACK_SECRET: config.payconfirm.callbackSecret,
    DB_PATH: config.payconfirm.dbPath,
  };

  childProc = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", serverScript], {
    cwd: config.payconfirm.dir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  childProc.stdout.on("data", (d) => {
    const msg = d.toString().trim();
    if (msg) console.log("[PayConfirm]", msg);
  });
  childProc.stderr.on("data", (d) => {
    const msg = d.toString().trim();
    if (msg) console.error("[PayConfirm ERR]", msg);
  });
  childProc.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[PayConfirm] exited with code ${code}`);
    }
    childProc = null;
  });

  for (let i = 0; i < 40; i++) {
    if (await isHealthy()) {
      return { running: true, managed: true, url: config.payconfirm.url };
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error("Timed out waiting for PayConfirm server to become healthy");
}

function stopPayConfirm() {
  if (childProc) {
    try {
      childProc.kill();
    } catch {}
    childProc = null;
  }
}

async function restartPayConfirmWithConfig(newVpa, newMerchantName) {
  if (newVpa) config.payconfirm.vpa = newVpa;
  if (newMerchantName) config.payconfirm.merchantName = newMerchantName;
  stopPayConfirm();
  await new Promise((r) => setTimeout(r, 250));
  return ensurePayConfirmRunning();
}

async function pcFetch(endpoint, options = {}) {
  await ensurePayConfirmRunning();
  const res = await fetch(`${config.payconfirm.url}${endpoint}`, {
    ...options,
    signal: AbortSignal.timeout(8000),
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw fail(res.status, data.error || `PayConfirm gateway error (${res.status})`);
  }
  return data;
}

async function createUpiPayment({ orderId, amount, returnUrl, payer, note }) {
  return pcFetch("/api/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
    body: JSON.stringify({ orderId, amount, returnUrl, payer, note }),
  });
}

async function getUpiPaymentStatus(paymentId) {
  return pcFetch(`/api/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
}

async function simulateIncomingCreditTest({ sms, source = "sms" }) {
  if (config.paymentMode !== "test") {
    throw fail(403, "Test SMS simulation is disabled in live mode");
  }
  return pcFetch("/api/sms", {
    method: "POST",
    headers: { "x-watcher-secret": config.payconfirm.watcherSecret },
    body: JSON.stringify({ sms, receivedAt: Date.now(), source }),
  });
}

async function getPayConfirmAdminPayments() {
  return pcFetch("/api/admin/payments", {
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
  });
}

async function getPayConfirmAdminIncoming() {
  return pcFetch("/api/admin/incoming", {
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
  });
}

async function adminMarkPayConfirmPaid(paymentId, utr = "") {
  return pcFetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/mark-paid`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
    body: JSON.stringify({ utr }),
  });
}

function verifyPayConfirmWebhook(rawBody, signature, timestamp) {
  if (!signature || !timestamp) return false;
  const ageMs = Math.abs(Date.now() - Number(timestamp));
  if (!Number.isFinite(ageMs) || ageMs > 10 * 60 * 1000) return false;
  return verifyHmac(`${timestamp}.${rawBody}`, signature, config.payconfirm.callbackSecret);
}

module.exports = {
  parseCredit,
  isHealthy,
  ensurePayConfirmRunning,
  stopPayConfirm,
  restartPayConfirmWithConfig,
  createUpiPayment,
  getUpiPaymentStatus,
  simulateIncomingCreditTest,
  getPayConfirmAdminPayments,
  getPayConfirmAdminIncoming,
  adminMarkPayConfirmPaid,
  verifyPayConfirmWebhook,
};
