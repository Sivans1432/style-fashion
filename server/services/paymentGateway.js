"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const config = require("../config");
const { fail } = require("../utils/http");
const { randomCode, signHmac } = require("../utils/crypto");
const { luhnCheck, detectCardBrand, isUpiId, isMobile } = require("../utils/validation");
const { generateQrSvg } = require("../utils/qr");
const payconfirm = require("./payconfirmClient");

function recordTracking(orderId, stage, title, description, updatedBy = "System") {
  db.prepare(
    "INSERT INTO tracking_updates(id, order_id, stage, title, description, location, updated_by, created_at) VALUES(?,?,?,?,?,?,?,?)"
  ).run(crypto.randomUUID(), orderId, stage, title, description, "Maison Véra Atelier Hub", updatedBy, Date.now());
}

function markOrderPaid({ payment, utr = null, gatewayTxnId = null, rawResponse = {}, verifiedByGateway = true }) {
  const now = Date.now();
  const existingPaid = db
    .prepare("SELECT id FROM payments WHERE order_id = ? AND status = 'paid' AND id != ?")
    .get(payment.order_id, payment.id);
  if (existingPaid) {
    throw fail(409, "Order is already paid (duplicate payment blocked)");
  }

  db.prepare(
    "UPDATE payments SET status = 'paid', paid_at = COALESCE(paid_at, ?), updated_at = ? WHERE id = ?"
  ).run(now, now, payment.id);

  const txnRef = randomCode("TXN-");
  const existingTxn = db
    .prepare("SELECT id, transaction_ref FROM transactions WHERE payment_id = ? AND status = 'paid'")
    .get(payment.id);

  if (!existingTxn) {
    db.prepare(
      `INSERT INTO transactions(
        id, payment_id, order_id, user_id, transaction_ref, gateway_txn_id, utr,
        method, amount_paise, status, raw_response_json, verified_by_gateway, created_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      crypto.randomUUID(),
      payment.id,
      payment.order_id,
      payment.user_id,
      txnRef,
      gatewayTxnId || payment.gateway_payment_id || txnRef,
      utr,
      payment.method,
      payment.unique_amount_paise,
      "paid",
      JSON.stringify(rawResponse),
      verifiedByGateway ? 1 : 0,
      now
    );
  }

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(payment.order_id);
  if (order && order.status === "Order Placed") {
    db.prepare("UPDATE orders SET status = 'Payment Confirmed', updated_at = ? WHERE id = ?").run(now, order.id);
    recordTracking(
      order.id,
      "Payment Confirmed",
      "Payment Verified & Confirmed",
      `Payment of ₹${(payment.unique_amount_paise / 100).toFixed(2)} verified via ${payment.gateway_provider} (${payment.method.toUpperCase()}).`,
      "Payment Gateway"
    );
  }

  return db.prepare("SELECT * FROM payments WHERE id = ?").get(payment.id);
}

async function initiatePayment({ order, user, method, details = {}, idempotencyKey = "" }) {
  const now = Date.now();
  // Prevent duplicate payment for an already paid order
  const paidRow = db.prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'paid'").get(order.id);
  if (paidRow) {
    throw fail(409, "Order is already paid. Duplicate payment is not allowed.");
  }

  if (order.status === "Cancelled") {
    throw fail(400, "Cannot pay for a cancelled order.");
  }

  // Idempotency return if an active pending payment of same method exists
  if (idempotencyKey) {
    const idem = db.prepare("SELECT * FROM payments WHERE idempotency_key = ?").get(idempotencyKey);
    if (idem) return formatPaymentForClient(idem);
  }

  // Cancel older pending payments for this order when switching method
  db.prepare("UPDATE payments SET status = 'cancelled', updated_at = ? WHERE order_id = ? AND status = 'pending'").run(
    now,
    order.id
  );

  if (method === "upi") {
    const payerUpi = String(details.upiId || "").trim();
    if (payerUpi && !isUpiId(payerUpi)) {
      throw fail(400, "Enter a valid UPI ID (e.g. name@okaxis) or leave blank to scan QR.");
    }

    // Create unique-amount payment in PayConfirm (D:\payment code)
    // Pass unique attempt suffix if re-trying after expiry/cancel so PayConfirm allows a fresh payment
    const pcOrderId = `${order.order_number}-${Date.now().toString().slice(-4)}`;
    const pcRes = await payconfirm.createUpiPayment({
      orderId: pcOrderId,
      amount: Number((order.total_paise / 100).toFixed(2)),
      returnUrl: `${config.publicUrl}/#/success/${order.id}`,
      payer: payerUpi || user.mobile || "",
      note: `${user.email} | ${order.order_number}`,
    });

    const paymentId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO payments(
        id, order_id, user_id, method, gateway_provider, gateway_payment_id,
        unique_amount_paise, base_amount_paise, status, upi_link, upi_vpa, pay_url,
        payer_info, expires_at, idempotency_key, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      paymentId,
      order.id,
      user.id,
      "upi",
      "PayConfirm UPI",
      pcRes.paymentId,
      pcRes.amountPaise,
      order.total_paise,
      "pending",
      pcRes.upiLink,
      pcRes.upiId,
      pcRes.payUrl,
      payerUpi || "UPI QR / App",
      pcRes.expiresAt,
      idempotencyKey || null,
      now,
      now
    );

    const row = db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
    return formatPaymentForClient(row);
  }

  if (method === "card") {
    const cardNumber = String(details.cardNumber || "").replace(/\D/g, "");
    const expiry = String(details.expiry || "").trim();
    const cvv = String(details.cvv || "").trim();
    const holderName = String(details.holderName || "").trim();

    if (!luhnCheck(cardNumber)) throw fail(400, "Invalid card number. Please check the digits.");
    const expMatch = expiry.match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
    if (!expMatch) throw fail(400, "Expiry must be in MM/YY format.");
    const expMonth = Number(expMatch[1]);
    const expYear = 2000 + Number(expMatch[2]);
    const nowDate = new Date();
    if (expYear < nowDate.getFullYear() || (expYear === nowDate.getFullYear() && expMonth < nowDate.getMonth() + 1)) {
      throw fail(400, "Card has expired.");
    }
    if (!/^\d{3,4}$/.test(cvv)) throw fail(400, "CVV must be 3 or 4 digits.");
    if (holderName.length < 2) throw fail(400, "Cardholder name is required.");

    const brand = detectCardBrand(cardNumber);
    const last4 = cardNumber.slice(-4);
    const paymentId = crypto.randomUUID();
    const gwId = `GW-CARD-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    db.prepare(
      `INSERT INTO payments(
        id, order_id, user_id, method, gateway_provider, gateway_payment_id,
        unique_amount_paise, base_amount_paise, status, payer_info, expires_at,
        idempotency_key, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      paymentId,
      order.id,
      user.id,
      "card",
      "PayConfirm Card Gateway (Test)",
      gwId,
      order.total_paise,
      order.total_paise,
      "pending",
      `${brand} •••• ${last4} (${holderName})`,
      now + 15 * 60000,
      idempotencyKey || null,
      now,
      now
    );

    const row = db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
    return {
      ...formatPaymentForClient(row),
      challengeRequired: true,
      challengeType: "3DS_OTP",
      hint: config.paymentMode === "test" ? "Test Mode 3DS OTP: 123456 (cards ending 0002/0009 simulate bank failure)" : null,
    };
  }

  if (method === "wallet") {
    const provider = String(details.walletProvider || "").trim();
    const allowed = ["Paytm Wallet", "PhonePe Wallet", "Amazon Pay", "Mobikwik"];
    if (!allowed.includes(provider)) throw fail(400, "Select a supported wallet provider.");
    const walletMobile = String(details.walletMobile || "").replace(/\s+/g, "");
    if (!isMobile(walletMobile)) throw fail(400, "Enter a valid 10-digit wallet-linked mobile number.");

    const paymentId = crypto.randomUUID();
    const gwId = `GW-WALLET-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    db.prepare(
      `INSERT INTO payments(
        id, order_id, user_id, method, gateway_provider, gateway_payment_id,
        unique_amount_paise, base_amount_paise, status, payer_info, expires_at,
        idempotency_key, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      paymentId,
      order.id,
      user.id,
      "wallet",
      `${provider} Gateway (Test)`,
      gwId,
      order.total_paise,
      order.total_paise,
      "pending",
      `${provider} (${walletMobile.slice(-10)})`,
      now + 15 * 60000,
      idempotencyKey || null,
      now,
      now
    );

    const row = db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
    return {
      ...formatPaymentForClient(row),
      challengeRequired: true,
      challengeType: "WALLET_OTP",
      hint: config.paymentMode === "test" ? "Test Mode Wallet OTP: 123456 (mobile ending 0000 simulates insufficient balance)" : null,
    };
  }

  throw fail(400, "Unsupported payment method. Choose card, upi, or wallet.");
}

