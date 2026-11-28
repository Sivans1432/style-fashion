"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const config = require("./config");
const { hashPassword } = require("./utils/crypto");
const { ensureProductImages } = require("./services/productArt");

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
fs.mkdirSync(config.uploadsDir, { recursive: true });

const db = new DatabaseSync(config.dbPath);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

function initSchema() {
  db.exec(`
    -- 1. Users
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      mobile TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 2. Admins
    CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Store Administrator',
      permissions_json TEXT NOT NULL DEFAULT '["all"]',
      last_login_at INTEGER,
      created_at INTEGER NOT NULL
    );

    -- Password Resets
    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reset_code TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    -- 3. Categories
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      parent_group TEXT DEFAULT 'Collection',
      image_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    -- 4. Products
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      category_id TEXT NOT NULL REFERENCES categories(id),
      gender TEXT NOT NULL DEFAULT 'Unisex',
      price_paise INTEGER NOT NULL,
      discount_percent INTEGER NOT NULL DEFAULT 0,
      final_price_paise INTEGER NOT NULL,
      fabric TEXT NOT NULL DEFAULT '100% Cotton',
      style TEXT NOT NULL DEFAULT 'Contemporary',
      specifications_json TEXT NOT NULL DEFAULT '{}',
      stock INTEGER NOT NULL DEFAULT 25,
      sizes_json TEXT NOT NULL DEFAULT '["S","M","L","XL"]',
      colors_json TEXT NOT NULL DEFAULT '[]',
      rating REAL NOT NULL DEFAULT 4.8,
      review_count INTEGER NOT NULL DEFAULT 24,
      is_new_arrival INTEGER NOT NULL DEFAULT 0,
      is_trending INTEGER NOT NULL DEFAULT 0,
      is_best_seller INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 5. Product Images
    CREATE TABLE IF NOT EXISTS product_images (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      alt_text TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_primary INTEGER NOT NULL DEFAULT 0
    );

    -- 6. Carts
    CREATE TABLE IF NOT EXISTS carts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      updated_at INTEGER NOT NULL
    );

    -- 7. Cart Items
    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1,
      selected_size TEXT NOT NULL,
      selected_color TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    -- 8. Addresses
    CREATE TABLE IF NOT EXISTS addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT NOT NULL,
      house_number TEXT NOT NULL,
      street TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pin_code TEXT NOT NULL,
      landmark TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 9. Orders
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      address_snapshot_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Order Placed',
      subtotal_paise INTEGER NOT NULL,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      delivery_charge_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL,
      expected_delivery_date TEXT NOT NULL,
      cancel_reason TEXT,
      cancelled_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 10. Order Items
    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      product_image TEXT DEFAULT '',
      selected_size TEXT NOT NULL,
      selected_color TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price_paise INTEGER NOT NULL,
      discount_percent INTEGER NOT NULL DEFAULT 0,
      line_total_paise INTEGER NOT NULL
    );

    -- 11. Payments
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      method TEXT NOT NULL CHECK(method IN ('card', 'upi', 'wallet')),
      gateway_provider TEXT NOT NULL,
      gateway_payment_id TEXT,
      unique_amount_paise INTEGER NOT NULL,
      base_amount_paise INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'failed', 'cancelled', 'expired')),
      upi_link TEXT,
      upi_vpa TEXT,
      pay_url TEXT,
      payer_info TEXT,
      submitted_utr TEXT,
      customer_claimed_at INTEGER,
      expires_at INTEGER,
      paid_at INTEGER,
      failure_reason TEXT,
      idempotency_key TEXT UNIQUE,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 12. Transactions
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      transaction_ref TEXT NOT NULL UNIQUE,
      gateway_txn_id TEXT,
      utr TEXT,
      method TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      status TEXT NOT NULL,
      raw_response_json TEXT DEFAULT '{}',
      verified_by_gateway INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    -- 13. Refund Requests
    CREATE TABLE IF NOT EXISTS refund_requests (
      id TEXT PRIMARY KEY,
      refund_number TEXT NOT NULL UNIQUE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_paise INTEGER NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'processing', 'successful', 'failed')),
      admin_note TEXT DEFAULT '',
      reviewed_by TEXT REFERENCES users(id),
      reviewed_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 14. Refund Transactions
    CREATE TABLE IF NOT EXISTS refund_transactions (
      id TEXT PRIMARY KEY,
      refund_request_id TEXT NOT NULL REFERENCES refund_requests(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      refund_txn_id TEXT NOT NULL UNIQUE,
      gateway_provider TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('initiated', 'processing', 'successful', 'failed')),
      gateway_response_json TEXT DEFAULT '{}',
      verified_at INTEGER,
      created_at INTEGER NOT NULL
    );

    -- 15. Tracking Updates
    CREATE TABLE IF NOT EXISTS tracking_updates (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      location TEXT DEFAULT 'Maison Véra Atelier Hub',
      updated_by TEXT,
      created_at INTEGER NOT NULL
    );

    -- 16. Wishlist
    CREATE TABLE IF NOT EXISTS wishlist (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      UNIQUE(user_id, product_id)
    );

    -- Store Settings
    CREATE TABLE IF NOT EXISTS store_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id, status);
    CREATE INDEX IF NOT EXISTS idx_refunds_status ON refund_requests(status, created_at DESC);
  `);

  // Safe migration for existing DBs: add submitted_utr / customer_claimed_at columns to payments if missing
  const payCols = db.prepare("PRAGMA table_info(payments)").all();
  if (!payCols.some((c) => c.name === "submitted_utr")) {
    db.exec("ALTER TABLE payments ADD COLUMN submitted_utr TEXT;");
  }
  if (!payCols.some((c) => c.name === "customer_claimed_at")) {
    db.exec("ALTER TABLE payments ADD COLUMN customer_claimed_at INTEGER;");
  }
}

