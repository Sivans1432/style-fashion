"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const { fail, sendJson } = require("../utils/http");
const { getAuthenticatedUser, requireAuth } = require("../middleware/auth");

function hydrateProduct(row) {
  if (!row) return null;
  const images = db
    .prepare("SELECT id, image_url AS imageUrl, alt_text AS altText, sort_order AS sortOrder, is_primary AS isPrimary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC")
    .all(row.id);

  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    slug: row.slug,
    description: row.description,
    categoryId: row.category_id,
    categoryName: row.category_name || "",
    categorySlug: row.category_slug || "",
    gender: row.gender,
    pricePaise: row.price_paise,
    price: Number((row.price_paise / 100).toFixed(2)),
    discountPercent: row.discount_percent,
    finalPricePaise: row.final_price_paise,
    finalPrice: Number((row.final_price_paise / 100).toFixed(2)),
    fabric: row.fabric,
    style: row.style,
    specifications: JSON.parse(row.specifications_json || "{}"),
    stock: row.stock,
    sizes: JSON.parse(row.sizes_json || "[]"),
    colors: JSON.parse(row.colors_json || "[]"),
    rating: row.rating,
    reviewCount: row.review_count,
    isNewArrival: Boolean(row.is_new_arrival),
    isTrending: Boolean(row.is_trending),
    isBestSeller: Boolean(row.is_best_seller),
    isActive: Boolean(row.is_active),
    images,
    primaryImage: images[0] ? images[0].imageUrl : "/assets/images/hero-atelier.jpg",
    createdAt: row.created_at,
  };
}