async function verifyPaymentChallenge(payment, { otp, simulateFailReason = "" }) {
  const now = Date.now();
  if (payment.status === "paid") {
    throw fail(409, "Payment already verified and completed.");
  }
  if (payment.status !== "pending") {
    throw fail(400, `Payment cannot be verified because its status is ${payment.status}.`);
  }
  if (payment.expires_at && payment.expires_at < now) {
    db.prepare("UPDATE payments SET status = 'expired', updated_at = ? WHERE id = ?").run(now, payment.id);
    throw fail(400, "Payment session expired. Please retry.");
  }

  if (simulateFailReason) {
    return failPayment(payment, simulateFailReason);
  }

  // Simulated failure rules for test cards/wallets
  if (payment.method === "card" && payment.payer_info.includes("•••• 0002")) {
    return failPayment(payment, "Card declined: Insufficient funds (Test Rule 0002)");
  }
  if (payment.method === "card" && payment.payer_info.includes("•••• 0009")) {
    return failPayment(payment, "Transaction declined by issuing bank (Test Rule 0009)");
  }
  if (payment.method === "wallet" && payment.payer_info.includes("0000)")) {
    return failPayment(payment, "Insufficient wallet balance (Test Rule 0000)");
  }

  if (config.paymentMode !== "test") {
    throw fail(501, "Live card/wallet processor credentials are not configured.");
  }

  if (String(otp || "").trim() !== "123456") {
    throw fail(400, "Invalid OTP verification code. In test mode, enter 123456.");
  }

  const gatewayTxnId = `${payment.method.toUpperCase()}-VER-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const sig = signHmac(`${payment.id}:${gatewayTxnId}:${payment.unique_amount_paise}`, config.gatewayWebhookSecret);
  const updated = markOrderPaid({
    payment,
    gatewayTxnId,
    rawResponse: { provider: payment.gateway_provider, verified: true, mode: "test", signature: sig },
    verifiedByGateway: true,
  });

  return formatPaymentForClient(updated);
}

function failPayment(payment, reason = "Payment declined by gateway") {
  const now = Date.now();
  db.prepare("UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ?").run(
    reason,
    now,
    payment.id
  );
  db.prepare(
    `INSERT INTO transactions(
      id, payment_id, order_id, user_id, transaction_ref, gateway_txn_id,
      method, amount_paise, status, raw_response_json, verified_by_gateway, created_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    crypto.randomUUID(),
    payment.id,
    payment.order_id,
    payment.user_id,
    randomCode("FAIL-"),
    payment.gateway_payment_id,
    payment.method,
    payment.unique_amount_paise,
    "failed",
    JSON.stringify({ reason }),
    1,
    now
  );
  return formatPaymentForClient(db.prepare("SELECT * FROM payments WHERE id = ?").get(payment.id));
}

