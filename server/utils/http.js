"use strict";
const fs = require("node:fs");
const path = require("node:path");

class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function fail(status, message, details = null) {
  return new HttpError(status, message, details);
}

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

function sendText(res, status, text, contentType = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  res.end(text);
}

function readRawBody(req, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(fail(413, "Request payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJsonBody(req, maxBytes = 6 * 1024 * 1024) {
  const raw = await readRawBody(req, maxBytes);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw fail(400, "Invalid JSON payload");
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function serveStaticFile(res, baseDir, reqPath) {
  const decoded = decodeURIComponent(reqPath.split("?")[0]);
  const safePath = path.normalize(decoded).replace(/^(\.\.[\/\\])+/, "");
  let fullPath = path.join(baseDir, safePath === "\\" || safePath === "/" ? "index.html" : safePath);

  if (!fullPath.startsWith(path.resolve(baseDir))) {
    return false;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return false;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const isCodeOrDoc = [".html", ".js", ".css"].includes(ext);
  res.writeHead(200, {
    "Content-Type": mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": isCodeOrDoc ? "no-store, no-cache, must-revalidate" : "public, max-age=3600",
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

module.exports = {
  HttpError,
  fail,
  sendJson,
  sendText,
  readRawBody,
  readJsonBody,
  serveStaticFile,
};