function seedDatabase() {
  const now = Date.now();

  // Seed Admin account
  const existingAdmin = db.prepare("SELECT id FROM users WHERE email = ?").get(config.adminSeed.email);
  if (!existingAdmin) {
    const adminUserId = crypto.randomUUID();
    db.prepare(
      "INSERT INTO users(id, name, email, mobile, password_hash, role, is_active, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)"
    ).run(
      adminUserId,
      config.adminSeed.name,
      config.adminSeed.email,
      "9876543210",
      hashPassword(config.adminSeed.password),
      "admin",
      1,
      now,
      now
    );
    db.prepare(
      "INSERT INTO admins(id, user_id, title, permissions_json, created_at) VALUES(?,?,?,?,?)"
    ).run(crypto.randomUUID(), adminUserId, "Creative & Operations Director", '["all"]', now);
  }

  // Seed Demo Customer account
  const demoCustomerEmail = "ananya@example.com";
  const existingCustomer = db.prepare("SELECT id FROM users WHERE email = ?").get(demoCustomerEmail);
  if (!existingCustomer) {
    const custId = crypto.randomUUID();
    db.prepare(
      "INSERT INTO users(id, name, email, mobile, password_hash, role, is_active, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)"
    ).run(
      custId,
      "Ananya Sharma",
      demoCustomerEmail,
      "9876501234",
      hashPassword("Fashion@123"),
      "customer",
      1,
      now,
      now
    );
    db.prepare("INSERT INTO carts(id, user_id, updated_at) VALUES(?,?,?)").run(crypto.randomUUID(), custId, now);
  }

  // Seed Default Store Settings
  const defaultSettings = [
    ["store_name", "MAISON VÉRA"],
    ["store_tagline", "Contemporary Luxury & Tailored Essentials"],
    ["free_shipping_threshold_paise", "0"],
    ["delivery_charge_paise", "0"],
    ["payment_mode", config.paymentMode],
    ["upi_vpa", config.payconfirm.vpa],
    ["support_email", "concierge@maisonvera.com"],
  ];
  const insertSetting = db.prepare("INSERT OR IGNORE INTO store_settings(key, value, updated_at) VALUES(?,?,?)");
  for (const [k, v] of defaultSettings) insertSetting.run(k, v, now);

  // Seed Categories (all required categories)
  const categoryCount = db.prepare("SELECT COUNT(*) AS c FROM categories").get().c;
  if (categoryCount === 0) {
    const cats = [
      ["Men's Fashion", "mens-fashion", "Tailored menswear, Italian-cut outerwear, and elevated essentials.", "Collections", 1],
      ["Women's Fashion", "womens-fashion", "Draped silks, sculpted tailoring, and modern evening silhouettes.", "Collections", 2],
      ["Shirts", "shirts", "Crisp Egyptian cotton, brushed linen, and silk-blend button-downs.", "Apparel", 3],
      ["T-Shirts", "t-shirts", "Heavyweight Supima jersey and relaxed architectural tees.", "Apparel", 4],
      ["Jeans", "jeans", "Japanese selvedge and rinsed indigo tailored denim.", "Bottoms", 5],
      ["Formal Pants", "formal-pants", "Pleated wool-blend and structured tailored trousers.", "Bottoms", 6],
      ["Casual Pants", "casual-pants", "Relaxed twill chinos, drawstring linen, and weekend trousers.", "Bottoms", 7],
      ["Shoes", "shoes", "Hand-burnished leather loafers, Chelsea boots, and minimal sneakers.", "Footwear", 8],
      ["Accessories", "accessories", "Full-grain leather totes, silk scarves, and minimalist timepieces.", "Finishing", 9],
    ];
    const stmt = db.prepare(
      "INSERT INTO categories(id, name, slug, description, parent_group, sort_order, is_active, created_at) VALUES(?,?,?,?,?,?,1,?)"
    );
    for (const [name, slug, desc, grp, order] of cats) {
      stmt.run(crypto.randomUUID(), name, slug, desc, grp, order, now);
    }
  }

  // Seed Products if empty
  const prodCount = db.prepare("SELECT COUNT(*) AS c FROM products").get().c;
  if (prodCount === 0) {
    const catRows = db.prepare("SELECT id, slug FROM categories").all();
    const catMap = Object.fromEntries(catRows.map((c) => [c.slug, c.id]));

    const catalog = [
      {
        sku: "MV-MEN-001",
        name: "Obsidian Cashmere Atelier Blazer",
        slug: "obsidian-cashmere-atelier-blazer",
        categorySlug: "mens-fashion",
        gender: "Men",
        priceRs: 8999,
        discount: 15,
        fabric: "80% Merino Wool, 20% Mongolian Cashmere",
        style: "Tailored Luxury",
        sizes: ["S", "M", "L", "XL"],
        colors: ["Obsidian Black", "Midnight Navy", "Charcoal"],
        rating: 4.9,
        reviews: 86,
        isNew: 1,
        isTrending: 1,
        isBest: 1,
        artType: "blazer",
        artColor: "#232329",
        artAccent: "#d4af37",
        badge: "BEST SELLER",
        description: "Single-breasted architectural blazer tailored with hand-finished pick stitching, horn buttons, and breathable Bemberg cupro lining.",
        specs: { Fit: "Modern Tailored", Collar: "Notched Lapel", Lining: "100% Bemberg Cupro", Care: "Dry Clean Only", Origin: "Atelier Milan / Mumbai" },
      },
      {
        sku: "MV-WMN-002",
        name: "Champagne Silk Draped Wrap Dress",
        slug: "champagne-silk-draped-wrap-dress",
        categorySlug: "womens-fashion",
        gender: "Women",
        priceRs: 6499,
        discount: 10,
        fabric: "100% 22-Momme Mulberry Silk",
        style: "Evening Editorial",
        sizes: ["XS", "S", "M", "L"],
        colors: ["Champagne Gold", "Ivory Pearl", "Espresso"],
        rating: 4.9,
        reviews: 112,
        isNew: 1,
        isTrending: 1,
        isBest: 1,
        artType: "dress",
        artColor: "#c8a97e",
        artAccent: "#f4e2b8",
        badge: "NEW ARRIVAL",
        description: "Fluid bias-cut mulberry silk silhouette with an elongated waist tie, mother-of-pearl cuff closures, and luminous satin finish.",
        specs: { Fit: "Fluid Draped", Length: "Midi", Closure: "Wrap Tie & Concealed Zip", Care: "Gentle Dry Clean", Origin: "Atelier Studio" },
      },
      {
        sku: "MV-SHT-003",
        name: "Amalfi Pure Linen Mandarin Shirt",
        slug: "amalfi-pure-linen-mandarin-shirt",
        categorySlug: "shirts",
        gender: "Men",
        priceRs: 2999,
        discount: 12,
        fabric: "100% Belgian Flax Linen",
        style: "Smart Casual",
        sizes: ["S", "M", "L", "XL", "XXL"],
        colors: ["Ivory White", "Sage Mist", "Sandstone"],
        rating: 4.8,
        reviews: 74,
        isNew: 1,
        isTrending: 0,
        isBest: 1,
        artType: "shirt",
        artColor: "#e6dfd3",
        artAccent: "#b89652",
        badge: "SUMMER EDIT",
        description: "Breathable European flax linen washed with natural enzymes for a velvety drape and effortless all-day comfort.",
        specs: { Fit: "Relaxed Tailored", Collar: "Mandarin Band", Buttons: "Mother of Pearl", Care: "Cold Gentle Wash", GSM: "165 GSM" },
      },
      {
        sku: "MV-SHT-004",
        name: "Savile Oxford Striped Dress Shirt",
        slug: "savile-oxford-striped-dress-shirt",
        categorySlug: "shirts",
        gender: "Men",
        priceRs: 3499,
        discount: 15,
        fabric: "100% 2-Ply Egyptian Giza Cotton",
        style: "Formal Tailored",
        sizes: ["S", "M", "L", "XL"],
        colors: ["Slate Blue", "Crisp Ivory", "Charcoal"],
        rating: 4.7,
        reviews: 59,
        isNew: 0,
        isTrending: 1,
        isBest: 0,
        artType: "shirt",
        artColor: "#4f6880",
        artAccent: "#d9c297",
        badge: "TRENDING",
        description: "Crisp two-ply Giza cotton shirt featuring structured semi-spread collar stays and single-needle tailored seams.",
        specs: { Fit: "Slim Tailored", Collar: "Semi-Spread", Cuff: "Convertible Barrel", Care: "Machine Wash Cold", GSM: "145 GSM" },
      },
      {
        sku: "MV-TSH-005",
        name: "Supima Heavyweight Architectural Tee",
        slug: "supima-heavyweight-architectural-tee",
        categorySlug: "t-shirts",
        gender: "Unisex",
        priceRs: 1699,
        discount: 10,
        fabric: "100% Combed Supima Cotton (260 GSM)",
        style: "Minimal Streetwear",
        sizes: ["XS", "S", "M", "L", "XL"],
        colors: ["Obsidian Black", "Warm Ecru", "Olive Slate"],
        rating: 4.9,
        reviews: 164,
        isNew: 1,
        isTrending: 1,
        isBest: 1,
        artType: "tshirt",
        artColor: "#2c2e33",
        artAccent: "#d4af37",
        badge: "BEST SELLER",
        description: "Dropped-shoulder heavyweight Supima cotton jersey with double-ribbed mock neckline and silky mercerized handfeel.",
        specs: { Fit: "Boxy Relaxed", Neckline: "Thick Ribbed Crew", Weight: "260 GSM", Care: "Cold Wash Inside Out", Origin: "Atelier Knit Lab" },
      },
      {
        sku: "MV-TSH-006",
        name: "Sienna Ribbed Atelier Knit Polo Tee",
        slug: "sienna-ribbed-atelier-knit-polo-tee",
        categorySlug: "t-shirts",
        gender: "Women",
        priceRs: 2199,
        discount: 15,
        fabric: "70% Modal, 30% Silk Knit",
        style: "Smart Minimal",
        sizes: ["XS", "S", "M", "L"],
        colors: ["Terracotta Clay", "Ivory", "Espresso"],
        rating: 4.7,
        reviews: 43,
        isNew: 1,
        isTrending: 0,
        isBest: 0,
        artType: "tshirt",
        artColor: "#9d5a42",
        artAccent: "#f1d7b0",
        badge: "NEW ARRIVAL",
        description: "Fine-gauge silk-modal knit tee with sculpted open-placket collar and breathable second-skin drape.",
        specs: { Fit: "Contoured", Collar: "Open Johnny Collar", Gauge: "14GG Fine Knit", Care: "Hand Wash Cold" },
      },
      {
        sku: "MV-JNS-007",
        name: "Kyoto Selvedge Tapered Indigo Jeans",
        slug: "kyoto-selvedge-tapered-indigo-jeans",
        categorySlug: "jeans",
        gender: "Men",
        priceRs: 4299,
        discount: 12,
        fabric: "13.5oz Japanese Selvedge Denim",
        style: "Heritage Casual",
        sizes: ["28", "30", "32", "34", "36"],
        colors: ["Deep Indigo", "Washed Slate", "Noir Black"],
        rating: 4.8,
        reviews: 95,
        isNew: 0,
        isTrending: 1,
        isBest: 1,
        artType: "pants",
        artColor: "#263b59",
        artAccent: "#d49b54",
        badge: "BEST SELLER",
        description: "Rope-dyed Japanese selvedge denim with subtle 2% comfort stretch, antique brass rivets, and clean tapered leg.",
        specs: { Fit: "Athletic Tapered", Rise: "Mid-Rise", Weight: "13.5 oz", Hardware: "YKK Antique Brass", Care: "Wash Cold Separately" },
      },
      {
        sku: "MV-JNS-008",
        name: "Palais High-Rise Wide Leg Denim",
        slug: "palais-high-rise-wide-leg-denim",
        categorySlug: "jeans",
        gender: "Women",
        priceRs: 3999,
        discount: 10,
        fabric: "100% Organic Rigid Cotton Denim",
        style: "Editorial Casual",
        sizes: ["26", "28", "30", "32", "34"],
        colors: ["Vintage Wash", "Ecru Cream", "Charcoal Wash"],
        rating: 4.8,
        reviews: 68,
        isNew: 1,
        isTrending: 1,
        isBest: 0,
        artType: "pants",
        artColor: "#486588",
        artAccent: "#e7c998",
        badge: "TRENDING",
        description: "Elongated high-waisted wide-leg silhouette crafted from organic Turkish cotton with artisanal enzyme wash.",
        specs: { Fit: "High-Rise Wide", Inseam: "31 inches", Pockets: "5-Pocket Classic", Care: "Cold Machine Wash" },
      },
      {
        sku: "MV-FRM-009",
        name: "Monte Carlo Double-Pleated Wool Trousers",
        slug: "monte-carlo-double-pleated-wool-trousers",
        categorySlug: "formal-pants",
        gender: "Men",
        priceRs: 4799,
        discount: 15,
        fabric: "Super 120s Virgin Wool Blend",
        style: "Formal Tailored",
        sizes: ["28", "30", "32", "34", "36"],
        colors: ["Anthracite Grey", "Obsidian", "Warm Taupe"],
        rating: 4.9,
        reviews: 54,
        isNew: 0,
        isTrending: 1,
        isBest: 1,
        artType: "pants",
        artColor: "#383b42",
        artAccent: "#d4af37",
        badge: "TAILORED",
        description: "Sartorial double-pleated formal trousers with side-tab waist adjusters, crisp front crease, and knee-lined drape.",
        specs: { Fit: "Sartorial Tapered", Waist: "Side-Tab Adjusters", Lining: "Half-Lined Cupro", Care: "Dry Clean Only" },
      },
      {
        sku: "MV-FRM-010",
        name: "Elysée Tailored Ivory Wide Trousers",
        slug: "elysee-tailored-ivory-wide-trousers",
        categorySlug: "formal-pants",
        gender: "Women",
        priceRs: 4299,
        discount: 10,
        fabric: "65% Viscose, 30% Virgin Wool, 5% Elastane",
        style: "Executive Luxury",
        sizes: ["XS", "S", "M", "L", "XL"],
        colors: ["Ivory Pearl", "Obsidian", "Camel"],
        rating: 4.8,
        reviews: 49,
        isNew: 1,
        isTrending: 0,
        isBest: 0,
        artType: "pants",
        artColor: "#ddd5c7",
        artAccent: "#b5914d",
        badge: "NEW ARRIVAL",
        description: "Fluid architectural formal trousers with high-waisted horn button closure and crease-resistant drape.",
        specs: { Fit: "High-Rise Wide", Closure: "Hook & Bar Zip", Pockets: "Slanted Side & Welt", Care: "Dry Clean" },
      },
      {
        sku: "MV-CAS-011",
        name: "Riviera Drawstring Linen Chinos",
        slug: "riviera-drawstring-linen-chinos",
        categorySlug: "casual-pants",
        gender: "Men",
        priceRs: 2799,
        discount: 10,
        fabric: "55% Linen, 45% Organic Cotton Twill",
        style: "Resort Casual",
        sizes: ["28", "30", "32", "34", "36"],
        colors: ["Olive Sage", "Sandstone", "Navy"],
        rating: 4.7,
        reviews: 61,
        isNew: 1,
        isTrending: 1,
        isBest: 0,
        artType: "pants",
        artColor: "#536252",
        artAccent: "#d8c39b",
        badge: "TRENDING",
        description: "Breathable linen-cotton casual pants featuring concealed internal drawstring and relaxed straight cut.",
        specs: { Fit: "Relaxed Straight", Waist: "Elasticated Back + Drawcord", GSM: "210 GSM", Care: "Cold Machine Wash" },
      },
      {
        sku: "MV-CAS-012",
        name: "Soho Relaxed Cargo Chino Trousers",
        slug: "soho-relaxed-cargo-chino-trousers",
        categorySlug: "casual-pants",
        gender: "Unisex",
        priceRs: 3199,
        discount: 15,
        fabric: "100% Brushed Peached Cotton Twill",
        style: "Urban Contemporary",
        sizes: ["S", "M", "L", "XL"],
        colors: ["Espresso Brown", "Charcoal", "Khaki Stone"],
        rating: 4.6,
        reviews: 37,
        isNew: 0,
        isTrending: 0,
        isBest: 1,
        artType: "pants",
        artColor: "#5e4638",
        artAccent: "#d9b882",
        badge: "BEST SELLER",
        description: "Minimalist concealed-pocket utility casual pants finished with soft peached cotton handfeel.",
        specs: { Fit: "Relaxed Taper", Pockets: "6 Concealed Pockets", Care: "Gentle Machine Wash" },
      },
      {
        sku: "MV-SHS-013",
        name: "Firenze Hand-Burnished Penny Loafers",
        slug: "firenze-hand-burnished-penny-loafers",
        categorySlug: "shoes",
        gender: "Men",
        priceRs: 7499,
        discount: 12,
        fabric: "Full-Grain Italian Calfskin Leather",
        style: "Heritage Footwear",
        sizes: ["UK 7", "UK 8", "UK 9", "UK 10", "UK 11"],
        colors: ["Cognac Espresso", "Obsidian Black"],
        rating: 4.9,
        reviews: 88,
        isNew: 1,
        isTrending: 1,
        isBest: 1,
        artType: "shoes",
        artColor: "#6e422b",
        artAccent: "#dfb46f",
        badge: "BEST SELLER",
        description: "Goodyear-welted Italian calfskin penny loafers with cushioned vegetable-tanned footbed and stacked leather heel.",
        specs: { Construction: "Blake-Stitched / Welted", Upper: "Full-Grain Calfskin", Sole: "Leather with Rubber Grip", Care: "Leather Balm & Tree" },
      },
      {
        sku: "MV-SHS-014",
        name: "Minimalist Nappa Court Sneakers",
        slug: "minimalist-nappa-court-sneakers",
        categorySlug: "shoes",
        gender: "Unisex",
        priceRs: 5299,
        discount: 10,
        fabric: "Supple Nappa Leather & Margom Cup Sole",
        style: "Smart Minimal",
        sizes: ["UK 5", "UK 6", "UK 7", "UK 8", "UK 9", "UK 10"],
        colors: ["Chalk White", "Obsidian", "Stone Grey"],
        rating: 4.8,
        reviews: 129,
        isNew: 1,
        isTrending: 1,
        isBest: 1,
        artType: "shoes",
        artColor: "#e8e3da",
        artAccent: "#c5a059",
        badge: "TRENDING",
        description: "Clean-lined luxury court sneakers handcrafted in supple Nappa leather with waxed cotton laces.",
        specs: { Upper: "Full-Grain Nappa", Lining: "Breathable Calfskin", Sole: "28mm Natural Rubber", Care: "Damp Cloth Wipe" },
      },
      {
        sku: "MV-ACC-015",
        name: "Palazzo Structured Leather Atelier Tote",
        slug: "palazzo-structured-leather-atelier-tote",
        categorySlug: "accessories",
        gender: "Women",
        priceRs: 6899,
        discount: 15,
        fabric: "Pebbled Full-Grain Tuscan Leather",
        style: "Luxury Carryall",
        sizes: ["One Size"],
        colors: ["Cognac Tan", "Obsidian Black", "Champagne"],
        rating: 4.9,
        reviews: 77,
        isNew: 1,
        isTrending: 1,
        isBest: 1,
        artType: "bag",
        artColor: "#8a5a3c",
        artAccent: "#e4c27a",
        badge: "NEW ARRIVAL",
        description: "Architectural leather tote with suede-lined interior, 14-inch laptop sleeve, and brushed champagne-gold hardware.",
        specs: { Dimensions: "38 x 28 x 14 cm", Hardware: "Brushed Brass", Interior: "Microsuede + Zip Pocket", Strap: "Detachable Crossbody" },
      },
      {
        sku: "MV-WMN-016",
        name: "Belleville Double-Breasted Trench Blazer",
        slug: "belleville-double-breasted-trench-blazer",
        categorySlug: "womens-fashion",
        gender: "Women",
        priceRs: 7999,
        discount: 15,
        fabric: "Italian Gabardine Wool-Silk",
        style: "Tailored Luxury",
        sizes: ["XS", "S", "M", "L"],
        colors: ["Warm Camel", "Obsidian Black", "Pearl Ivory"],
        rating: 4.8,
        reviews: 52,
        isNew: 1,
        isTrending: 1,
        isBest: 0,
        artType: "blazer",
        artColor: "#b8966b",
        artAccent: "#f4dfba",
        badge: "NEW ARRIVAL",
        description: "Sculpted double-breasted blazer with peak lapels, tonal horn buttons, and architectural shoulder line.",
        specs: { Fit: "Tailored Hourglass", Lapel: "Peak Lapel", Lining: "Silk-Touch Viscose", Care: "Dry Clean Only" },
      },
    ];

    const artMap = ensureProductImages(path.join(config.rootDir, "public", "assets", "products"), catalog);
    const insertProd = db.prepare(`
      INSERT INTO products(
        id, sku, name, slug, description, category_id, gender,
        price_paise, discount_percent, final_price_paise, fabric, style,
        specifications_json, stock, sizes_json, colors_json,
        rating, review_count, is_new_arrival, is_trending, is_best_seller, is_active, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)
    `);
    const insertImg = db.prepare(
      "INSERT INTO product_images(id, product_id, image_url, alt_text, sort_order, is_primary) VALUES(?,?,?,?,?,?)"
    );

    catalog.forEach((item, index) => {
      const pid = crypto.randomUUID();
      const pricePaise = item.priceRs * 100;
      const finalPaise = Math.round(pricePaise * (100 - item.discount) / 100);
      const createdAt = now - (catalog.length - index) * 3600000;
      insertProd.run(
        pid,
        item.sku,
        item.name,
        item.slug,
        item.description,
        catMap[item.categorySlug],
        item.gender,
        pricePaise,
        item.discount,
        finalPaise,
        item.fabric,
        item.style,
        JSON.stringify(item.specs),
        35,
        JSON.stringify(item.sizes),
        JSON.stringify(item.colors),
        item.rating,
        item.reviews,
        item.isNew,
        item.isTrending,
        item.isBest,
        createdAt,
        now
      );

      // Attach generated bespoke studio images (plus optional editorial png on flagship items)
      const urls = artMap.get(item.slug) || [];
      urls.forEach((url, imgIdx) => {
        insertImg.run(crypto.randomUUID(), pid, url, `${item.name} view ${imgIdx + 1}`, imgIdx, imgIdx === 0 ? 1 : 0);
      });
    });
  }

  // Apply Under-₹2 pricing mode once across seeded catalog & delivery settings
  const under2Flag = db.prepare("SELECT value FROM store_settings WHERE key = 'under_2rs_prices_applied'").get();
  if (!under2Flag) {
    db.prepare("INSERT OR REPLACE INTO store_settings(key, value, updated_at) VALUES('free_shipping_threshold_paise', '0', ?)").run(now);
    db.prepare("INSERT OR REPLACE INTO store_settings(key, value, updated_at) VALUES('delivery_charge_paise', '0', ?)").run(now);
    const allSeeded = db.prepare("SELECT id, discount_percent FROM products WHERE sku LIKE 'MV-%' ORDER BY created_at ASC").all();
    const updProd = db.prepare("UPDATE products SET price_paise = ?, final_price_paise = ?, updated_at = ? WHERE id = ?");
    allSeeded.forEach((p, idx) => {
      const targetFinalPaise = 60 + ((idx * 5) % 45); // ₹0.60 to ₹1.00 (so +0.01..0.99 paise stays under ₹2.00!)
      const mrpPaise = Math.round((targetFinalPaise * 100) / Math.max(10, 100 - p.discount_percent));
      updProd.run(mrpPaise, targetFinalPaise, now, p.id);
    });
    db.prepare("INSERT INTO store_settings(key, value, updated_at) VALUES('under_2rs_prices_applied', '1', ?)").run(now);
  }

  // Ensure store_settings reflects configured PAYCONFIRM_UPI_VPA
  db.prepare("INSERT OR REPLACE INTO store_settings(key, value, updated_at) VALUES('upi_vpa', ?, ?)").run(config.payconfirm.vpa, now);
}

initSchema();
seedDatabase();

module.exports = { db };