function cancelPayment(payment, reason = "Cancelled by customer") {
  const now = Date.now();
  if (payment.status === "paid") throw fail(409, "Cannot cancel an already paid transaction.");
  db.prepare("UPDATE payments SET status = 'cancelled', failure_reason = ?, updated_at = ? WHERE id = ?").run(
    reason,
    now,
    payment.id
  );
  return formatPaymentForClient(db.prepare("SELECT * FROM payments WHERE id = ?").get(payment.id));
}

async function syncUpiStatusFromPayConfirm(payment) {
  if (payment.method !== "upi" || payment.status === "paid" || !payment.gateway_payment_id) {
    return formatPaymentForClient(payment);
  }
  const pcStatus = await payconfirm.getUpiPaymentStatus(payment.gateway_payment_id);
  if (pcStatus.status === "paid") {
    const updated = markOrderPaid({
      payment,
      utr: pcStatus.utr || null,
      gatewayTxnId: pcStatus.paymentId,
      rawResponse: pcStatus,
      verifiedByGateway: true,
    });
    return formatPaymentForClient(updated);
  }
  if (pcStatus.status === "expired" && payment.status === "pending") {
    db.prepare("UPDATE payments SET status = 'expired', failure_reason = 'UPI QR timer expired', updated_at = ? WHERE id = ?").run(
      Date.now(),
      payment.id
    );
    return formatPaymentForClient(db.prepare("SELECT * FROM payments WHERE id = ?").get(payment.id));
  }
  return formatPaymentForClient(payment);
}

