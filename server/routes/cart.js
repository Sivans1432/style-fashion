"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const { fail, sendJson, readJsonBody } = require("../utils/http");
const { requireAuth } = require("../middleware/auth");

function getDeliveryConfig() {
  const freeRow = db.prepare("SELECT value FROM store_settings WHERE key = 'free_shipping_threshold_paise'").get();
  const chargeRow = db.prepare("SELECT value FROM store_settings WHERE key = 'delivery_charge_paise'").get();
  return {
    freeThresholdPaise: Number(freeRow ? freeRow.value : 299900),
    deliveryChargePaise: Number(chargeRow ? chargeRow.value : 14900),
  };
}

function getOrCreateCart(userId) {
  let cart = db.prepare("SELECT * FROM carts WHERE user_id = ?").get(userId);
  if (!cart) {
    const id = crypto.randomUUID();
    const now = Date.now();
    db.prepare("INSERT INTO carts(id, user_id, updated_at) VALUES(?,?,?)").run(id, userId, now);
    cart = db.prepare("SELECT * FROM carts WHERE id = ?").get(id);
  }
  return cart;
}

function buildCartResponse(userId) {
  const cart = getOrCreateCart(userId);
  const rows = db
    .prepare(
      `SELECT ci.id, ci.product_id AS productId, ci.quantity, ci.selected_size AS selectedSize,
              ci.selected_color AS selectedColor, ci.created_at AS createdAt,
              p.name, p.slug, p.price_paise AS pricePaise, p.discount_percent AS discountPercent,
              p.final_price_paise AS finalPricePaise, p.stock, p.sizes_json AS sizesJson, p.colors_json AS colorsJson,
              (SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) AS imageUrl
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.cart_id = ? AND p.is_active = 1
       ORDER BY ci.created_at DESC`
    )
    .all(cart.id);

  let mrpSubtotalPaise = 0;
  let subtotalPaise = 0;

  const items = rows.map((r) => {
    const lineMrp = r.pricePaise * r.quantity;
    const lineTotal = r.finalPricePaise * r.quantity;
    mrpSubtotalPaise += lineMrp;
    subtotalPaise += lineTotal;
    return {
      id: r.id,
      productId: r.productId,
      name: r.name,
      slug: r.slug,
      imageUrl: r.imageUrl || "/assets/images/hero-atelier.jpg",
      quantity: r.quantity,
      selectedSize: r.selectedSize,
      selectedColor: r.selectedColor,
      stock: r.stock,
      unitMrpPaise: r.pricePaise,
      unitPricePaise: r.finalPricePaise,
      unitPrice: Number((r.finalPricePaise / 100).toFixed(2)),
      discountPercent: r.discountPercent,
      lineTotalPaise: lineTotal,
      lineTotal: Number((lineTotal / 100).toFixed(2)),
    };
  });

  const discountPaise = Math.max(0, mrpSubtotalPaise - subtotalPaise);
  const { freeThresholdPaise, deliveryChargePaise } = getDeliveryConfig();
  const effectiveDeliveryPaise = items.length === 0 ? 0 : subtotalPaise >= freeThresholdPaise ? 0 : deliveryChargePaise;
  const totalPaise = subtotalPaise + effectiveDeliveryPaise;

  return {
    cartId: cart.id,
    items,
    itemCount: items.reduce((acc, i) => acc + i.quantity, 0),
    mrpSubtotalPaise,
    subtotalPaise,
    discountPaise,
    deliveryChargePaise: effectiveDeliveryPaise,
    freeShippingThresholdPaise: freeThresholdPaise,
    totalPaise,
    subtotal: Number((subtotalPaise / 100).toFixed(2)),
    discount: Number((discountPaise / 100).toFixed(2)),
    deliveryCharge: Number((effectiveDeliveryPaise / 100).toFixed(2)),
    total: Number((totalPaise / 100).toFixed(2)),
  };
}

async function handleCartRoutes(req, res, pathname) {
  const method = req.method;

  if (method === "GET" && pathname === "/api/cart") {
    const user = requireAuth(req);
    sendJson(res, 200, buildCartResponse(user.id));
    return true;
  }

  if (method === "POST" && pathname === "/api/cart/items") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const productId = String(body.productId || "");
    const quantity = Math.max(1, Math.min(10, Number(body.quantity || 1)));

    const product = db.prepare("SELECT * FROM products WHERE id = ? AND is_active = 1").get(productId);
    if (!product) throw fail(404, "Product not found.");
    if (product.stock < quantity) throw fail(400, `Only ${product.stock} left in stock.`);

    const sizes = JSON.parse(product.sizes_json || "[]");
    const colors = JSON.parse(product.colors_json || "[]");
    const selectedSize = String(body.selectedSize || sizes[0] || "M");
    const selectedColor = String(body.selectedColor || colors[0] || "Standard");

    const cart = getOrCreateCart(user.id);
    const existing = db
      .prepare("SELECT * FROM cart_items WHERE cart_id = ? AND product_id = ? AND selected_size = ? AND selected_color = ?")
      .get(cart.id, productId, selectedSize, selectedColor);

    const now = Date.now();
    if (existing) {
      const nextQty = Math.min(product.stock, Math.min(10, existing.quantity + quantity));
      db.prepare("UPDATE cart_items SET quantity = ? WHERE id = ?").run(nextQty, existing.id);
    } else {
      db.prepare(
        "INSERT INTO cart_items(id, cart_id, product_id, quantity, selected_size, selected_color, created_at) VALUES(?,?,?,?,?,?,?)"
      ).run(crypto.randomUUID(), cart.id, productId, quantity, selectedSize, selectedColor, now);
    }
    db.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(now, cart.id);

    sendJson(res, 201, buildCartResponse(user.id));
    return true;
  }

  let match;
  if (method === "PUT" && (match = pathname.match(/^\/api\/cart\/items\/([^/]+)$/))) {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const cart = getOrCreateCart(user.id);
    const item = db.prepare("SELECT * FROM cart_items WHERE id = ? AND cart_id = ?").get(match[1], cart.id);
    if (!item) throw fail(404, "Cart item not found.");

    const product = db.prepare("SELECT stock FROM products WHERE id = ?").get(item.product_id);
    const qty = Number(body.quantity ?? item.quantity);
    if (qty <= 0) {
      db.prepare("DELETE FROM cart_items WHERE id = ?").run(item.id);
    } else {
      if (product && qty > product.stock) throw fail(400, `Only ${product.stock} units available in stock.`);
      const nextSize = body.selectedSize ? String(body.selectedSize) : item.selected_size;
      db.prepare("UPDATE cart_items SET quantity = ?, selected_size = ? WHERE id = ?").run(
        Math.min(10, qty),
        nextSize,
        item.id
      );
    }
    db.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(Date.now(), cart.id);
    sendJson(res, 200, buildCartResponse(user.id));
    return true;
  }

  if (method === "DELETE" && (match = pathname.match(/^\/api\/cart\/items\/([^/]+)$/))) {
    const user = requireAuth(req);
    const cart = getOrCreateCart(user.id);
    db.prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?").run(match[1], cart.id);
    sendJson(res, 200, buildCartResponse(user.id));
    return true;
  }

  if (method === "DELETE" && pathname === "/api/cart") {
    const user = requireAuth(req);
    const cart = getOrCreateCart(user.id);
    db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
    sendJson(res, 200, buildCartResponse(user.id));
    return true;
  }

  return false;
}

module.exports = { handleCartRoutes, buildCartResponse, getDeliveryConfig };
