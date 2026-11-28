"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const config = require("../config");
const { verifyHmac } = require("../utils/crypto");
const { fail } = require("../utils/http");

let parseCredit = null;
try {
  ({ parseCredit } = require(path.join(config.payconfirm.dir, "parse.js")));
} catch {
  parseCredit = function fallbackParseCredit(text, opts = {}) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return null;
    const isCredit =
      /\b(credited|received|deposited|paid you|sent you|has sent)\b/i.test(t) ||
      /\bsent\s+(?:Rs\.?|INR|₹)\s*[\d,]+(?:\.\d{1,2})?\s+to\s+you(?:r)?\b/i.test(t);
    if (!isCredit) return null;
    if (/\b(debited|withdrawn|spent|requested|request(?:s|ed)? money)\b|\b(?:you|u) (?:paid|sent)\b/i.test(t)) return null;
    if (opts.accountLast4 && !t.includes(opts.accountLast4)) return null;
    const money = "(?:Rs\\.?|INR|₹)\\s*([\\d,]+(?:\\.\\d{1,2})?)";
    const m = t.match(new RegExp("(?:credited|received|deposited|paid you)\\D{0,25}?" + money, "i")) || t.match(new RegExp(money, "i"));
    if (!m) return null;
    const amountPaise = Math.round(parseFloat(m[1].replace(/,/g, "")) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) return null;
    const u = t.match(/(?:Ref(?:erence)?\.?\s*(?:No\.?|Number)?|UTR|RRN)\s*[:\-]?\s*(\d{12})/i) || t.match(/\b(\d{12})\b/);
    return { amountPaise, utr: u ? u[1] : null };
  };
}

let childProc = null;
let embeddedDb = null;

function getEmbeddedDb() {
  if (!embeddedDb) {
    fs.mkdirSync(path.dirname(config.payconfirm.dbPath), { recursive: true });
    embeddedDb = new DatabaseSync(config.payconfirm.dbPath);
    embeddedDb.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS payments(
        id TEXT PRIMARY KEY, order_id TEXT NOT NULL, base_paise INTEGER NOT NULL, amount_paise INTEGER NOT NULL,
        status TEXT NOT NULL, utr TEXT, return_url TEXT, created_at INTEGER, expires_at INTEGER, paid_at INTEGER,
        paid_by TEXT, callback_state TEXT DEFAULT 'none', callback_tries INTEGER DEFAULT 0, payer TEXT, note TEXT);
      CREATE TABLE IF NOT EXISTS incoming(
        id TEXT PRIMARY KEY, utr TEXT, amount_paise INTEGER, text TEXT, source TEXT, status TEXT, payment_id TEXT, created_at INTEGER);
    `);
  }
  return embeddedDb;
}

function useEmbeddedPayConfirm() {
  if (config.isVercel) return true;
  const serverScript = path.join(config.payconfirm.dir, "server.js");
  return !fs.existsSync(serverScript) && !process.env.PAYCONFIRM_URL_EXTERNAL;
}

function embeddedUpiLink(p) {
  return (
    "upi://pay?" +
    new URLSearchParams({
      pa: config.payconfirm.vpa,
      pn: config.payconfirm.merchantName,
      am: (p.amount_paise / 100).toFixed(2),
      cu: "INR",
      tn: "Order " + p.order_id.slice(0, 20),
    })
  );
}

function embeddedView(p) {
  return {
    paymentId: p.id,
    orderId: p.order_id,
    status: p.status,
    amount: (p.amount_paise / 100).toFixed(2),
    amountPaise: p.amount_paise,
    expiresAt: p.expires_at,
    paidAt: p.paid_at,
    utr: p.utr,
    returnUrl: p.return_url,
    upiLink: embeddedUpiLink(p),
    upiId: config.payconfirm.vpa,
    payUrl: `${config.publicUrl}/#/payment/${p.order_id}`,
  };
}

async function isHealthy(baseUrl = config.payconfirm.url) {
  if (useEmbeddedPayConfirm()) return true;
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
  if (useEmbeddedPayConfirm()) {
    getEmbeddedDb();
    return { running: true, managed: false, embedded: true, url: config.publicUrl };
  }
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
  if (useEmbeddedPayConfirm()) {
    const edb = getEmbeddedDb();
    const now = Date.now();
    edb.prepare("UPDATE payments SET status='expired' WHERE status='pending' AND expires_at<=?").run(now);
    const base = Math.round(Number(amount) * 100);
    const used = new Set(edb.prepare("SELECT amount_paise a FROM payments WHERE status='pending'").all().map((r) => r.a));
    const offs = Array.from({ length: 99 }, (_, i) => i + 1);
    const k = offs.find((o) => !used.has(base + o));
    if (!k) throw fail(503, "Too many open UPI payments for this amount");
    const id = crypto.randomUUID();
    edb
      .prepare(
        "INSERT INTO payments(id,order_id,base_paise,amount_paise,status,return_url,created_at,expires_at,payer,note) VALUES(?,?,?,?,?,?,?,?,?,?)"
      )
      .run(id, orderId, base, base + k, "pending", returnUrl || null, now, now + 15 * 60000, payer || null, note || null);
    return embeddedView(edb.prepare("SELECT * FROM payments WHERE id=?").get(id));
  }
  return pcFetch("/api/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
    body: JSON.stringify({ orderId, amount, returnUrl, payer, note }),
  });
}

