"use strict";
const crypto = require("node:crypto");
const { db } = require("../db");
const config = require("../config");
const { hashPassword, verifyPassword, signToken } = require("../utils/crypto");
const { fail, sendJson, readJsonBody } = require("../utils/http");
const { isEmail, isMobile } = require("../utils/validation");
const { requireAuth } = require("../middleware/auth");

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    mobile: u.mobile || "",
    role: u.role,
    createdAt: u.created_at,
  };
}

function issueAuthCookie(token) {
  return `mv_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`;
}

async function handleAuthRoutes(req, res, pathname) {
  const method = req.method;

  if (method === "POST" && pathname === "/api/auth/register") {
    const body = await readJsonBody(req);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const mobile = String(body.mobile || "").replace(/\s+/g, "").trim();
    const password = String(body.password || "");

    if (name.length < 2) throw fail(400, "Full name must be at least 2 characters.");
    if (!isEmail(email)) throw fail(400, "Please enter a valid email address.");
    if (mobile && !isMobile(mobile)) throw fail(400, "Please enter a valid 10-digit mobile number.");
    if (password.length < 6) throw fail(400, "Password must be at least 6 characters long.");

    const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (exists) throw fail(409, "An account with this email already exists.");

    const now = Date.now();
    const userId = crypto.randomUUID();
    db.prepare(
      "INSERT INTO users(id, name, email, mobile, password_hash, role, is_active, created_at, updated_at) VALUES(?,?,?,?,?,'customer',1,?,?)"
    ).run(userId, name, email, mobile || null, hashPassword(password), now, now);

    db.prepare("INSERT INTO carts(id, user_id, updated_at) VALUES(?,?,?)").run(crypto.randomUUID(), userId, now);

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    const token = signToken({ uid: user.id, role: user.role }, config.sessionSecret);
    sendJson(
      res,
      201,
      { token, user: sanitizeUser(user) },
      { "Set-Cookie": issueAuthCookie(token) }
    );
    return true;
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await readJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!isEmail(email) || !password) {
      throw fail(400, "Email and password are required.");
    }

    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw fail(401, "Invalid email or password.");
    }
    if (!user.is_active) {
      throw fail(403, "This account has been deactivated.");
    }

    if (user.role === "admin") {
      db.prepare("UPDATE admins SET last_login_at = ? WHERE user_id = ?").run(Date.now(), user.id);
    }

    const token = signToken({ uid: user.id, role: user.role }, config.sessionSecret);
    sendJson(
      res,
      200,
      { token, user: sanitizeUser(user) },
      { "Set-Cookie": issueAuthCookie(token) }
    );
    return true;
  }

  if (method === "POST" && pathname === "/api/auth/forgot-password") {
    const body = await readJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    if (!isEmail(email)) throw fail(400, "Enter a valid email address.");

    const user = db.prepare("SELECT id, email FROM users WHERE email = ?").get(email);
    let devResetCode = null;
    if (user) {
      const code = String(crypto.randomInt(100000, 999999));
      const now = Date.now();
      db.prepare("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0").run(user.id);
      db.prepare(
        "INSERT INTO password_resets(id, user_id, reset_code, expires_at, used, created_at) VALUES(?,?,?,?,0,?)"
      ).run(crypto.randomUUID(), user.id, code, now + 15 * 60000, now);
      if (config.nodeEnv !== "production") devResetCode = code;
    }

    sendJson(res, 200, {
      ok: true,
      message: "If an account matches this email, a 6-digit password reset code has been generated.",
      ...(devResetCode ? { devResetCode } : {}),
    });
    return true;
  }

  if (method === "POST" && pathname === "/api/auth/reset-password") {
    const body = await readJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const resetCode = String(body.resetCode || "").trim();
    const newPassword = String(body.newPassword || "");

    if (!isEmail(email) || !resetCode || newPassword.length < 6) {
      throw fail(400, "Valid email, 6-digit reset code, and new password (min 6 chars) are required.");
    }

    const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (!user) throw fail(400, "Invalid reset code or email.");

    const reset = db
      .prepare(
        "SELECT * FROM password_resets WHERE user_id = ? AND reset_code = ? AND used = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1"
      )
      .get(user.id, resetCode, Date.now());
    if (!reset) throw fail(400, "Reset code is invalid or expired.");

    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
      hashPassword(newPassword),
      Date.now(),
      user.id
    );
    db.prepare("UPDATE password_resets SET used = 1 WHERE id = ?").run(reset.id);

    sendJson(res, 200, { ok: true, message: "Password updated successfully. You can now sign in." });
    return true;
  }

  if (method === "GET" && pathname === "/api/auth/me") {
    const user = requireAuth(req);
    sendJson(res, 200, { user: sanitizeUser(user) });
    return true;
  }

  if (method === "PUT" && pathname === "/api/auth/profile") {
    const user = requireAuth(req);
    const body = await readJsonBody(req);
    const name = String(body.name || user.name).trim();
    const mobile = String(body.mobile ?? user.mobile ?? "").replace(/\s+/g, "").trim();
    if (name.length < 2) throw fail(400, "Name must be at least 2 characters.");
    if (mobile && !isMobile(mobile)) throw fail(400, "Enter a valid 10-digit mobile number.");

    db.prepare("UPDATE users SET name = ?, mobile = ?, updated_at = ? WHERE id = ?").run(
      name,
      mobile || null,
      Date.now(),
      user.id
    );
    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
    sendJson(res, 200, { user: sanitizeUser(updated) });
    return true;
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    sendJson(
      res,
      200,
      { ok: true },
      { "Set-Cookie": "mv_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" }
    );
    return true;
  }

  return false;
}

module.exports = { handleAuthRoutes };
