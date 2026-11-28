"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const { fail, sendJson, readJsonBody } = require("../utils/http");
const { validateAddress, isPinCode } = require("../utils/validation");
const { requireAuth } = require("../middleware/auth");
const { buildCartResponse, getDeliveryConfig } = require("./cart");
const { recordTracking, formatPaymentForClient } = require("../services/paymentGateway");

const ORDER_STAGES = [
  "Order Placed",
  "Payment Confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
];

function computeExpectedDeliveryDate(days = 5) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function formatOrderSummary(o) {
  const items = db.prepare("SELECT * FROM order_items WHERE order_id = ?").all(o.id);
  const payment = db
    .prepare("SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(o.id);
  const refund = db
    .prepare("SELECT * FROM refund_requests WHERE order_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(o.id);
  const tracking = db
    .prepare("SELECT * FROM tracking_updates WHERE order_id = ? ORDER BY created_at ASC")
    .all(o.id);

  return {
    id: o.id,
    orderNumber: o.order_number,
    userId: o.user_id,
    address: JSON.parse(o.address_snapshot_json || "{}"),
    status: o.status,
    subtotalPaise: o.subtotal_paise,
    discountPaise: o.discount_paise,
    deliveryChargePaise: o.delivery_charge_paise,
    totalPaise: o.total_paise,
    subtotal: Number((o.subtotal_paise / 100).toFixed(2)),
    discount: Number((o.discount_paise / 100).toFixed(2)),
    deliveryCharge: Number((o.delivery_charge_paise / 100).toFixed(2)),
    total: Number((o.total_paise / 100).toFixed(2)),
    expectedDeliveryDate: o.expected_delivery_date,
    cancelReason: o.cancel_reason,
    cancelledAt: o.cancelled_at,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id,
      productName: it.product_name,
      productImage: it.product_image,
      selectedSize: it.selected_size,
      selectedColor: it.selected_color,
      quantity: it.quantity,
      unitPricePaise: it.unit_price_paise,
      discountPercent: it.discount_percent,
      lineTotalPaise: it.line_total_paise,
      lineTotal: Number((it.line_total_paise / 100).toFixed(2)),
    })),
    payment: formatPaymentForClient(payment),
    refund: refund
      ? {
          id: refund.id,
          refundNumber: refund.refund_number,
          amountPaise: refund.amount_paise,
          amount: Number((refund.amount_paise / 100).toFixed(2)),
          reason: refund.reason,
          status: refund.status,
          adminNote: refund.admin_note,
          createdAt: refund.created_at,
        }
      : null,
    trackingUpdates: tracking,
    stages: ORDER_STAGES,
  };
}

