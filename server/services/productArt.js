"use strict";
const fs = require("node:fs");
const path = require("node:path");

function shade(hex, pct) {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + Math.round(2.55 * pct)));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + Math.round(2.55 * pct)));
  const b = Math.min(255, Math.max(0, (num & 0xff) + Math.round(2.55 * pct)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function silhouettePath(type, primary, accent) {
  const dark = shade(primary, -18);
  const light = shade(primary, 16);
  switch (type) {
    case "shirt":
      return `
        <path d="M185 110 L235 90 L255 115 L295 115 L315 90 L365 110 L435 190 L385 225 L360 175 L360 445 L190 445 L190 175 L165 225 L115 190 Z" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <path d="M235 90 L275 145 L315 90 L295 115 L255 115 Z" fill="${light}" stroke="${dark}" stroke-width="2"/>
        <line x1="275" y1="145" x2="275" y2="445" stroke="${dark}" stroke-width="2" stroke-dasharray="2 0"/>
        <circle cx="275" cy="185" r="4" fill="${accent}"/>
        <circle cx="275" cy="235" r="4" fill="${accent}"/>
        <circle cx="275" cy="285" r="4" fill="${accent}"/>
        <circle cx="275" cy="335" r="4" fill="${accent}"/>
        <circle cx="275" cy="385" r="4" fill="${accent}"/>
        <rect x="298" y="185" width="42" height="48" rx="4" fill="${light}" fill-opacity="0.35" stroke="${dark}" stroke-width="1.5"/>`;
    case "tshirt":
      return `
        <path d="M190 105 Q275 138 360 105 L430 175 L385 230 L355 195 L355 445 L195 445 L195 195 L165 230 L120 175 Z" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <path d="M225 108 Q275 150 325 108" fill="none" stroke="${dark}" stroke-width="4"/>
        <path d="M225 114 Q275 156 325 114" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.7"/>
        <line x1="195" y1="432" x2="355" y2="432" stroke="${dark}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    case "blazer":
      return `
        <path d="M175 110 L235 88 L275 170 L315 88 L375 110 L435 200 L395 435 L355 435 L350 220 L350 450 L200 450 L200 220 L195 435 L155 435 L115 200 Z" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <path d="M235 88 L275 170 L255 245 L215 160 Z" fill="${light}" stroke="${dark}" stroke-width="2"/>
        <path d="M315 88 L275 170 L295 245 L335 160 Z" fill="${light}" stroke="${dark}" stroke-width="2"/>
        <circle cx="275" cy="275" r="5" fill="${accent}"/>
        <circle cx="275" cy="330" r="5" fill="${accent}"/>
        <rect x="298" y="295" width="38" height="8" rx="2" fill="${dark}" opacity="0.6"/>
        <rect x="214" y="295" width="38" height="8" rx="2" fill="${dark}" opacity="0.6"/>`;
    case "dress":
      return `
        <path d="M225 95 Q275 130 325 95 L355 150 L330 220 L395 455 Q275 475 155 455 L220 220 L195 150 Z" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <path d="M218 220 L332 220" stroke="${accent}" stroke-width="5"/>
        <path d="M240 220 L210 458 M275 220 L275 462 M310 220 L340 458" stroke="${dark}" stroke-width="1.2" opacity="0.35"/>`;
    case "pants":
      return `
        <path d="M195 100 L355 100 L375 455 L300 455 L275 235 L250 455 L175 455 Z" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <rect x="195" y="100" width="160" height="24" fill="${dark}" opacity="0.25"/>
        <line x1="275" y1="124" x2="275" y2="210" stroke="${dark}" stroke-width="2"/>
        <circle cx="275" cy="112" r="4.5" fill="${accent}"/>
        <line x1="230" y1="140" x2="215" y2="445" stroke="${light}" stroke-width="1.5" opacity="0.5"/>
        <line x1="320" y1="140" x2="335" y2="445" stroke="${light}" stroke-width="1.5" opacity="0.5"/>`;
    case "shoes":
      return `
        <path d="M125 320 L175 215 L235 230 Q275 275 340 295 Q420 310 425 355 L425 385 L125 385 Z" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <path d="M120 380 L430 380 L430 405 L120 405 Z" fill="${dark}"/>
        <path d="M120 405 L210 405 L210 422 L120 422 Z" fill="${accent}"/>
        <path d="M235 245 L265 262 M248 258 L278 275 M262 271 L292 288" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`;
    case "bag":
    default:
      return `
        <path d="M215 190 C215 110 335 110 335 190" fill="none" stroke="${dark}" stroke-width="12" stroke-linecap="round"/>
        <path d="M155 190 L395 190 L415 425 L135 425 Z" rx="18" fill="url(#g1)" stroke="${dark}" stroke-width="2.5"/>
        <path d="M155 190 L275 280 L395 190" fill="${light}" fill-opacity="0.35" stroke="${dark}" stroke-width="2"/>
        <rect x="255" y="268" width="40" height="28" rx="6" fill="${accent}" stroke="${dark}" stroke-width="1.5"/>`;
  }
}

function renderGarmentSvg({ title, subtitle, type, primary, accent, bg1, bg2, viewLabel, badge }) {
  const dark = shade(primary, -22);
  const light = shade(primary, 20);
  const pattern =
    viewLabel === "FABRIC & DETAIL"
      ? `<defs>
          <pattern id="weave" width="18" height="18" patternUnits="userSpaceOnUse">
            <rect width="18" height="18" fill="${primary}"/>
            <path d="M0 9 H18 M9 0 V18" stroke="${light}" stroke-width="1.4" opacity="0.25"/>
            <path d="M0 0 L18 18" stroke="${dark}" stroke-width="1" opacity="0.2"/>
          </pattern>
        </defs>
        <rect x="85" y="95" width="380" height="360" rx="28" fill="url(#weave)" stroke="${accent}" stroke-width="2"/>
        <circle cx="275" cy="275" r="95" fill="${light}" fill-opacity="0.18" stroke="${accent}" stroke-width="1.5" stroke-dasharray="6 5"/>
        <text x="275" y="268" text-anchor="middle" fill="#f7f4ef" font-family="Georgia, serif" font-size="22" letter-spacing="4">ATELIER WEAVE</text>
        <text x="275" y="298" text-anchor="middle" fill="${accent}" font-family="system-ui, sans-serif" font-size="13" letter-spacing="3">${subtitle.toUpperCase()}</text>`
      : viewLabel === "EDITORIAL FIT"
      ? `<rect x="75" y="85" width="400" height="385" rx="24" fill="${shade(bg1, 6)}" stroke="${accent}" stroke-opacity="0.35"/>
         <g transform="translate(25,18) scale(0.92)">${silhouettePath(type, light, accent)}</g>
         <rect x="115" y="425" width="320" height="34" rx="17" fill="#0d0d11" fill-opacity="0.72" stroke="${accent}" stroke-opacity="0.4"/>
         <text x="275" y="447" text-anchor="middle" fill="#f7f4ef" font-family="system-ui, sans-serif" font-size="12" letter-spacing="2.5">TAILORED PROPORTION · STUDIO FIT</text>`
      : `<g>${silhouettePath(type, primary, accent)}</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 550 660" width="550" height="660">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${light}"/>
      <stop offset="55%" stop-color="${primary}"/>
      <stop offset="100%" stop-color="${dark}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="40%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="550" height="660" fill="url(#bg)"/>
  <circle cx="275" cy="285" r="240" fill="url(#glow)"/>
  <rect x="22" y="22" width="506" height="616" rx="18" fill="none" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.2"/>
  <text x="44" y="58" fill="${accent}" font-family="system-ui, sans-serif" font-size="11" font-weight="700" letter-spacing="3.5">MAISON VÉRA</text>
  <text x="506" y="58" text-anchor="end" fill="#e8e2d8" opacity="0.65" font-family="system-ui, sans-serif" font-size="11" letter-spacing="2.5">${viewLabel}</text>
  ${pattern}
  <line x1="44" y1="538" x2="506" y2="538" stroke="${accent}" stroke-opacity="0.25"/>
  <text x="44" y="576" fill="#f7f4ef" font-family="Georgia, serif" font-size="23" font-weight="600">${title.slice(0, 32)}</text>
  <text x="44" y="604" fill="#c7bfb3" font-family="system-ui, sans-serif" font-size="13" letter-spacing="1.8">${subtitle.toUpperCase()}</text>
  <rect x="380" y="562" width="126" height="32" rx="16" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-opacity="0.5"/>
  <text x="443" y="583" text-anchor="middle" fill="${accent}" font-family="system-ui, sans-serif" font-size="11" font-weight="700" letter-spacing="1.5">${badge}</text>
</svg>`;
}

function ensureProductImages(outDir, products) {
  const views = [
    { key: "front", label: "STUDIO LOOKBOOK" },
    { key: "detail", label: "FABRIC & DETAIL" },
    { key: "fit", label: "EDITORIAL FIT" },
  ];
  const palettes = [
    ["#17161a", "#26232a"],
    ["#151921", "#202835"],
    ["#1b1715", "#2b231e"],
    ["#141b19", "#1e2a26"],
  ];

  const result = new Map();
  let dirReady = false;
  products.forEach((p, idx) => {
    const [bg1, bg2] = palettes[idx % palettes.length];
    const urls = views.map((v) => {
      const fileName = `${p.slug}-${v.key}.svg`;
      const fullPath = path.join(outDir, fileName);
      if (!fs.existsSync(fullPath)) {
        try {
          if (!dirReady) {
            fs.mkdirSync(outDir, { recursive: true });
            dirReady = true;
          }
          const svg = renderGarmentSvg({
            title: p.name,
            subtitle: `${p.fabric} · ${p.style}`,
            type: p.artType,
            primary: p.artColor,
            accent: p.artAccent || "#d4af37",
            bg1,
            bg2,
            viewLabel: v.label,
            badge: p.badge || "ATELIER",
          });
          fs.writeFileSync(fullPath, svg, "utf8");
        } catch {
          // Read-only filesystem (e.g. Vercel serverless) — SVG files should already be committed in public/assets/products
        }
      }
      return `/assets/products/${fileName}`;
    });
    result.set(p.slug, urls);
  });
  return result;
}

module.exports = { ensureProductImages };
