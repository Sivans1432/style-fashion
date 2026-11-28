import { api, esc, formatINR, formatDate } from "../api.js";
import { store } from "../state.js";

const STAGES = [
  "Order Placed",
  "Payment Confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
];

export async function renderTrackingPage(root, orderId) {
  if (!store.user) {
    location.hash = "#/login";
    return;
  }

  try {
    const { order } = await api(`/api/orders/${encodeURIComponent(orderId)}`);
    const currentIdx = STAGES.indexOf(order.status);
    const isCancelled = order.status === "Cancelled";
    const addr = order.address || {};

    root.innerHTML = `
      <div class="container page-enter" style="padding:32px 0 64px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px;">
          <div>
            <a href="#/dashboard" style="font-size:0.84rem;color:var(--ink-muted);">← Back to Dashboard</a>
            <h1 class="font-display" style="font-size:2.4rem;">Order Tracking · ${esc(order.orderNumber)}</h1>
          </div>
          <span class="status-badge ${isCancelled ? "st-red" : order.status === "Delivered" ? "st-green" : "st-amber"}">${esc(order.status)}</span>
        </div>

        <div class="panel" style="margin-bottom:24px;">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;padding-bottom:18px;border-bottom:1px solid var(--border-subtle);">
            <div><small style="color:var(--ink-muted);display:block;">ORDER DATE</small><strong>${formatDate(order.createdAt)}</strong></div>
            <div><small style="color:var(--ink-muted);display:block;">EXPECTED DELIVERY</small><strong>${isCancelled ? "Cancelled" : formatDate(order.expectedDeliveryDate)}</strong></div>
            <div><small style="color:var(--ink-muted);display:block;">TOTAL AMOUNT</small><strong>${formatINR(order.totalPaise)}</strong></div>
            <div><small style="color:var(--ink-muted);display:block;">PAYMENT STATUS</small><strong>${esc(order.payment ? order.payment.status.toUpperCase() : "UNPAID")}</strong></div>
          </div>

          ${
            isCancelled
              ? `<div style="margin-top:18px;padding:16px;border-radius:12px;background:var(--danger-bg);color:var(--danger);">
                  <strong>Order Cancelled:</strong> ${esc(order.cancelReason || "Cancelled")}
                </div>`
              : `<div class="track-stepper">
                  ${STAGES.map((st, idx) => {
                    const cls = idx < currentIdx ? "done" : idx === currentIdx ? "current" : "";
                    return `
                      <div class="track-step ${cls}">
                        <div class="track-dot">${idx <= currentIdx ? "✓" : idx + 1}</div>
                        <div class="track-label">${esc(st)}</div>
                      </div>`;
                  }).join("")}
                </div>`
          }
        </div>

        <div class="two-col">
          <div class="panel">
            <h3 class="font-display" style="font-size:1.65rem;margin-bottom:14px;">Tracking Updates Timeline</h3>
            <div style="display:flex;flex-direction:column;gap:14px;">
              ${(order.trackingUpdates || [])
                .slice()
                .reverse()
                .map(
                  (u) => `
                <div style="border-left:3px solid var(--gold);padding-left:14px;">
                  <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <strong>${esc(u.title)}</strong>
                    <span style="font-size:0.78rem;color:var(--ink-muted);">${new Date(u.created_at).toLocaleString("en-IN")}</span>
                  </div>
                  <p style="font-size:0.86rem;color:var(--ink-secondary);margin-top:2px;">${esc(u.description)}</p>
                  <span style="font-size:0.76rem;color:var(--ink-muted);">${esc(u.location || "")}</span>
                </div>`
                )
                .join("")}
            </div>
          </div>

          <div class="panel">
            <h3 class="font-display" style="font-size:1.65rem;margin-bottom:14px;">Order Details</h3>
            ${order.items
              .map(
                (it) => `
              <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid var(--border-subtle);">
                <img src="${esc(it.productImage)}" style="width:58px;height:70px;object-fit:cover;border-radius:8px;background:#17161a;" />
                <div style="flex:1;">
                  <strong>${esc(it.productName)}</strong>
                  <div style="font-size:0.8rem;color:var(--ink-muted);">${esc(it.selectedSize)} · ${esc(it.selectedColor)} · Qty ${it.quantity}</div>
                </div>
                <strong>${formatINR(it.lineTotalPaise)}</strong>
              </div>`
              )
              .join("")}
            <div style="font-size:0.86rem;color:var(--ink-secondary);margin-top:12px;">
              <strong>Ship To:</strong> ${esc(addr.customerName)}, ${esc(addr.houseNumber)}, ${esc(addr.street)}, ${esc(addr.city)}, ${esc(addr.state)} - ${esc(addr.pinCode)}
            </div>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="container" style="padding:40px 0;"><div class="panel">${esc(err.message)}</div></div>`;
  }
}
