"use strict";
const { db } = require("../db");
const config = require("../config");
const { verifyToken } = require("../utils/crypto");
const { fail } = require("../utils/http");

function extractToken(req) {
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  const cookie = req.headers.cookie || "";
  const m = cookie.match(/(?:^|;\s*)mv_token=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function getAuthenticatedUser(req) {
  const token = extractToken(req);
  if (!token) return null;
  const decoded = verifyToken(token, config.sessionSecret);
  if (!decoded || !decoded.uid) return null;
  const user = db
    .prepare("SELECT id, name, email, mobile, role, is_active, created_at FROM users WHERE id = ?")
    .get(decoded.uid);
  if (!user || !user.is_active) return null;
  return user;
}

function requireAuth(req) {
  const user = getAuthenticatedUser(req);
  if (!user) throw fail(401, "Authentication required. Please log in.");
  return user;
}

function requireAdmin(req) {
  const user = requireAuth(req);
  if (user.role !== "admin") throw fail(403, "Admin privileges required.");
  const adminRow = db.prepare("SELECT * FROM admins WHERE user_id = ?").get(user.id);
  if (!adminRow) throw fail(403, "Admin profile not active.");
  return { user, admin: adminRow };
}

module.exports = {
  getAuthenticatedUser,
  requireAuth,
  requireAdmin,
};