function getRelatedProducts(product, userId = null, limit = 4) {
  const candidates = db
    .prepare(
      `SELECT p.*, c.name AS category_name, c.slug AS category_slug
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND p.id != ?`
    )
    .all(product.id);

  const productColors = new Set(JSON.parse(product.colors_json || "[]").map((x) => x.toLowerCase()));
  let preferredCategories = new Set();
  if (userId) {
    const wishCats = db
      .prepare(
        `SELECT DISTINCT p.category_id FROM wishlist w JOIN products p ON p.id = w.product_id WHERE w.user_id = ?
         UNION
         SELECT DISTINCT p.category_id FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.user_id = ?`
      )
      .all(userId, userId);
    wishCats.forEach((r) => preferredCategories.add(r.category_id));
  }

  const scored = candidates.map((cand) => {
    let score = 0;
    if (cand.category_id === product.category_id) score += 45;
    if (cand.gender === product.gender) score += 18;
    if (cand.style === product.style) score += 22;

    const candColors = JSON.parse(cand.colors_json || "[]").map((x) => x.toLowerCase());
    const colorOverlap = candColors.filter((c) => productColors.has(c)).length;
    score += colorOverlap * 12;

    const priceDiffRatio = Math.abs(cand.final_price_paise - product.final_price_paise) / Math.max(1, product.final_price_paise);
    if (priceDiffRatio <= 0.35) score += 16;
    else if (priceDiffRatio <= 0.65) score += 8;

    if (preferredCategories.has(cand.category_id)) score += 14;
    if (cand.is_trending) score += 6;
    if (cand.is_best_seller) score += 5;

    return { cand, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => hydrateProduct(x.cand));
}

async function handleProductRoutes(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;

  if (method === "GET" && pathname === "/api/categories") {
    const cats = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count
         FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order ASC, c.name ASC`
      )
      .all();
    sendJson(res, 200, { categories: cats });
    return true;
  }

  if (method === "GET" && pathname === "/api/products") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const category = (url.searchParams.get("category") || "").trim().toLowerCase();
    const gender = (url.searchParams.get("gender") || "").trim().toLowerCase();
    const minPrice = Number(url.searchParams.get("minPrice") || 0);
    const maxPrice = Number(url.searchParams.get("maxPrice") || 0);
    const sort = url.searchParams.get("sort") || "featured";

    const conditions = ["p.is_active = 1"];
    const params = [];

    if (q) {
      conditions.push("(LOWER(p.name) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(p.fabric) LIKE ? OR LOWER(p.style) LIKE ? OR LOWER(c.name) LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }

    if (category && category !== "all") {
      if (category === "new-arrivals") {
        conditions.push("p.is_new_arrival = 1");
      } else if (category === "trending") {
        conditions.push("p.is_trending = 1");
      } else if (category === "best-sellers") {
        conditions.push("p.is_best_seller = 1");
      } else if (category === "mens-fashion") {
        conditions.push("(c.slug = 'mens-fashion' OR LOWER(p.gender) IN ('men', 'unisex'))");
      } else if (category === "womens-fashion") {
        conditions.push("(c.slug = 'womens-fashion' OR LOWER(p.gender) IN ('women', 'unisex'))");
      } else {
        conditions.push("c.slug = ?");
        params.push(category);
      }
    }

    if (gender && gender !== "all") {
      conditions.push("LOWER(p.gender) = ?");
      params.push(gender);
    }

    if (minPrice > 0) {
      conditions.push("p.final_price_paise >= ?");
      params.push(Math.round(minPrice * 100));
    }
    if (maxPrice > 0) {
      conditions.push("p.final_price_paise <= ?");
      params.push(Math.round(maxPrice * 100));
    }

    const orderMap = {
      featured: "p.is_best_seller DESC, p.is_trending DESC, p.created_at DESC",
      "price-asc": "p.final_price_paise ASC",
      "price-desc": "p.final_price_paise DESC",
      rating: "p.rating DESC, p.review_count DESC",
      newest: "p.is_new_arrival DESC, p.created_at DESC",
      discount: "p.discount_percent DESC",
    };
    const orderSql = orderMap[sort] || orderMap.featured;

    const rows = db
      .prepare(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${conditions.join(" AND ")}
         ORDER BY ${orderSql}`
      )
      .all(...params);

    sendJson(res, 200, { products: rows.map(hydrateProduct), total: rows.length });
    return true;
  }

  let match;
  if (method === "GET" && (match = pathname.match(/^\/api\/products\/([^/]+)$/))) {
    const idOrSlug = decodeURIComponent(match[1]);
    const row = db
      .prepare(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE (p.id = ? OR p.slug = ?) AND p.is_active = 1`
      )
      .get(idOrSlug, idOrSlug);

    if (!row) throw fail(404, "Product not found.");
    const user = getAuthenticatedUser(req);
    const product = hydrateProduct(row);
    const related = getRelatedProducts(row, user ? user.id : null, 4);
    sendJson(res, 200, { product, related });
    return true;
  }

  if (method === "GET" && pathname === "/api/wishlist") {
    const user = requireAuth(req);
    const rows = db
      .prepare(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug, w.created_at AS wishlisted_at
         FROM wishlist w
         JOIN products p ON p.id = w.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE w.user_id = ? AND p.is_active = 1
         ORDER BY w.created_at DESC`
      )
      .all(user.id);
    sendJson(res, 200, { items: rows.map(hydrateProduct) });
    return true;
  }

  if (method === "POST" && (match = pathname.match(/^\/api\/wishlist\/([^/]+)$/))) {
    const user = requireAuth(req);
    const productId = match[1];
    const prod = db.prepare("SELECT id FROM products WHERE id = ? AND is_active = 1").get(productId);
    if (!prod) throw fail(404, "Product not found.");
    db.prepare("INSERT OR IGNORE INTO wishlist(id, user_id, product_id, created_at) VALUES(?,?,?,?)").run(
      crypto.randomUUID(),
      user.id,
      productId,
      Date.now()
    );
    sendJson(res, 201, { ok: true, wishlisted: true });
    return true;
  }

  if (method === "DELETE" && (match = pathname.match(/^\/api\/wishlist\/([^/]+)$/))) {
    const user = requireAuth(req);
    db.prepare("DELETE FROM wishlist WHERE user_id = ? AND product_id = ?").run(user.id, match[1]);
    sendJson(res, 200, { ok: true, wishlisted: false });
    return true;
  }

  return false;
}

module.exports = { handleProductRoutes, hydrateProduct };
