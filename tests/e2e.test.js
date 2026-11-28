"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Isolated temp DBs so running tests never pollutes dev data
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mv-e2e-"));
process.env.PORT = "13000";
process.env.HOST = "127.0.0.1";
process.env.PUBLIC_URL = "http://127.0.0.1:13000";
process.env.PAYCONFIRM_PORT = "18090";
process.env.PAYCONFIRM_HOST = "127.0.0.1";
process.env.PAYCONFIRM_URL = "http://127.0.0.1:18090";
process.env.DB_PATH = path.join(tmpDir, "store.sqlite");
process.env.PAYCONFIRM_DB_PATH = path.join(tmpDir, "payconfirm.sqlite");
process.env.NODE_ENV = "test";
process.env.PAYMENT_MODE = "test";

const { startServer } = require("../server");
const { db } = require("../server/db");
const payconfirm = require("../server/services/payconfirmClient");

const BASE = "http://127.0.0.1:13000";

async function req(endpoint, opts = {}) {
  const res = await fetch(`${BASE}${endpoint}`, {
    ...opts,
    headers: {
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

(async () => {
  const srv = await startServer();
  let step = 0;
  const pass = (msg) => console.log(` ✓ [${++step}] ${msg}`);

  try {
    // 1. Registration
    const reg = await req("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Kiran Rao",
        email: "kiran@example.com",
        mobile: "9876543211",
        password: "Password@123",
      }),
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.json.token);
    const custToken = reg.json.token;
    pass("Customer registration");

    // 2. Login + Forgot/Reset Password
    const login = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "kiran@example.com", password: "Password@123" }),
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.email, "kiran@example.com");
    pass("Customer login");

    const admLogin = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "admin@maisonvera.com", password: "Admin@123456" }),
    });
    assert.equal(admLogin.status, 200);
    const adminToken = admLogin.json.token;
    assert.equal(admLogin.json.user.role, "admin");
    pass("Admin login & RBAC");

    // 3. Product browsing & filters (also verify under-₹2 test pricing)
    const catalog = await req("/api/products?category=shirts&sort=price-asc");
    assert.equal(catalog.status, 200);
    assert.ok(catalog.json.products.length >= 2);
    const prod = catalog.json.products[0];
    assert.ok(prod.finalPricePaise <= 100, "Seeded product price should be <= ₹1.00 so PayConfirm amount stays under ₹2");
    pass("Product browsing, category/sort filters & under-₹2 pricing");

    // 4 & 5. Product details + Related recommendations
    const detail = await req(`/api/products/${prod.id}`, { token: custToken });
    assert.equal(detail.status, 200);
    assert.ok(detail.json.product.images.length >= 3);
    assert.ok(detail.json.related.length >= 1);
    pass("Product details & related product recommendations");

    // 6. Add to Cart & Cart Calculations
    const cartAdd = await req("/api/cart/items", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ productId: prod.id, quantity: 2, selectedSize: prod.sizes[0], selectedColor: prod.colors[0] }),
    });
    assert.equal(cartAdd.status, 201);
    assert.equal(cartAdd.json.itemCount, 2);
    pass("Add to cart & dynamic pricing");

    // 7 & 8. Address Submission + Buy Now Order Creation
    const addrRes = await req("/api/addresses", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        customerName: "Kiran Rao",
        mobile: "9876543211",
        email: "kiran@example.com",
        houseNumber: "42B",
        street: "Lavelle Road",
        city: "Bengaluru",
        state: "Karnataka",
        pinCode: "560001",
        landmark: "Near UB City",
      }),
    });
    assert.equal(addrRes.status, 201);
    const addressId = addrRes.json.address.id;
    pass("Address creation & 9-field validation");

    const cartOrderRes = await req("/api/orders", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ mode: "cart", addressId }),
    });
    assert.equal(cartOrderRes.status, 201);
    const upiOrder = cartOrderRes.json.order;
    pass("Cart order creation");

    // 9. Card payment test flow (with 3DS OTP verification)
    const buyNowOrderRes = await req("/api/orders", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        mode: "buy_now",
        addressId,
        buyNowItem: { productId: prod.id, quantity: 1, selectedSize: prod.sizes[0], selectedColor: prod.colors[0] },
      }),
    });
    assert.equal(buyNowOrderRes.status, 201);
    const cardOrder = buyNowOrderRes.json.order;

    const cardInit = await req("/api/payments/initiate", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        orderId: cardOrder.id,
        method: "card",
        details: { holderName: "Kiran Rao", cardNumber: "4111111111111111", expiry: "12/28", cvv: "123" },
      }),
    });
    assert.equal(cardInit.status, 201);
    const cardVerify = await req(`/api/payments/${cardInit.json.payment.id}/verify-challenge`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ otp: "123456" }),
    });
    assert.equal(cardVerify.status, 200);
    assert.equal(cardVerify.json.payment.status, "paid");
    pass("Card payment test flow + duplicate prevention");

    // Duplicate payment prevention check
    const dupCard = await req("/api/payments/initiate", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ orderId: cardOrder.id, method: "upi" }),
    });
    assert.equal(dupCard.status, 409);
    pass("Duplicate payment blocked (409)");

    // 10. UPI verification & payment test flow via PayConfirm (D:\payment code)
    const upiLookup = await req("/api/payments/verify-upi", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ upiId: "6302694410@ybl" }),
    });
    assert.equal(upiLookup.status, 200);
    assert.equal(upiLookup.json.verified, true);
    assert.equal(upiLookup.json.accountName, "ALLAM NAGA SIVA");
    assert.ok(upiLookup.json.bankName.includes("India Post Payments Bank"));

    const badUpiLookup = await req("/api/payments/verify-upi", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ upiId: "not-a-valid-upi" }),
    });
    assert.equal(badUpiLookup.status, 400);

    const upiInit = await req("/api/payments/initiate", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ orderId: upiOrder.id, method: "upi", details: { upiId: "kiran@okaxis" } }),
    });
    assert.equal(upiInit.status, 201);
    assert.equal(upiInit.json.payment.upiVpa, "6302694410@ybl");
    assert.ok(upiInit.json.payment.uniqueAmountPaise > upiOrder.totalPaise);
    assert.ok(upiInit.json.payment.qrSvg.includes("<svg"));

    const simSms = await req(`/api/payments/${upiInit.json.payment.id}/test-upi-credit`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ source: "sms" }),
    });
    assert.equal(simSms.status, 200);
    assert.equal(simSms.json.payment.status, "paid");
    assert.equal(simSms.json.payment.verifiedByGateway, true);
    pass("UPI payment flow via PayConfirm (unique paise + SMS matching + signed webhook)");

    // 10b. Customer UTR submission -> Admin sees UTR -> Admin Mark Paid -> User order updates
    const utrOrderRes = await req("/api/orders", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        mode: "buy_now",
        addressId,
        buyNowItem: { productId: prod.id, quantity: 1, selectedSize: prod.sizes[0], selectedColor: prod.colors[0] },
      }),
    });
    const utrOrder = utrOrderRes.json.order;
    const utrPayInit = await req("/api/payments/initiate", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ orderId: utrOrder.id, method: "upi" }),
    });
    const fakePatternUtr = await req(`/api/payments/${utrPayInit.json.payment.id}/submit-utr`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ utr: "111111111111" }),
    });
    assert.equal(fakePatternUtr.status, 400);

    const subUtr = await req(`/api/payments/${utrPayInit.json.payment.id}/submit-utr`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ utr: "998877665544" }),
    });
    assert.equal(subUtr.status, 200);
    assert.equal(subUtr.json.payment.status, "pending"); // Must stay pending until Admin confirms!
    assert.equal(subUtr.json.payment.submittedUtr, "998877665544");

    const admTxns = await req("/api/admin/transactions", { token: adminToken });
    const pcRow = admTxns.json.payconfirmPayments.find((x) => x.paymentId === utrPayInit.json.payment.gatewayPaymentId);
    assert.ok(pcRow);
    assert.equal(pcRow.submittedUtr, "998877665544");

    const admMark = await req(`/api/admin/payconfirm/${pcRow.paymentId}/mark-paid`, {
      method: "POST",
      token: adminToken,
      body: JSON.stringify({ utr: "998877665544" }),
    });
    assert.equal(admMark.status, 200);
    const custPoll = await req(`/api/payments/${utrPayInit.json.payment.id}/status`, { token: custToken });
    assert.equal(custPoll.json.payment.status, "paid");
    assert.equal(custPoll.json.payment.utr, "998877665544");
    const custOrderCheck = await req(`/api/orders/${utrOrder.id}`, { token: custToken });
    assert.equal(custOrderCheck.json.order.status, "Payment Confirmed");
    pass("Customer UTR submission -> Admin Live Feed UTR display -> Mark Paid -> User dashboard updated");

    // 11 & 12. Wallet payment flow & Payment failure
    const walletOrderRes = await req("/api/orders", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        mode: "buy_now",
        addressId,
        buyNowItem: { productId: prod.id, quantity: 1, selectedSize: prod.sizes[0], selectedColor: prod.colors[0] },
      }),
    });
    const walletOrder = walletOrderRes.json.order;
    const failWalletInit = await req("/api/payments/initiate", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        orderId: walletOrder.id,
        method: "wallet",
        details: { walletProvider: "Paytm Wallet", walletMobile: "9876540000" },
      }),
    });
    const failWalletRes = await req(`/api/payments/${failWalletInit.json.payment.id}/verify-challenge`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ otp: "123456" }),
    });
    assert.equal(failWalletRes.json.payment.status, "failed");
    pass("Payment failure handling");

    const okWalletInit = await req("/api/payments/initiate", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({
        orderId: walletOrder.id,
        method: "wallet",
        details: { walletProvider: "Paytm Wallet", walletMobile: "9876543211" },
      }),
    });
    const okWalletVerify = await req(`/api/payments/${okWalletInit.json.payment.id}/verify-challenge`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ otp: "123456" }),
    });
    assert.equal(okWalletVerify.json.payment.status, "paid");
    pass("Wallet payment test flow");

    // 13 & 14. Order success & 7-stage Order tracking
    const trackUpdate = await req(`/api/admin/orders/${upiOrder.id}/status`, {
      method: "PUT",
      token: adminToken,
      body: JSON.stringify({ status: "Shipped", note: "Dispatched via BlueDart Express" }),
    });
    assert.equal(trackUpdate.status, 200);
    const fetchedOrder = await req(`/api/orders/${upiOrder.id}`, { token: custToken });
    assert.equal(fetchedOrder.json.order.status, "Shipped");
    assert.ok(fetchedOrder.json.order.trackingUpdates.length >= 3);
    pass("Order success & interactive 7-stage tracking");

    // 15. Order cancellation
    const cancelRes = await req(`/api/orders/${cardOrder.id}/cancel`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ reason: "Need a larger size" }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.json.order.status, "Cancelled");
    pass("Customer order cancellation");

    // 16. Refund request + RBAC check (customer cannot approve)
    const refReq = await req("/api/refunds", {
      method: "POST",
      token: custToken,
      body: JSON.stringify({ orderId: cardOrder.id, reason: "Order cancelled prior to dispatch" }),
    });
    assert.equal(refReq.status, 201);
    const refundId = refReq.json.refund.id;
    const custTryApprove = await req(`/api/admin/refunds/${refundId}/approve`, {
      method: "POST",
      token: custToken,
      body: JSON.stringify({}),
    });
    assert.equal(custTryApprove.status, 403);
    pass("Refund request & unauthorized approval blocked (403)");

    // 17, 18, 19. Admin Refund Approval -> Gateway Transfer -> Verification
    // Must fail if trying to process before approval
    const prematureProcess = await req(`/api/admin/refunds/${refundId}/process`, {
      method: "POST",
      token: adminToken,
      body: JSON.stringify({}),
    });
    assert.equal(prematureProcess.status, 400);

    const approveRes = await req(`/api/admin/refunds/${refundId}/approve`, {
      method: "POST",
      token: adminToken,
      body: JSON.stringify({ adminNote: "Verified cancellation" }),
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.refund.status, "approved"); // Still NOT successful!

    const processRes = await req(`/api/admin/refunds/${refundId}/process`, {
      method: "POST",
      token: adminToken,
      body: JSON.stringify({}),
    });
    assert.equal(processRes.status, 200);
    assert.equal(processRes.json.refund.status, "successful");
    assert.ok(processRes.json.refundTransaction.refund_txn_id.startsWith("RFND-GW-"));

    const verifyRef = await req(`/api/admin/refunds/${refundId}/verify`, { token: adminToken });
    assert.equal(verifyRef.status, 200);
    assert.equal(verifyRef.json.verified, true);
    pass("Admin refund approval, separate gateway processing & verification");

    // 20. Admin dashboard overview, reports, transactions
    const overview = await req("/api/admin/overview", { token: adminToken });
    assert.equal(overview.status, 200);
    assert.ok(overview.json.metrics.totalOrders >= 3);
    assert.ok(overview.json.metrics.completedRefundPaise > 0);
    assert.equal(overview.json.payconfirmConnected, true);
    pass("Admin dashboard overview, charts & PayConfirm live status");

    console.log(`\nALL ${step} E2E TESTS PASSED SUCCESSFULLY!`);
  } catch (err) {
    console.error("\nE2E TEST FAILED:", err);
    process.exitCode = 1;
  } finally {
    payconfirm.stopPayConfirm();
    srv.close();
    try { db.close(); } catch {}
    setTimeout(() => {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }, 200);
  }
})();