async function getUpiPaymentStatus(paymentId) {
  if (useEmbeddedPayConfirm()) {
    const edb = getEmbeddedDb();
    edb.prepare("UPDATE payments SET status='expired' WHERE status='pending' AND expires_at<=?").run(Date.now());
    const row = edb.prepare("SELECT * FROM payments WHERE id=?").get(paymentId);
    if (!row) throw fail(404, "Payment not found");
    return embeddedView(row);
  }
  return pcFetch(`/api/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
}

async function simulateIncomingCreditTest({ sms, source = "sms" }) {
  if (config.paymentMode !== "test") {
    throw fail(403, "Test SMS simulation is disabled in live mode");
  }
  if (useEmbeddedPayConfirm()) {
    const edb = getEmbeddedDb();
    const now = Date.now();
    const p = parseCredit(sms, { accountLast4: source === "sms" ? config.payconfirm.accountLast4 : "" });
    if (!p) return { ignored: true };
    const live = edb.prepare("SELECT * FROM payments WHERE status='pending' AND amount_paise=? AND expires_at>?").all(p.amountPaise, now);
    if (live.length === 1) {
      edb.prepare("UPDATE payments SET status='paid', utr=?, paid_at=?, paid_by='auto' WHERE id=?").run(p.utr, now, live[0].id);
      return { status: "matched", paymentId: live[0].id };
    }
    return { status: "unmatched", paymentId: null };
  }
  return pcFetch("/api/sms", {
    method: "POST",
    headers: { "x-watcher-secret": config.payconfirm.watcherSecret },
    body: JSON.stringify({ sms, receivedAt: Date.now(), source }),
  });
}

async function getPayConfirmAdminPayments() {
  if (useEmbeddedPayConfirm()) {
    return getEmbeddedDb()
      .prepare("SELECT * FROM payments ORDER BY created_at DESC LIMIT 100")
      .all()
      .map((x) => ({ ...embeddedView(x), createdAt: x.created_at, paidBy: x.paid_by, payer: x.payer, note: x.note }));
  }
  return pcFetch("/api/admin/payments", {
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
  });
}

async function getPayConfirmAdminIncoming() {
  if (useEmbeddedPayConfirm()) {
    return getEmbeddedDb()
      .prepare("SELECT id,utr,amount_paise amountPaise,text,source,status,payment_id paymentId,created_at createdAt FROM incoming ORDER BY created_at DESC LIMIT 100")
      .all();
  }
  return pcFetch("/api/admin/incoming", {
    headers: { Authorization: `Bearer ${config.payconfirm.apiKey}` },
  });
}

async function adminMarkPayConfirmPaid(paymentId, utr = "") {
  if (useEmbeddedPayConfirm()) {
    const u = /^\d{12}$/.test(utr || "") ? utr : null;
    const r = getEmbeddedDb()
      .prepare("UPDATE payments SET status='paid', utr=?, paid_at=?, paid_by='admin' WHERE id=? AND status IN ('pending','expired')")
      .run(u, Date.now(), paymentId);
    if (!r.changes) throw fail(404, "Payment not found or already paid");
    return { ok: true };
  }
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

async function handleDirectSms(text, source = "sms") {
  const edb = getEmbeddedDb();
  const now = Date.now();
  const p = parseCredit(text, { accountLast4: source === "sms" ? config.payconfirm.accountLast4 : "" });
  if (!p) return { ignored: true };
  const live = edb.prepare("SELECT * FROM payments WHERE status='pending' AND amount_paise=? AND expires_at>?").all(p.amountPaise, now);
  let status = "unmatched";
  let paymentId = null;
  if (live.length === 1) {
    paymentId = live[0].id;
    status = "matched";
    edb.prepare("UPDATE payments SET status='paid', utr=?, paid_at=?, paid_by='auto' WHERE id=?").run(p.utr, now, paymentId);
  } else if (live.length > 1) {
    status = "ambiguous";
  }
  const incId = p.utr ? "u" + p.utr : "h" + crypto.createHash("sha256").update(String(text) + "|" + now).digest("hex").slice(0, 32);
  edb.prepare("INSERT OR IGNORE INTO incoming VALUES(?,?,?,?,?,?,?,?)").run(incId, p.utr, p.amountPaise, String(text).slice(0, 1000), source, status, paymentId, now);
  return { status, paymentId, utr: p.utr };
}

module.exports = {
  parseCredit,
  isHealthy,
  ensurePayConfirmRunning,
  stopPayConfirm,
  restartPayConfirmWithConfig,
  handleDirectSms,
  createUpiPayment,
  getUpiPaymentStatus,
  simulateIncomingCreditTest,
  getPayConfirmAdminPayments,
  getPayConfirmAdminIncoming,
  adminMarkPayConfirmPaid,
  verifyPayConfirmWebhook,
};