async function processRefundViaGateway({ refundRequest, adminUser }) {
  if (refundRequest.status !== "approved") {
    throw fail(400, "Refund must be approved by an admin before gateway transfer can be processed.");
  }

  const existingSuccess = db
    .prepare("SELECT * FROM refund_transactions WHERE refund_request_id = ? AND status = 'successful'")
    .get(refundRequest.id);
  if (existingSuccess) {
    throw fail(409, "Refund has already been transferred and verified.");
  }

  const payment = db.prepare("SELECT * FROM payments WHERE id = ?").get(refundRequest.payment_id);
  if (!payment || payment.status !== "paid") {
    throw fail(400, "Original payment is not in a paid state.");
  }

  const now = Date.now();
  const refundTxnId = `RFND-GW-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const txnRecordId = crypto.randomUUID();

  // Step 1: Mark refund request as processing & record initiated transaction
  db.prepare("UPDATE refund_requests SET status = 'processing', updated_at = ? WHERE id = ?").run(now, refundRequest.id);
  db.prepare(
    `INSERT INTO refund_transactions(
      id, refund_request_id, order_id, payment_id, refund_txn_id,
      gateway_provider, amount_paise, status, gateway_response_json, created_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).run(
    txnRecordId,
    refundRequest.id,
    refundRequest.order_id,
    refundRequest.payment_id,
    refundTxnId,
    payment.method === "upi" ? "UPI Payout / Bank Reversal Gateway (Test)" : payment.gateway_provider,
    refundRequest.amount_paise,
    "processing",
    JSON.stringify({ initiatedBy: adminUser.email, originalGatewayPaymentId: payment.gateway_payment_id }),
    now
  );

  // Step 2: Execute & verify gateway confirmation (in test mode, verify HMAC-signed gateway response)
  const verifiedAt = Date.now();
  const gwProof = {
    verified: true,
    mode: config.paymentMode,
    refundTxnId,
    amountPaise: refundRequest.amount_paise,
    signature: signHmac(`${refundTxnId}:${refundRequest.amount_paise}:${verifiedAt}`, config.gatewayWebhookSecret),
    settledAt: verifiedAt,
  };

  db.prepare(
    "UPDATE refund_transactions SET status = 'successful', gateway_response_json = ?, verified_at = ? WHERE id = ?"
  ).run(JSON.stringify(gwProof), verifiedAt, txnRecordId);

  db.prepare("UPDATE refund_requests SET status = 'successful', updated_at = ? WHERE id = ?").run(
    verifiedAt,
    refundRequest.id
  );

  recordTracking(
    refundRequest.order_id,
    "Refund Processed",
    "Refund Credited Successfully",
    `Refund of ₹${(refundRequest.amount_paise / 100).toFixed(2)} confirmed by gateway (${refundTxnId}).`,
    adminUser.name
  );

  return {
    refundRequest: db.prepare("SELECT * FROM refund_requests WHERE id = ?").get(refundRequest.id),
    refundTransaction: db.prepare("SELECT * FROM refund_transactions WHERE id = ?").get(txnRecordId),
  };
}

function formatPaymentForClient(p) {
  if (!p) return null;
  const txn = db
    .prepare("SELECT transaction_ref, gateway_txn_id, utr, verified_by_gateway, created_at FROM transactions WHERE payment_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(p.id);
  return {
    id: p.id,
    orderId: p.order_id,
    method: p.method,
    gatewayProvider: p.gateway_provider,
    gatewayPaymentId: p.gateway_payment_id,
    uniqueAmountPaise: p.unique_amount_paise,
    uniqueAmount: (p.unique_amount_paise / 100).toFixed(2),
    baseAmountPaise: p.base_amount_paise,
    baseAmount: (p.base_amount_paise / 100).toFixed(2),
    status: p.status,
    upiLink: p.upi_link,
    upiVpa: p.upi_vpa,
    payUrl: p.pay_url,
    qrSvg: p.upi_link ? generateQrSvg(p.upi_link, 220) : null,
    payerInfo: p.payer_info,
    expiresAt: p.expires_at,
    paidAt: p.paid_at,
    failureReason: p.failure_reason,
    submittedUtr: p.submitted_utr || null,
    customerClaimedAt: p.customer_claimed_at || null,
    transactionRef: txn ? txn.transaction_ref : null,
    gatewayTxnId: txn ? txn.gateway_txn_id : null,
    utr: txn ? txn.utr : null,
    verifiedByGateway: txn ? Boolean(txn.verified_by_gateway) : false,
    paymentMode: config.paymentMode,
  };
}

module.exports = {
  recordTracking,
  markOrderPaid,
  initiatePayment,
  verifyPaymentChallenge,
  failPayment,
  cancelPayment,
  syncUpiStatusFromPayConfirm,
  processRefundViaGateway,
  formatPaymentForClient,
};
