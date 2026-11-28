import { esc, formatINR } from "../api.js";

export function renderSalesBarChart(series = []) {
  const maxVal = Math.max(2, ...series.map((s) => s.salesRs || 0));
  const w = 560;
  const h = 210;
  const padL = 48;
  const padB = 34;
  const plotW = w - padL - 20;
  const plotH = h - padB - 20;
  const barW = Math.floor(plotW / Math.max(1, series.length)) - 14;

  const bars = series
    .map((d, i) => {
      const barH = Math.max(4, Math.round(((d.salesRs || 0) / maxVal) * plotH));
      const x = padL + i * (plotW / Math.max(1, series.length)) + 7;
      const y = 20 + plotH - barH;
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="6" fill="url(#goldBar)" />
          <text x="${x + barW / 2}" y="${h - 12}" text-anchor="middle" fill="#847e75" font-size="11">${esc(d.label)}</text>
          <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" fill="#141318" font-size="10" font-weight="700">₹${Number(d.salesRs || 0).toFixed(2).replace(/\.00$/, "")}</text>
        </g>
      `;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;">
      <defs>
        <linearGradient id="goldBar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#c6a15b"/>
          <stop offset="100%" stop-color="#17171f"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${20 + plotH}" x2="${w - 14}" y2="${20 + plotH}" stroke="rgba(20,19,24,0.12)" />
      ${bars}
    </svg>
  `;
}

export function renderStatusBreakdown(statusCounts = []) {
  if (!statusCounts.length) {
    return `<p style="color:var(--ink-muted);font-size:0.9rem;">No orders recorded yet.</p>`;
  }
  const total = statusCounts.reduce((acc, s) => acc + s.count, 0) || 1;
  const colors = ["#c6a15b", "#137a58", "#285d9c", "#b77014", "#b73535", "#534f49", "#141318"];
  return statusCounts
    .map((s, idx) => {
      const pct = Math.round((s.count / total) * 100);
      const col = colors[idx % colors.length];
      return `
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;font-size:0.82rem;margin-bottom:4px;">
            <strong>${esc(s.status)}</strong>
            <span>${s.count} (${pct}%)</span>
          </div>
          <div style="height:8px;border-radius:99px;background:var(--bg-cream);overflow:hidden;">
            <div style="width:${pct}%;height:100%;background:${col};border-radius:99px;"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

export function renderRefundStatsMini(refundBreakdown = []) {
  if (!refundBreakdown.length) return `<p style="color:var(--ink-muted);font-size:0.86rem;">No refund requests yet.</p>`;
  return refundBreakdown
    .map(
      (r) => `
      <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border-subtle);font-size:0.85rem;">
        <span style="text-transform:capitalize;font-weight:600;">${esc(r.status)}</span>
        <span>${r.count} req · ${formatINR(r.amountPaise)}</span>
      </div>`
    )
    .join("");
}