async function handleOrderRoutes(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;

  if (method === "POST" && pathname === "/api/orders/check-delivery") {
    const body = await readJsonBody(req);
    const pinCode = String(body.pinCode || "").trim();
    if (!isPinCode(pinCode)) throw fail(400, "Enter a valid 6-digit Indian PIN code.");
    const expressMetro = /^[1456]/.test(pinCode);
    const days = expressMetro ? 3 : 5;
    sendJson(res, 200, {
      serviceable: true,
      pinCode,
      estimatedDays: days,
      expectedDeliveryDate: computeExpectedDeliveryDate(days),
      message: `Express Atelier Delivery available to ${pinCode} (Est. ${days} days)`,
    });
    return true;
  }

  if (method === "POST" && pathname === "/api/orders") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);

    // Resolve address
    let addressSnapshot;
    if (body.addressId) {
      const addr = db.prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?").get(body.addressId, user.id);
      if (!addr) throw fail(404, "Selected address not found.");
      addressSnapshot = {
        id: addr.id,
        customerName: addr.customer_name,
        mobile: addr.mobile,
        email: addr.email,
        houseNumber: addr.house_number,
        street: addr.street,
        city: addr.city,
        state: addr.state,
        pinCode: addr.pin_code,
        landmark: addr.landmark || "",
      };
    } else if (body.address) {
      const f = validateAddress(body.address);
      addressSnapshot = {
        customerName: f.customer_name,
        mobile: f.mobile,
        email: f.email,
        houseNumber: f.house_number,
        street: f.street,
        city: f.city,
        state: f.state,
        pinCode: f.pin_code,
        landmark: f.landmark,
      };
    } else {
      throw fail(400, "Delivery address is required.");
    }

    // Resolve line items (buy_now vs cart)
    let itemsToOrder = [];
    const isBuyNow = body.mode === "buy_now" && body.buyNowItem;
    if (isBuyNow) {
      const bn = body.buyNowItem;
      const prod = db.prepare("SELECT * FROM products WHERE id = ? AND is_active = 1").get(bn.productId);
      if (!prod) throw fail(404, "Product not found.");
      const qty = Math.max(1, Math.min(10, Number(bn.quantity || 1)));
      if (prod.stock < qty) throw fail(400, `Insufficient stock for ${prod.name}.`);
      const img = db
        .prepare("SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC LIMIT 1")
        .get(prod.id);
      const sizes = JSON.parse(prod.sizes_json || "[]");
      const colors = JSON.parse(prod.colors_json || "[]");
      itemsToOrder.push({
        product: prod,
        quantity: qty,
        selectedSize: String(bn.selectedSize || sizes[0] || "M"),
        selectedColor: String(bn.selectedColor || colors[0] || "Standard"),
        imageUrl: img ? img.image_url : "/assets/images/hero-atelier.jpg",
      });
    } else {
      const cart = buildCartResponse(user.id);
      if (!cart.items.length) throw fail(400, "Your shopping bag is empty.");
      for (const ci of cart.items) {
        const prod = db.prepare("SELECT * FROM products WHERE id = ? AND is_active = 1").get(ci.productId);
        if (!prod) throw fail(400, `Product ${ci.name} is no longer available.`);
        if (prod.stock < ci.quantity) throw fail(400, `Insufficient stock for ${prod.name}.`);
        itemsToOrder.push({
          product: prod,
          quantity: ci.quantity,
          selectedSize: ci.selectedSize,
          selectedColor: ci.selectedColor,
          imageUrl: ci.imageUrl,
        });
      }
    }

    let mrpSubtotal = 0;
    let subtotal = 0;
    for (const row of itemsToOrder) {
      mrpSubtotal += row.product.price_paise * row.quantity;
      subtotal += row.product.final_price_paise * row.quantity;
    }
    const discountPaise = Math.max(0, mrpSubtotal - subtotal);
    const { freeThresholdPaise, deliveryChargePaise } = getDeliveryConfig();
    const deliveryPaise = subtotal >= freeThresholdPaise ? 0 : deliveryChargePaise;
    const totalPaise = subtotal + deliveryPaise;

    const now = Date.now();
    const orderId = crypto.randomUUID();
    const orderNumber = `MV-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
    const expectedDeliveryDate = computeExpectedDeliveryDate(/^[1456]/.test(addressSnapshot.pinCode) ? 3 : 5);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        `INSERT INTO orders(
          id, order_number, user_id, address_snapshot_json, status,
          subtotal_paise, discount_paise, delivery_charge_paise, total_paise,
          expected_delivery_date, created_at, updated_at
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(
        orderId,
        orderNumber,
        user.id,
        JSON.stringify(addressSnapshot),
        "Order Placed",
        subtotal,
        discountPaise,
        deliveryPaise,
        totalPaise,
        expectedDeliveryDate,
        now,
        now
      );

      const insertItem = db.prepare(
        `INSERT INTO order_items(
          id, order_id, product_id, product_name, product_image,
          selected_size, selected_color, quantity, unit_price_paise, discount_percent, line_total_paise
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`
      );
      const decStock = db.prepare("UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?");

      for (const row of itemsToOrder) {
        const resStock = decStock.run(row.quantity, now, row.product.id, row.quantity);
        if (!resStock.changes) throw fail(400, `Stock changed for ${row.product.name}. Please retry.`);
        insertItem.run(
          crypto.randomUUID(),
          orderId,
          row.product.id,
          row.product.name,
          row.imageUrl,
          row.selectedSize,
          row.selectedColor,
          row.quantity,
          row.product.final_price_paise,
          row.product.discount_percent,
          row.product.final_price_paise * row.quantity
        );
      }

      if (!isBuyNow) {
        const cartRow = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(user.id);
        if (cartRow) db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartRow.id);
      }

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    recordTracking(
      orderId,
      "Order Placed",
      "Order Received by Maison Véra",
      `Order ${orderNumber} placed for ${itemsToOrder.length} item(s). Awaiting payment verification.`,
      user.name
    );

    const created = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
    sendJson(res, 201, { order: formatOrderSummary(created) });
    return true;
  }

  if (method === "GET" && pathname === "/api/orders") {
    const user = requireAuth(req);
    const status = url.searchParams.get("status");
    let rows;
    if (status && status !== "all") {
      rows = db
        .prepare("SELECT * FROM orders WHERE user_id = ? AND status = ? ORDER BY created_at DESC")
        .all(user.id, status);
    } else {
      rows = db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC").all(user.id);
    }
    sendJson(res, 200, { orders: rows.map(formatOrderSummary) });
    return true;
  }

  let match;
  if (method === "GET" && (match = pathname.match(/^\/api\/orders\/([^/]+)$/))) {
    const user = requireAuth(req);
    const key = decodeURIComponent(match[1]);
    const order =
      user.role === "admin"
        ? db.prepare("SELECT * FROM orders WHERE id = ? OR order_number = ?").get(key, key)
        : db.prepare("SELECT * FROM orders WHERE (id = ? OR order_number = ?) AND user_id = ?").get(key, key, user.id);
    if (!order) throw fail(404, "Order not found.");
    sendJson(res, 200, { order: formatOrderSummary(order) });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/))) {
    const user = requireAuth(req);
    const order = db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!order) throw fail(404, "Order not found.");

    const cancellable = ["Order Placed", "Payment Confirmed", "Processing", "Packed"];
    if (!cancellable.includes(order.status)) {
      throw fail(400, `Orders in status '${order.status}' cannot be cancelled.`);
    }

    const body = await readJsonBody(req);
    const reason = String(body.reason || "Cancelled by customer").trim().slice(0, 300);
    const now = Date.now();

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE orders SET status = 'Cancelled', cancel_reason = ?, cancelled_at = ?, updated_at = ? WHERE id = ?").run(
        reason,
        now,
        now,
        order.id
      );
      const items = db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(order.id);
      const restore = db.prepare("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?");
      for (const it of items) restore.run(it.quantity, now, it.product_id);
      db.prepare("UPDATE payments SET status = 'cancelled', updated_at = ? WHERE order_id = ? AND status = 'pending'").run(
        now,
        order.id
      );
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    recordTracking(order.id, "Cancelled", "Order Cancelled", `Reason: ${reason}`, user.name);
    const updated = db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id);
    sendJson(res, 200, { order: formatOrderSummary(updated) });
    return true;
  }

  return false;
}

module.exports = { handleOrderRoutes, formatOrderSummary, ORDER_STAGES };
