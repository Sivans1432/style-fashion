"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const config = require("../config");
const { fail, sendJson, readJsonBody, readRawBody } = require("../utils/http");
const { requireAuth } = require("../middleware/auth");
const payconfirm = require("../services/payconfirmClient");
const gateway = require("../services/paymentGateway");
const { verifyUpiDetails } = require("../services/upiDirectory");

const { timingSafeEq } = require("../utils/crypto");

async function handlePaymentRoutes(req, res, pathname) {
  const method = req.method;

  // Direct /api/sms endpoint for cloud deployments (Render/Vercel/VPS)
  if (method === "POST" && pathname === "/api/sms") {
    if (!timingSafeEq(req.headers["x-watcher-secret"] || "", config.payconfirm.watcherSecret)) {
      throw fail(401, "Unauthorized watcher secret.");
    }
    const body = await readJsonBody(req);
    const result = await payconfirm.handleDirectSms(body.sms, body.source === "notification" ? "notification" : "sms");
    if (result.paymentId) {
      const payment = db.prepare("SELECT * FROM payments WHERE gateway_payment_id = ?").get(result.paymentId);
      if (payment && payment.status !== "paid") {
        gateway.markOrderPaid({
          payment,
          utr: result.utr || null,
          gatewayTxnId: result.paymentId,
          rawResponse: result,
          verifiedByGateway: true,
        });
      }
    }
    sendJson(res, 200, result);
    return true;
  }

  // Signed Webhook from D:\payment code (PayConfirm)
  if (method === "POST" && pathname === "/api/payments/payconfirm-webhook") {
    const rawBody = await readRawBody(req);
    const sig = req.headers["x-payconfirm-signature"] || "";
    const ts = req.headers["x-payconfirm-timestamp"] || "";

    if (!payconfirm.verifyPayConfirmWebhook(rawBody, sig, ts)) {
      throw fail(401, "Invalid PayConfirm webhook signature.");
    }

    const event = JSON.parse(rawBody || "{}");
    if (event.event === "payment.paid" && event.paymentId) {
      const payment = db.prepare("SELECT * FROM payments WHERE gateway_payment_id = ?").get(event.paymentId);
      if (payment && payment.status !== "paid") {
        gateway.markOrderPaid({
          payment,
          utr: event.utr || null,
          gatewayTxnId: event.paymentId,
          rawResponse: event,
          verifiedByGateway: true,
        });
      }
    }
    sendJson(res, 200, { received: true });
    return true;
  }

  if (method === "POST" && pathname === "/api/payments/verify-upi") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const result = await verifyUpiDetails(body.upiId, user);
    sendJson(res, result.validFormat ? 200 : 400, result);
    return true;
  }

  if (method === "POST" && pathname === "/api/payments/initiate") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const order = db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(body.orderId, user.id);
    if (!order) throw fail(404, "Order not found.");

    const result = await gateway.initiatePayment({
      order,
      user,
      method: String(body.method || "").toLowerCase(),
      details: body.details || {},
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : "",
    });
    const reqHost = String(req.headers.host || "").split(":")[0];
    if (reqHost && reqHost !== "127.0.0.1" && reqHost !== "localhost" && result.payUrl) {
      result.payUrl = result.payUrl.replace(/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)/, `http://${reqHost}$2`);
    }
    sendJson(res, 201, { payment: result });
    return true;
  }

  if (method === "GET" && pathname === "/api/payments/history") {
    const user = requireAuth(req);
    const rows = db
      .prepare(
        `SELECT t.*, o.order_number, p.gateway_provider
         FROM transactions t
         JOIN orders o ON o.id = t.order_id
         JOIN payments p ON p.id = t.payment_id
         WHERE t.user_id = ?
         ORDER BY t.created_at DESC`
      )
      .all(user.id);
    sendJson(res, 200, { transactions: rows });
    return true;
  }

  let match;
  if (method === "POST" && (match = pathname.match(/^\/api\/payments\/([^/]+)\/verify-challenge$/))) {
    const user = requireAuth(req);
    const payment = db.prepare("SELECT * FROM payments WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!payment) throw fail(404, "Payment session not found.");
    const body = await readJsonBody(req);
    const updated = await gateway.verifyPaymentChallenge(payment, {
      otp: body.otp,
      simulateFailReason: body.simulateFailReason || "",
    });
    sendJson(res, 200, { payment: updated });
    return true;
  }

  if (method === "GET" && (match = pathname.match(/^\/api\/payments\/([^/]+)\/status$/))) {
    const user = requireAuth(req);
    const payment = db.prepare("SELECT * FROM payments WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!payment) throw fail(404, "Payment session not found.");
    const synced = await gateway.syncUpiStatusFromPayConfirm(payment);
    sendJson(res, 200, { payment: synced });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/payments\/([^/]+)\/submit-utr$/))) {
    const user = requireAuth(req);
    const payment = db.prepare("SELECT * FROM payments WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!payment || payment.method !== "upi") throw fail(404, "UPI payment session not found.");
    if (payment.status === "paid") throw fail(409, "This payment is already verified and paid.");
    if (payment.status === "cancelled" || payment.status === "expired") {
      throw fail(400, "This payment session is closed. Please start a fresh payment.");
    }
    if (payment.expires_at && payment.expires_at < Date.now()) {
      throw fail(400, "This UPI QR has expired. Please generate a new QR.");
    }
    if (payment.submitted_utr) {
      throw fail(409, `UTR ${payment.submitted_utr} is already submitted for verification.`);
    }

    const body = await readJsonBody(req);
    const utr = String(body.utr || "").replace(/\s+/g, "").trim();
    if (!/^\d{12}$/.test(utr)) {
      throw fail(400, "Please enter a valid 12-digit UTR / UPI Ref No (e.g. 221542714927).");
    }
    if (/^(\d)\1{11}$/.test(utr) || utr === "123456789012" || utr === "012345678901") {
      throw fail(400, "Rejected obvious test/fake UTR pattern. Enter the real 12-digit Ref No from your UPI receipt.");
    }

    const usedUtr = db.prepare("SELECT id FROM transactions WHERE utr = ? AND status = 'paid'").get(utr);
    if (usedUtr) {
      throw fail(409, "This 12-digit UTR has already been used for a verified payment.");
    }
    const pendingSameUtr = db
      .prepare("SELECT id FROM payments WHERE submitted_utr = ? AND id != ? AND status = 'pending'")
      .get(utr, payment.id);
    if (pendingSameUtr) {
      throw fail(409, "This UTR is already under verification on another order.");
    }

    db.prepare("UPDATE payments SET submitted_utr = ?, updated_at = ? WHERE id = ?").run(utr, Date.now(), payment.id);
    const updated = db.prepare("SELECT * FROM payments WHERE id = ?").get(payment.id);
    sendJson(res, 200, {
      ok: true,
      message: "UTR submitted! Waiting for Admin verification.",
      payment: gateway.formatPaymentForClient(updated),
    });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/payments\/([^/]+)\/test-upi-credit$/))) {
    const user = requireAuth(req);
    if (config.nodeEnv !== "test") {
      throw fail(403, "Simulated UPI credit is disabled. Only genuine PayConfirm watcher/webhook confirmations are accepted.");
    }
    const payment = db.prepare("SELECT * FROM payments WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!payment || payment.method !== "upi") throw fail(404, "UPI payment session not found.");
    if (payment.status === "paid") throw fail(409, "Payment already confirmed.");

    const body = await readJsonBody(req);
    const source = body.source === "notification" ? "notification" : "sms";
    const exactAmount = (payment.unique_amount_paise / 100).toFixed(2);
    const utr = String(crypto.randomInt(100000000000, 999999999999));
    const last4 = config.payconfirm.accountLast4 || "1234";
    const text =
      source === "notification"
        ? `Received ₹${exactAmount} from ${user.name}`
        : `Dear Customer, A/c X${last4} credited by Rs.${exactAmount} on 28Nov26 transfer from UPI (Ref No ${utr})`;

    const pcResult = await payconfirm.simulateIncomingCreditTest({ sms: text, source });
    const synced = await gateway.syncUpiStatusFromPayConfirm(payment);
    sendJson(res, 200, { payconfirmMatch: pcResult, payment: synced });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/payments\/([^/]+)\/fail$/))) {
    const user = requireAuth(req);
    const payment = db.prepare("SELECT * FROM payments WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!payment) throw fail(404, "Payment session not found.");
    const body = await readJsonBody(req);
    const updated = gateway.failPayment(payment, String(body.reason || "Payment failed at gateway"));
    sendJson(res, 200, { payment: updated });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/payments\/([^/]+)\/cancel$/))) {
    const user = requireAuth(req);
    const payment = db.prepare("SELECT * FROM payments WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!payment) throw fail(404, "Payment session not found.");
    const body = await readJsonBody(req);
    const updated = gateway.cancelPayment(payment, String(body.reason || "Cancelled by user"));
    sendJson(res, 200, { payment: updated });
    return true;
  }

  return false;
}

module.exports = { handlePaymentRoutes };
