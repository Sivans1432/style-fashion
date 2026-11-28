import { api, esc, formatINR, formatDate } from "../api.js";
import { store } from "../state.js";

export async function renderSuccessPage(root, orderId) {
  if (!store.user) {
    location.hash = "#/login";
    return;
  }

  try {
    const { order } = await api(`/api/orders/${encodeURIComponent(orderId)}`);
    if (!order.payment || order.payment.status !== "paid") {
      location.hash = `#/payment/${order.id}`;
      return;
    }

    const addr = order.address || {};
    root.innerHTML = `
      <div class="container page-enter" style="padding:36px 0 64px;max-width:860px;">
        <div class="panel" style="text-align:center;border:1px solid var(--border-gold);padding:38px 28px;">
          <div style="width:68px;height:68px;border-radius:50%;background:var(--success-bg);color:var(--success);font-size:2rem;display:grid;place-items:center;margin:0 auto 14px;">✓</div>
          <span class="status-badge st-green" style="margin-bottom:10px;">Gateway Verified · Order Confirmed</span>
          <h1 class="font-display" style="font-size:2.6rem;">Payment Successful</h1>
          <p style="color:var(--ink-secondary);margin-top:6px;">Thank you for shopping with Maison Véra. Your atelier pieces are being prepared.</p>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:24px 0;text-align:left;background:var(--bg-ivory);padding:18px;border-radius:14px;">
            <div><small style="color:var(--ink-muted);display:block;">ORDER ID</small><strong>${esc(order.orderNumber)}</strong></div>
            <div><small style="color:var(--ink-muted);display:block;">TRANSACTION ID</small><strong>${esc(order.payment.transactionRef || order.payment.gatewayTxnId)}</strong></div>
            <div><small style="color:var(--ink-muted);display:block;">TOTAL PAID</small><strong>${formatINR(order.payment.uniqueAmountPaise)}</strong></div>
            <div><small style="color:var(--ink-muted);display:block;">EXPECTED DELIVERY</small><strong>${formatDate(order.expectedDeliveryDate)}</strong></div>
          </div>

          <div style="text-align:left;margin-bottom:22px;">
            <h3 class="font-display" style="font-size:1.5rem;margin-bottom:10px;">Items Ordered</h3>
            ${order.items
              .map(
                (it) => `
              <div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-subtle);font-size:0.9rem;">
                <span>${esc(it.productName)} (${esc(it.selectedSize)} · ${esc(it.selectedColor)}) × ${it.quantity}</span>
                <strong>${formatINR(it.lineTotalPaise)}</strong>
              </div>`
              )
              .join("")}
          </div>

          <div style="text-align:left;background:var(--bg-cream);padding:14px 16px;border-radius:12px;font-size:0.88rem;margin-bottom:24px;">
            <strong>Delivery Address:</strong> ${esc(addr.customerName)}, ${esc(addr.houseNumber)}, ${esc(addr.street)}, ${esc(addr.city)}, ${esc(addr.state)} - ${esc(addr.pinCode)} (Mob: ${esc(addr.mobile)})
          </div>

          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
            <a href="#/track/${esc(order.id)}" class="btn btn-gold btn-luxury">TRACK MY ORDER</a>
            <a href="#/dashboard" class="btn btn-outline">My Orders & Dashboard</a>
            <a href="#/shop" class="btn btn-outline">Continue Shopping</a>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="container" style="padding:40px 0;"><div class="panel">${esc(err.message)}</div></div>`;
  }
}
