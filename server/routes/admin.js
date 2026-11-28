"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { db } = require("../db");
const config = require("../config");
const { fail, sendJson, sendText, readJsonBody } = require("../utils/http");
const { requireAdmin } = require("../middleware/auth");
const { hydrateProduct } = require("./products");
const { formatOrderSummary, ORDER_STAGES } = require("./orders");
const { formatRefundRow } = require("./refunds");
const { recordTracking, processRefundViaGateway, markOrderPaid } = require("../services/paymentGateway");
const payconfirm = require("../services/payconfirmClient");

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function saveBase64Image(dataUrl, baseName = "product") {
  const m = String(dataUrl || "").match(/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,(.+)$/i);
  if (!m) return null;
  const ext = m[1].toLowerCase() === "svg+xml" ? "svg" : m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 4 * 1024 * 1024) throw fail(400, "Uploaded image exceeds 4MB limit.");
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const fileName = `${slugify(baseName)}-${Date.now()}-${crypto.randomInt(1000, 9999)}.${ext}`;
  fs.writeFileSync(path.join(config.uploadsDir, fileName), buf);
  return `/assets/uploads/${fileName}`;
}

async function handleAdminRoutes(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;
  if (!pathname.startsWith("/api/admin/")) return false;

  const { user: adminUser } = requireAdmin(req);

  // 1. Dashboard Overview + Charts
  if (method === "GET" && pathname === "/api/admin/overview") {
    const totalSalesPaise = db
      .prepare("SELECT COALESCE(SUM(unique_amount_paise), 0) AS s FROM payments WHERE status = 'paid'")
      .get().s;
    const totalOrders = db.prepare("SELECT COUNT(*) AS c FROM orders").get().c;
    const pendingOrders = db
      .prepare("SELECT COUNT(*) AS c FROM orders WHERE status IN ('Order Placed', 'Payment Confirmed', 'Processing', 'Packed')")
      .get().c;
    const deliveredOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'Delivered'").get().c;
    const cancelledOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'Cancelled'").get().c;
    const totalCustomers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'customer'").get().c;
    const pendingRefundPaise = db
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS s FROM refund_requests WHERE status IN ('pending', 'approved', 'processing')")
      .get().s;
    const completedRefundPaise = db
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS s FROM refund_requests WHERE status = 'successful'")
      .get().s;

    const statusCounts = db.prepare("SELECT status, COUNT(*) AS count FROM orders GROUP BY status").all();
    const refundCounts = db.prepare("SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS amountPaise FROM refund_requests GROUP BY status").all();

    // 7-day sales & order volume series
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const end = start + 86400000;
      const rev = db
        .prepare("SELECT COALESCE(SUM(unique_amount_paise), 0) AS s FROM payments WHERE status = 'paid' AND paid_at >= ? AND paid_at < ?")
        .get(start, end).s;
      const ord = db
        .prepare("SELECT COUNT(*) AS c FROM orders WHERE created_at >= ? AND created_at < ?")
        .get(start, end).c;
      days.push({
        label: d.toLocaleDateString("en-IN", { weekday: "short" }),
        date: d.toISOString().slice(0, 10),
        salesRs: Number((rev / 100).toFixed(2)),
        orders: ord,
      });
    }

    const payconfirmHealth = await payconfirm.isHealthy();

    sendJson(res, 200, {
      metrics: {
        totalSalesPaise,
        totalSales: Number((totalSalesPaise / 100).toFixed(2)),
        totalOrders,
        pendingOrders,
        deliveredOrders,
        cancelledOrders,
        totalCustomers,
        pendingRefundPaise,
        pendingRefundAmount: Number((pendingRefundPaise / 100).toFixed(2)),
        completedRefundPaise,
        completedRefundAmount: Number((completedRefundPaise / 100).toFixed(2)),
      },
      charts: {
        salesSeries: days,
        orderStatusBreakdown: statusCounts,
        refundBreakdown: refundCounts,
      },
      payconfirmConnected: payconfirmHealth,
    });
    return true;
  }

  // 2. Product Management (CRUD + Image Upload)
  if (method === "GET" && pathname === "/api/admin/products") {
    const rows = db
      .prepare(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug
         FROM products p JOIN categories c ON c.id = p.category_id
         ORDER BY p.created_at DESC`
      )
      .all();
    sendJson(res, 200, { products: rows.map(hydrateProduct) });
    return true;
  }

  if (method === "POST" && pathname === "/api/admin/products") {
    const body = await readJsonBody(req);
    const name = String(body.name || "").trim();
    if (name.length < 2) throw fail(400, "Product name is required.");
    const categoryId = String(body.categoryId || "");
    if (!db.prepare("SELECT id FROM categories WHERE id = ?").get(categoryId)) {
      throw fail(400, "Valid category is required.");
    }
    const priceRs = Number(body.price || 0);
    if (!(priceRs > 0)) throw fail(400, "Price must be greater than 0.");
    const discount = Math.max(0, Math.min(90, Number(body.discountPercent || 0)));
    const pricePaise = Math.round(priceRs * 100);
    const finalPricePaise = Math.round((pricePaise * (100 - discount)) / 100);
    const sizes = Array.isArray(body.sizes) ? body.sizes : String(body.sizes || "S,M,L,XL").split(",").map((s) => s.trim()).filter(Boolean);
    const colors = Array.isArray(body.colors) ? body.colors : String(body.colors || "Obsidian Black,Ivory").split(",").map((s) => s.trim()).filter(Boolean);

    const id = crypto.randomUUID();
    const slug = `${slugify(name)}-${crypto.randomInt(100, 999)}`;
    const sku = String(body.sku || `MV-${crypto.randomInt(10000, 99999)}`).trim();
    const now = Date.now();

    db.prepare(
      `INSERT INTO products(
        id, sku, name, slug, description, category_id, gender,
        price_paise, discount_percent, final_price_paise, fabric, style,
        specifications_json, stock, sizes_json, colors_json,
        is_new_arrival, is_trending, is_best_seller, is_active, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`
    ).run(
      id,
      sku,
      name,
      slug,
      String(body.description || "Luxury tailored piece from Maison Véra."),
      categoryId,
      String(body.gender || "Unisex"),
      pricePaise,
      discount,
      finalPricePaise,
      String(body.fabric || "100% Organic Cotton"),
      String(body.style || "Contemporary Luxury"),
      JSON.stringify(body.specifications || { Fit: "Modern Tailored", Care: "Dry Clean" }),
      Math.max(0, Number(body.stock ?? 20)),
      JSON.stringify(sizes),
      JSON.stringify(colors),
      body.isNewArrival ? 1 : 0,
      body.isTrending ? 1 : 0,
      body.isBestSeller ? 1 : 0,
      now,
      now
    );

    const images = Array.isArray(body.images) ? body.images : [];
    const savedUrls = [];
    for (const img of images) {
      if (typeof img === "string" && img.startsWith("data:image/")) {
        const u = saveBase64Image(img, slug);
        if (u) savedUrls.push(u);
      } else if (typeof img === "string" && img.trim()) {
        savedUrls.push(img.trim());
      }
    }
    if (!savedUrls.length) savedUrls.push("/assets/images/hero-atelier.jpg");

    const insImg = db.prepare("INSERT INTO product_images(id, product_id, image_url, alt_text, sort_order, is_primary) VALUES(?,?,?,?,?,?)");
    savedUrls.forEach((urlStr, idx) => {
      insImg.run(crypto.randomUUID(), id, urlStr, name, idx, idx === 0 ? 1 : 0);
    });

    const row = db
      .prepare("SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?")
      .get(id);
    sendJson(res, 201, { product: hydrateProduct(row) });
    return true;
  }

  let match;
  if (method === "PUT" && (match = pathname.match(/^\/api\/admin\/products\/([^/]+)$/))) {
    const existing = db.prepare("SELECT * FROM products WHERE id = ?").get(match[1]);
    if (!existing) throw fail(404, "Product not found.");
    const body = await readJsonBody(req);

    const pricePaise = body.price !== undefined ? Math.round(Number(body.price) * 100) : existing.price_paise;
    const discount = body.discountPercent !== undefined ? Math.max(0, Math.min(90, Number(body.discountPercent))) : existing.discount_percent;
    const finalPricePaise = Math.round((pricePaise * (100 - discount)) / 100);
    const sizes = body.sizes
      ? Array.isArray(body.sizes)
        ? JSON.stringify(body.sizes)
        : JSON.stringify(String(body.sizes).split(",").map((s) => s.trim()).filter(Boolean))
      : existing.sizes_json;
    const colors = body.colors
      ? Array.isArray(body.colors)
        ? JSON.stringify(body.colors)
        : JSON.stringify(String(body.colors).split(",").map((s) => s.trim()).filter(Boolean))
      : existing.colors_json;

    db.prepare(
      `UPDATE products SET
        name=?, description=?, category_id=?, gender=?, price_paise=?, discount_percent=?, final_price_paise=?,
        fabric=?, style=?, stock=?, sizes_json=?, colors_json=?, is_new_arrival=?, is_trending=?, is_best_seller=?, is_active=?, updated_at=?
       WHERE id=?`
    ).run(
      body.name !== undefined ? String(body.name).trim() : existing.name,
      body.description !== undefined ? String(body.description) : existing.description,
      body.categoryId || existing.category_id,
      body.gender || existing.gender,
      pricePaise,
      discount,
      finalPricePaise,
      body.fabric !== undefined ? String(body.fabric) : existing.fabric,
      body.style !== undefined ? String(body.style) : existing.style,
      body.stock !== undefined ? Math.max(0, Number(body.stock)) : existing.stock,
      sizes,
      colors,
      body.isNewArrival !== undefined ? (body.isNewArrival ? 1 : 0) : existing.is_new_arrival,
      body.isTrending !== undefined ? (body.isTrending ? 1 : 0) : existing.is_trending,
      body.isBestSeller !== undefined ? (body.isBestSeller ? 1 : 0) : existing.is_best_seller,
      body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active,
      Date.now(),
      existing.id
    );

    if (Array.isArray(body.images) && body.images.length) {
      db.prepare("DELETE FROM product_images WHERE product_id = ?").run(existing.id);
      const insImg = db.prepare("INSERT INTO product_images(id, product_id, image_url, alt_text, sort_order, is_primary) VALUES(?,?,?,?,?,?)");
      body.images.forEach((img, idx) => {
        const finalUrl = typeof img === "string" && img.startsWith("data:image/") ? saveBase64Image(img, existing.slug) : img;
        if (finalUrl) insImg.run(crypto.randomUUID(), existing.id, finalUrl, existing.name, idx, idx === 0 ? 1 : 0);
      });
    }

    const row = db
      .prepare("SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?")
      .get(existing.id);
    sendJson(res, 200, { product: hydrateProduct(row) });
    return true;
  }

  if (method === "DELETE" && (match = pathname.match(/^\/api\/admin\/products\/([^/]+)$/))) {
    const product = db.prepare("SELECT id FROM products WHERE id = ?").get(match[1]);
    if (!product) throw fail(404, "Product not found.");
    const usedInOrder = db.prepare("SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1").get(product.id);
    if (usedInOrder) {
      db.prepare("UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?").run(Date.now(), product.id);
    } else {
      db.prepare("DELETE FROM products WHERE id = ?").run(product.id);
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  // 3. Category Management
  if (method === "GET" && pathname === "/api/admin/categories") {
    const cats = db
      .prepare("SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c ORDER BY c.sort_order ASC")
      .all();
    sendJson(res, 200, { categories: cats });
    return true;
  }

  if (method === "POST" && pathname === "/api/admin/categories") {
    const body = await readJsonBody(req);
    const name = String(body.name || "").trim();
    if (name.length < 2) throw fail(400, "Category name is required.");
    const slug = slugify(body.slug || name);
    if (db.prepare("SELECT id FROM categories WHERE slug = ?").get(slug)) {
      throw fail(409, "Category slug already exists.");
    }
    const id = crypto.randomUUID();
    db.prepare(
      "INSERT INTO categories(id, name, slug, description, parent_group, sort_order, is_active, created_at) VALUES(?,?,?,?,?,?,1,?)"
    ).run(id, name, slug, String(body.description || ""), String(body.parentGroup || "Collection"), Number(body.sortOrder || 10), Date.now());
    sendJson(res, 201, { category: db.prepare("SELECT * FROM categories WHERE id = ?").get(id) });
    return true;
  }

  if (method === "DELETE" && (match = pathname.match(/^\/api\/admin\/categories\/([^/]+)$/))) {
    const hasProds = db.prepare("SELECT 1 FROM products WHERE category_id = ? AND is_active = 1 LIMIT 1").get(match[1]);
    if (hasProds) throw fail(400, "Cannot delete a category that still has active products.");
    db.prepare("UPDATE categories SET is_active = 0 WHERE id = ?").run(match[1]);
    sendJson(res, 200, { ok: true });
    return true;
  }

  // 4. Order Management
  if (method === "GET" && pathname === "/api/admin/orders") {
    const status = url.searchParams.get("status") || "all";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const categorySlug = (url.searchParams.get("category") || "").trim().toLowerCase();

    let rows = db
      .prepare(
        `SELECT o.*, u.name AS customer_name, u.email AS customer_email, u.mobile AS customer_mobile
         FROM orders o JOIN users u ON u.id = o.user_id
         ORDER BY o.created_at DESC`
      )
      .all();

    if (status !== "all") {
      if (status === "Pending") {
        rows = rows.filter((r) => ["Order Placed", "Payment Confirmed"].includes(r.status));
      } else {
        rows = rows.filter((r) => r.status === status);
      }
    }
    if (q) {
      rows = rows.filter((r) =>
        [r.order_number, r.customer_name, r.customer_email, r.status].join(" ").toLowerCase().includes(q)
      );
    }

    let hydrated = rows.map((r) => ({
      ...formatOrderSummary(r),
      customerName: r.customer_name,
      customerEmail: r.customer_email,
      customerMobile: r.customer_mobile,
    }));

    if (categorySlug && categorySlug !== "all") {
      const catProductIds = new Set(
        db
          .prepare("SELECT p.id FROM products p JOIN categories c ON c.id = p.category_id WHERE c.slug = ?")
          .all(categorySlug)
          .map((x) => x.id)
      );
      hydrated = hydrated.filter((o) => o.items.some((it) => catProductIds.has(it.productId)));
    }

    sendJson(res, 200, { orders: hydrated });
    return true;
  }

  if (method === "PUT" && (match = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/status$/))) {
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(match[1]);
    if (!order) throw fail(404, "Order not found.");
    const body = await readJsonBody(req);
    const nextStatus = String(body.status || "");
    const allowed = [...ORDER_STAGES, "Cancelled"];
    if (!allowed.includes(nextStatus)) throw fail(400, "Invalid order status.");

    const now = Date.now();
    if (nextStatus === "Cancelled" && order.status !== "Cancelled") {
      db.prepare("UPDATE orders SET status = 'Cancelled', cancel_reason = ?, cancelled_at = ?, updated_at = ? WHERE id = ?").run(
        String(body.note || "Cancelled by administrator"),
        now,
        now,
        order.id
      );
      const items = db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(order.id);
      for (const it of items) {
        db.prepare("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?").run(it.quantity, now, it.product_id);
      }
    } else {
      db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(nextStatus, now, order.id);
    }

    recordTracking(
      order.id,
      nextStatus,
      String(body.title || `Order ${nextStatus}`),
      String(body.note || `Order status updated to ${nextStatus} by ${adminUser.name}.`),
      adminUser.name
    );

    if (body.location) {
      db.prepare("UPDATE tracking_updates SET location = ? WHERE order_id = ? AND stage = ?").run(
        String(body.location),
        order.id,
        nextStatus
      );
    }

    const updated = db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id);
    sendJson(res, 200, { order: formatOrderSummary(updated) });
    return true;
  }

  // 5. Refund Management (Approve / Reject SEPARATE from Gateway Money Transfer!)
  if (method === "GET" && pathname === "/api/admin/refunds") {
    const status = url.searchParams.get("status") || "all";
    let sql = `SELECT rr.*, o.order_number, p.method AS payment_method, u.name AS customer_name, u.email AS customer_email
               FROM refund_requests rr
               JOIN orders o ON o.id = rr.order_id
               JOIN payments p ON p.id = rr.payment_id
               JOIN users u ON u.id = rr.user_id`;
    const params = [];
    if (status !== "all") {
      sql += " WHERE rr.status = ?";
      params.push(status);
    }
    sql += " ORDER BY rr.created_at DESC";
    const rows = db.prepare(sql).all(...params);
    sendJson(res, 200, { refunds: rows.map(formatRefundRow) });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/admin\/refunds\/([^/]+)\/approve$/))) {
    const rr = db.prepare("SELECT * FROM refund_requests WHERE id = ?").get(match[1]);
    if (!rr) throw fail(404, "Refund request not found.");
    if (rr.status !== "pending") throw fail(400, `Only pending refunds can be approved (current: ${rr.status}).`);
    const body = await readJsonBody(req);
    const now = Date.now();
    db.prepare("UPDATE refund_requests SET status = 'approved', admin_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?").run(
      String(body.adminNote || "Approved by admin — queued for gateway payout"),
      adminUser.id,
      now,
      now,
      rr.id
    );
    recordTracking(rr.order_id, "Refund Approved", "Refund Approved by Store", "Refund approved and queued for payment gateway payout.", adminUser.name);
    const updated = db
      .prepare(
        `SELECT rr.*, o.order_number, p.method AS payment_method, u.name AS customer_name, u.email AS customer_email
         FROM refund_requests rr JOIN orders o ON o.id = rr.order_id JOIN payments p ON p.id = rr.payment_id JOIN users u ON u.id = rr.user_id
         WHERE rr.id = ?`
      )
      .get(rr.id);
    sendJson(res, 200, { refund: formatRefundRow(updated) });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/admin\/refunds\/([^/]+)\/reject$/))) {
    const rr = db.prepare("SELECT * FROM refund_requests WHERE id = ?").get(match[1]);
    if (!rr) throw fail(404, "Refund request not found.");
    if (!["pending", "approved"].includes(rr.status)) {
      throw fail(400, `Cannot reject refund in status '${rr.status}'.`);
    }
    const body = await readJsonBody(req);
    const note = String(body.adminNote || "Rejected after order review");
    const now = Date.now();
    db.prepare("UPDATE refund_requests SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?").run(
      note,
      adminUser.id,
      now,
      now,
      rr.id
    );
    recordTracking(rr.order_id, "Refund Rejected", "Refund Request Declined", note, adminUser.name);
    const updated = db
      .prepare(
        `SELECT rr.*, o.order_number, p.method AS payment_method, u.name AS customer_name, u.email AS customer_email
         FROM refund_requests rr JOIN orders o ON o.id = rr.order_id JOIN payments p ON p.id = rr.payment_id JOIN users u ON u.id = rr.user_id
         WHERE rr.id = ?`
      )
      .get(rr.id);
    sendJson(res, 200, { refund: formatRefundRow(updated) });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/admin\/refunds\/([^/]+)\/process$/))) {
    const rr = db.prepare("SELECT * FROM refund_requests WHERE id = ?").get(match[1]);
    if (!rr) throw fail(404, "Refund request not found.");
    const result = await processRefundViaGateway({ refundRequest: rr, adminUser });
    const updated = db
      .prepare(
        `SELECT rr.*, o.order_number, p.method AS payment_method, u.name AS customer_name, u.email AS customer_email
         FROM refund_requests rr JOIN orders o ON o.id = rr.order_id JOIN payments p ON p.id = rr.payment_id JOIN users u ON u.id = rr.user_id
         WHERE rr.id = ?`
      )
      .get(result.refundRequest.id);
    sendJson(res, 200, { refund: formatRefundRow(updated), refundTransaction: result.refundTransaction });
    return true;
  }

  if (method === "GET" && (match = pathname.match(/^\/api\/admin\/refunds\/([^/]+)\/verify$/))) {
    const rr = db.prepare("SELECT * FROM refund_requests WHERE id = ?").get(match[1]);
    if (!rr) throw fail(404, "Refund request not found.");
    const txn = db.prepare("SELECT * FROM refund_transactions WHERE refund_request_id = ? ORDER BY created_at DESC LIMIT 1").get(rr.id);
    sendJson(res, 200, {
      refundId: rr.id,
      status: rr.status,
      verified: Boolean(txn && txn.status === "successful" && txn.verified_at),
      refundTransaction: txn || null,
    });
    return true;
  }

  // 6. Customers
  if (method === "GET" && pathname === "/api/admin/customers") {
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.mobile, u.created_at,
                (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS order_count,
                (SELECT COALESCE(SUM(p.unique_amount_paise), 0) FROM payments p WHERE p.user_id = u.id AND p.status = 'paid') AS total_spent_paise
         FROM users u WHERE u.role = 'customer' ORDER BY u.created_at DESC`
      )
      .all();
    sendJson(res, 200, { customers: rows });
    return true;
  }

  // 7. Payment Transactions & PayConfirm Live Feed
  if (method === "GET" && pathname === "/api/admin/transactions") {
    const txns = db
      .prepare(
        `SELECT t.*, o.order_number, u.name AS customer_name, u.email AS customer_email, p.gateway_provider, p.payer_info
         FROM transactions t
         JOIN orders o ON o.id = t.order_id
         JOIN users u ON u.id = t.user_id
         JOIN payments p ON p.id = t.payment_id
         ORDER BY t.created_at DESC LIMIT 200`
      )
      .all();

    let pcPayments = [];
    let pcIncoming = [];
    try {
      const rawPc = await payconfirm.getPayConfirmAdminPayments();
      const storePayRows = db
        .prepare(
          `SELECT p.gateway_payment_id, p.submitted_utr, p.customer_claimed_at, p.payer_info, o.order_number, u.name AS customer_name, u.email AS customer_email
           FROM payments p
           JOIN orders o ON o.id = p.order_id
           JOIN users u ON u.id = p.user_id
           WHERE p.gateway_payment_id IS NOT NULL`
        )
        .all();
      const byGwId = new Map(storePayRows.map((r) => [r.gateway_payment_id, r]));
      pcPayments = rawPc.map((p) => {
        const sp = byGwId.get(p.paymentId);
        return {
          ...p,
          submittedUtr: sp?.submitted_utr || null,
          customerClaimedAt: sp?.customer_claimed_at || null,
          customerName: sp?.customer_name || "",
          customerEmail: sp?.customer_email || "",
          storeOrderNumber: sp?.order_number || "",
        };
      });
      pcIncoming = await payconfirm.getPayConfirmAdminIncoming();
    } catch {
      // PayConfirm unavailable
    }

    const nets = os.networkInterfaces();
    const lanIps = [];
    for (const ifaces of Object.values(nets)) {
      for (const addr of ifaces || []) {
        if (addr.family === "IPv4" && !addr.internal && !addr.address.startsWith("169.254.")) {
          lanIps.push(addr.address);
        }
      }
    }

    sendJson(res, 200, {
      transactions: txns,
      payconfirmPayments: pcPayments,
      payconfirmIncoming: pcIncoming,
      watcherSetup: {
        lanIps,
        payconfirmPort: config.payconfirm.port,
        storePort: config.port,
        payconfirmHost: config.payconfirm.host,
        watcherSecret: config.payconfirm.watcherSecret,
        accountLast4: config.payconfirm.accountLast4,
        senderMatch: "IPPB,INDPOST,POSTBNK",
        notifyApps: "phonepe,paisa,paytm,npci,ippb",
      },
    });
    return true;
  }

  if (method === "GET" && pathname === "/api/admin/watcher-start.sh") {
    const nets = os.networkInterfaces();
    let lanIp = "127.0.0.1";
    for (const ifaces of Object.values(nets)) {
      for (const addr of ifaces || []) {
        if (addr.family === "IPv4" && !addr.internal && !addr.address.startsWith("169.254.")) {
          lanIp = addr.address;
          break;
        }
      }
      if (lanIp !== "127.0.0.1") break;
    }
    const script = `#!/data/data/com.termux/files/usr/bin/bash
export SERVER_URL="http://${lanIp}:${config.payconfirm.port}"
export WATCHER_SECRET="${config.payconfirm.watcherSecret}"
export SENDER_MATCH="IPPB,INDPOST,POSTBNK"
export NOTIFY_APPS="phonepe,paisa,paytm,npci,ippb"
cd "$(dirname "$0")"
termux-wake-lock
nohup node watcher.js >> watcher.log 2>&1 &
echo "Watcher started -> $SERVER_URL"
`;
    sendText(res, 200, script, "text/x-shellscript; charset=utf-8");
    return true;
  }

  if (method === "GET" && pathname === "/api/admin/watcher-js") {
    const watcherPath = path.join(config.payconfirm.dir, "watcher", "watcher.js");
    if (!fs.existsSync(watcherPath)) throw fail(404, "watcher.js not found in PayConfirm folder.");
    sendText(res, 200, fs.readFileSync(watcherPath, "utf8"), "application/javascript; charset=utf-8");
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/admin\/payconfirm\/([^/]+)\/mark-paid$/))) {
    const body = await readJsonBody(req);
    const utr = String(body.utr || "").trim();
    await payconfirm.adminMarkPayConfirmPaid(match[1], utr);
    const payment = db.prepare("SELECT * FROM payments WHERE gateway_payment_id = ?").get(match[1]);
    if (payment && payment.status !== "paid") {
      markOrderPaid({ payment, utr: utr || null, gatewayTxnId: match[1], rawResponse: { verifiedBy: adminUser.email }, verifiedByGateway: true });
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/admin\/payconfirm\/([^/]+)\/reject-utr$/))) {
    const payment = db.prepare("SELECT * FROM payments WHERE gateway_payment_id = ?").get(match[1]);
    if (!payment) throw fail(404, "Payment record not found.");
    if (payment.status === "paid") throw fail(409, "Cannot reject an already verified paid payment.");
    const body = await readJsonBody(req);
    const reason = String(body.reason || "Fake or unverified UTR rejected by Admin");
    db.prepare("UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ?").run(
      reason,
      Date.now(),
      payment.id
    );
    sendJson(res, 200, { ok: true });
    return true;
  }

  // 8. Reports
  if (method === "GET" && pathname === "/api/admin/reports") {
    const topProducts = db
      .prepare(
        `SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS units_sold, SUM(oi.line_total_paise) AS revenue_paise
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status != 'Cancelled'
         GROUP BY oi.product_id, oi.product_name
         ORDER BY revenue_paise DESC LIMIT 10`
      )
      .all();
    const paymentMethods = db
      .prepare(
        `SELECT method, COUNT(*) AS count, COALESCE(SUM(unique_amount_paise), 0) AS total_paise
         FROM payments WHERE status = 'paid' GROUP BY method`
      )
      .all();
    sendJson(res, 200, { topProducts, paymentMethods });
    return true;
  }

  // 9. Settings
  if (method === "GET" && pathname === "/api/admin/settings") {
    const rows = db.prepare("SELECT key, value FROM store_settings").all();
    const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    sendJson(res, 200, {
      settings,
      payconfirmConfig: {
        url: config.payconfirm.url,
        upiVpa: config.payconfirm.vpa,
        merchantName: config.payconfirm.merchantName,
        accountLast4: config.payconfirm.accountLast4,
        paymentMode: config.paymentMode,
        settlementBank: config.settlementBank,
      },
    });
    return true;
  }

  if (method === "PUT" && pathname === "/api/admin/settings") {
    const body = await readJsonBody(req);
    const upsert = db.prepare("INSERT INTO store_settings(key, value, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at");
    const now = Date.now();
    for (const key of ["store_name", "store_tagline", "free_shipping_threshold_paise", "delivery_charge_paise", "support_email", "upi_vpa"]) {
      if (body[key] !== undefined) upsert.run(key, String(body[key]).trim(), now);
    }

    if (body.upi_vpa && String(body.upi_vpa).trim()) {
      const nextVpa = String(body.upi_vpa).trim();
      const envFile = path.join(config.rootDir, ".env");
      try {
        let envText = fs.readFileSync(envFile, "utf8");
        if (/^PAYCONFIRM_UPI_VPA=.*/m.test(envText)) {
          envText = envText.replace(/^PAYCONFIRM_UPI_VPA=.*/m, `PAYCONFIRM_UPI_VPA=${nextVpa}`);
        } else {
          envText += `\nPAYCONFIRM_UPI_VPA=${nextVpa}\n`;
        }
        fs.writeFileSync(envFile, envText, "utf8");
      } catch {}
      await payconfirm.restartPayConfirmWithConfig(nextVpa, config.payconfirm.merchantName);
    }

    const rows = db.prepare("SELECT key, value FROM store_settings").all();
    sendJson(res, 200, {
      settings: Object.fromEntries(rows.map((r) => [r.key, r.value])),
      upiVpa: config.payconfirm.vpa,
    });
    return true;
  }

  throw fail(404, "Admin endpoint not found.");
}

module.exports = { handleAdminRoutes };
