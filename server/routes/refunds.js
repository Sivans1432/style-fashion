"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const { fail, sendJson, readJsonBody } = require("../utils/http");
const { requireAuth } = require("../middleware/auth");
const { recordTracking } = require("../services/paymentGateway");

function formatRefundRow(r) {
  const txns = db
    .prepare("SELECT * FROM refund_transactions WHERE refund_request_id = ? ORDER BY created_at DESC")
    .all(r.id);
  return {
    id: r.id,
    refundNumber: r.refund_number,
    orderId: r.order_id,
    orderNumber: r.order_number || "",
    paymentId: r.payment_id,
    paymentMethod: r.payment_method || "",
    userId: r.user_id,
    customerName: r.customer_name || "",
    customerEmail: r.customer_email || "",
    amountPaise: r.amount_paise,
    amount: Number((r.amount_paise / 100).toFixed(2)),
    reason: r.reason,
    status: r.status,
    adminNote: r.admin_note || "",
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    transactions: txns.map((t) => ({
      id: t.id,
      refundTxnId: t.refund_txn_id,
      gatewayProvider: t.gateway_provider,
      amountPaise: t.amount_paise,
      amount: Number((t.amount_paise / 100).toFixed(2)),
      status: t.status,
      verifiedAt: t.verified_at,
      createdAt: t.created_at,
    })),
  };
}

async function handleRefundRoutes(req, res, pathname) {
  const method = req.method;

  if (method === "GET" && pathname === "/api/refunds") {
    const user = requireAuth(req);
    const rows = db
      .prepare(
        `SELECT rr.*, o.order_number, p.method AS payment_method
         FROM refund_requests rr
         JOIN orders o ON o.id = rr.order_id
         JOIN payments p ON p.id = rr.payment_id
         WHERE rr.user_id = ?
         ORDER BY rr.created_at DESC`
      )
      .all(user.id);
    sendJson(res, 200, { refunds: rows.map(formatRefundRow) });
    return true;
  }

  if (method === "POST" && pathname === "/api/refunds") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const orderId = String(body.orderId || "");
    const reason = String(body.reason || "").trim();

    if (reason.length < 5) throw fail(400, "Please provide a reason for your refund request (min 5 characters).");

    const order = db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(orderId, user.id);
    if (!order) throw fail(404, "Order not found.");

    const paidPayment = db
      .prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 1")
      .get(order.id);
    if (!paidPayment) {
      throw fail(400, "Refunds can only be requested for orders with verified completed payments.");
    }

    if (!["Cancelled", "Delivered", "Payment Confirmed", "Processing"].includes(order.status)) {
      throw fail(400, `Order in status '${order.status}' is not eligible for refund right now. Cancel or wait for delivery.`);
    }

    const existing = db
      .prepare("SELECT id, status FROM refund_requests WHERE order_id = ? AND status IN ('pending', 'approved', 'processing', 'successful')")
      .get(order.id);
    if (existing) {
      throw fail(409, `A refund request (${existing.status}) already exists for this order.`);
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const refundNumber = `RFD-${crypto.randomInt(100000, 999999)}`;

    db.prepare(
      `INSERT INTO refund_requests(
        id, refund_number, order_id, payment_id, user_id, amount_paise, reason, status, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,'pending',?,?)`
    ).run(id, refundNumber, order.id, paidPayment.id, user.id, paidPayment.unique_amount_paise, reason.slice(0, 500), now, now);

    recordTracking(
      order.id,
      "Refund Requested",
      "Refund Request Submitted",
      `Customer requested a refund of ₹${(paidPayment.unique_amount_paise / 100).toFixed(2)}. Reason: ${reason}`,
      user.name
    );

    const row = db
      .prepare(
        `SELECT rr.*, o.order_number, p.method AS payment_method
         FROM refund_requests rr
         JOIN orders o ON o.id = rr.order_id
         JOIN payments p ON p.id = rr.payment_id
         WHERE rr.id = ?`
      )
      .get(id);
    sendJson(res, 201, { refund: formatRefundRow(row) });
    return true;
  }

  return false;
}

module.exports = { handleRefundRoutes, formatRefundRow };
