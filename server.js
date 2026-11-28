"use strict";
const http = require("node:http");
const path = require("node:path");
const config = require("./server/config");
require("./server/db"); // Ensure DB schema & seeds initialized on startup
const { HttpError, sendJson, serveStaticFile } = require("./server/utils/http");
const payconfirm = require("./server/services/payconfirmClient");
const { handleAuthRoutes } = require("./server/routes/auth");
const { handleProductRoutes } = require("./server/routes/products");
const { handleCartRoutes } = require("./server/routes/cart");
const { handleAddressRoutes } = require("./server/routes/addresses");
const { handleOrderRoutes } = require("./server/routes/orders");
const { handlePaymentRoutes } = require("./server/routes/payments");
const { handleRefundRoutes } = require("./server/routes/refunds");
const { handleAdminRoutes } = require("./server/routes/admin");

const PUBLIC_DIR = path.join(__dirname, "public");

async function routeRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    const pcHealthy = await payconfirm.isHealthy();
    return sendJson(res, 200, { ok: true, payconfirm: pcHealthy, mode: config.paymentMode });
  }

  if (pathname.startsWith("/api/")) {
    if (await handleAuthRoutes(req, res, pathname)) return;
    if (await handleProductRoutes(req, res, url)) return;
    if (await handleCartRoutes(req, res, pathname)) return;
    if (await handleAddressRoutes(req, res, pathname)) return;
    if (await handleOrderRoutes(req, res, url)) return;
    if (await handlePaymentRoutes(req, res, pathname)) return;
    if (await handleRefundRoutes(req, res, pathname)) return;
    if (await handleAdminRoutes(req, res, url)) return;
    return sendJson(res, 404, { error: "API route not found" });
  }

  // Static files
  if (req.method === "GET") {
    if (serveStaticFile(res, PUBLIC_DIR, pathname)) return;
    // Fallback to SPA index.html for client-side routes
    if (serveStaticFile(res, PUBLIC_DIR, "/index.html")) return;
  }

  sendJson(res, 404, { error: "Not found" });
}

function handleHttpRequest(req, res) {
  routeRequest(req, res).catch((err) => {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message, ...(err.details ? { details: err.details } : {}) });
    } else {
      console.error("[Server Error]", err);
      sendJson(res, 500, { error: "Internal server error" });
    }
  });
}

function createAppServer() {
  return http.createServer(handleHttpRequest);
}

async function startServer() {
  try {
    const pc = await payconfirm.ensurePayConfirmRunning();
    console.log(`[Startup] PayConfirm bridge: ${pc.running ? "CONNECTED" : "OFFLINE"} (${pc.url})`);
  } catch (e) {
    console.warn("[Startup] PayConfirm auto-start warning:", e.message);
  }

  const server = createAppServer();
  await new Promise((resolve) => {
    server.listen(config.port, config.host, () => {
      console.log(`MAISON VÉRA Fashion Storefront running at ${config.publicUrl}`);
      console.log(`Admin Login: ${config.adminSeed.email} / ${config.adminSeed.password}`);
      resolve();
    });
  });

  const shutdown = () => {
    payconfirm.stopPayConfirm();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { createAppServer, startServer, handleHttpRequest };
