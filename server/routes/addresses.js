"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const { fail, sendJson, readJsonBody } = require("../utils/http");
const { validateAddress } = require("../utils/validation");
const { requireAuth } = require("../middleware/auth");

function formatAddress(a) {
  return {
    id: a.id,
    customerName: a.customer_name,
    mobile: a.mobile,
    email: a.email,
    houseNumber: a.house_number,
    street: a.street,
    city: a.city,
    state: a.state,
    pinCode: a.pin_code,
    landmark: a.landmark || "",
    isDefault: Boolean(a.is_default),
    createdAt: a.created_at,
  };
}

async function handleAddressRoutes(req, res, pathname) {
  const method = req.method;

  if (method === "GET" && pathname === "/api/addresses") {
    const user = requireAuth(req);
    const rows = db
      .prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, updated_at DESC")
      .all(user.id);
    sendJson(res, 200, { addresses: rows.map(formatAddress) });
    return true;
  }

  if (method === "POST" && pathname === "/api/addresses") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const fields = validateAddress(body);
    const now = Date.now();
    const id = crypto.randomUUID();
    const count = db.prepare("SELECT COUNT(*) AS c FROM addresses WHERE user_id = ?").get(user.id).c;
    const isDefault = body.isDefault || count === 0 ? 1 : 0;

    if (isDefault) {
      db.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").run(user.id);
    }

    db.prepare(
      `INSERT INTO addresses(
        id, user_id, customer_name, mobile, email, house_number, street, city, state, pin_code, landmark, is_default, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      id,
      user.id,
      fields.customer_name,
      fields.mobile,
      fields.email,
      fields.house_number,
      fields.street,
      fields.city,
      fields.state,
      fields.pin_code,
      fields.landmark,
      isDefault,
      now,
      now
    );

    const row = db.prepare("SELECT * FROM addresses WHERE id = ?").get(id);
    sendJson(res, 201, { address: formatAddress(row) });
    return true;
  }

  let match;
  if (method === "PUT" && (match = pathname.match(/^\/api\/addresses\/([^/]+)$/))) {
    const user = requireAuth(req);
    const existing = db.prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?").get(match[1], user.id);
    if (!existing) throw fail(404, "Address not found.");

    const body = await readJsonBody(req);
    const fields = validateAddress(body);
    const isDefault = body.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.is_default;
    if (isDefault) {
      db.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").run(user.id);
    }

    db.prepare(
      `UPDATE addresses SET customer_name=?, mobile=?, email=?, house_number=?, street=?, city=?, state=?, pin_code=?, landmark=?, is_default=?, updated_at=? WHERE id=?`
    ).run(
      fields.customer_name,
      fields.mobile,
      fields.email,
      fields.house_number,
      fields.street,
      fields.city,
      fields.state,
      fields.pin_code,
      fields.landmark,
      isDefault,
      Date.now(),
      existing.id
    );

    const row = db.prepare("SELECT * FROM addresses WHERE id = ?").get(existing.id);
    sendJson(res, 200, { address: formatAddress(row) });
    return true;
  }

  if (method === "DELETE" && (match = pathname.match(/^\/api\/addresses\/([^/]+)$/))) {
    const user = requireAuth(req);
    const resDel = db.prepare("DELETE FROM addresses WHERE id = ? AND user_id = ?").run(match[1], user.id);
    if (!resDel.changes) throw fail(404, "Address not found.");
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

module.exports = { handleAddressRoutes, formatAddress };
