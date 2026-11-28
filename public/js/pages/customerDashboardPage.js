import { api, esc, formatINR, formatDate } from "../api.js";
import { store, refreshWishlist } from "../state.js";
import { showToast, openModal } from "../components/toast.js";
import { renderProductCard, wireProductGridEvents } from "../components/productCard.js";

const TABS = [
  { id: "profile", label: "My Profile" },
  { id: "orders", label: "My Orders" },
  { id: "pending", label: "Pending Orders" },
  { id: "processing", label: "Processing Orders" },
  { id: "shipped", label: "Shipped Orders" },
  { id: "delivered", label: "Delivered Orders" },
  { id: "cancelled", label: "Cancelled Orders" },
  { id: "refunds", label: "My Refunds" },
  { id: "pending-refunds", label: "Pending Refunds" },
  { id: "successful-refunds", label: "Successful Refunds" },
  { id: "wishlist", label: "Wishlist" },
  { id: "addresses", label: "Saved Addresses" },
  { id: "payments", label: "Payment History" },
];

export async function renderCustomerDashboardPage(root, queryParams) {
  if (!store.user) {
    location.hash = "#/login";
    return;
  }

  let activeTab = queryParams.get("tab") || "orders";
  if (!TABS.some((t) => t.id === activeTab)) activeTab = "orders";

  let orders = [];
  let refunds = [];
  let wishlist = [];
  let addresses = [];
  let transactions = [];

  async function loadAll() {
    const [oRes, rRes, wRes, aRes, pRes] = await Promise.all([
      api("/api/orders"),
      api("/api/refunds"),
      api("/api/wishlist"),
      api("/api/addresses"),
      api("/api/payments/history"),
    ]);
    orders = oRes.orders;
    refunds = rRes.refunds;
    wishlist = wRes.items;
    addresses = aRes.addresses;
    transactions = pRes.transactions;
  }

  await loadAll();

  function render() {
    root.innerHTML = `
      <div class="container dash-shell page-enter">
        <aside class="dash-sidebar">
          <div style="padding:10px 12px 16px;border-bottom:1px solid rgba(255,255,255,0.1);margin-bottom:8px;">
            <div style="font-size:0.72rem;color:var(--gold-bright);letter-spacing:0.14em;text-transform:uppercase;">Client Atelier</div>
            <div class="font-display" style="font-size:1.45rem;color:#fff;">${esc(store.user.name)}</div>
            <div style="font-size:0.78rem;color:var(--ink-light-muted);">${esc(store.user.email)}</div>
          </div>
          ${TABS.map(
            (t) => `<button class="dash-nav-item ${activeTab === t.id ? "active" : ""}" data-tab="${t.id}">${esc(t.label)}</button>`
          ).join("")}
        </aside>

        <section id="cust-dash-main"></section>
      </div>
    `;

    root.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => {
        activeTab = b.dataset.tab;
        render();
      };
    });

    const main = document.getElementById("cust-dash-main");

    if (activeTab === "profile") {
      main.innerHTML = `
        <div class="panel">
          <h2 class="font-display" style="font-size:2rem;margin-bottom:14px;">My Profile</h2>
          <form id="profile-form" style="max-width:460px;">
            <div class="field"><label>Full Name</label><input name="name" class="input" value="${esc(store.user.name)}" required /></div>
            <div class="field"><label>Email</label><input class="input" value="${esc(store.user.email)}" disabled /></div>
            <div class="field"><label>Mobile Number</label><input name="mobile" class="input" maxlength="10" value="${esc(store.user.mobile || "")}" /></div>
            <button class="btn btn-gold">Save Profile</button>
          </form>
        </div>
      `;
      document.getElementById("profile-form").onsubmit = async (e) => {
        e.preventDefault();
        try {
          const res = await api("/api/auth/profile", {
            method: "PUT",
            body: JSON.stringify({ name: e.target.name.value.trim(), mobile: e.target.mobile.value.trim() }),
          });
          store.user = res.user;
          showToast("Profile updated", "success");
          render();
        } catch (err) {
          showToast(err.message, "error");
        }
      };
      return;
    }

    if (["orders", "pending", "processing", "shipped", "delivered", "cancelled"].includes(activeTab)) {
      const filtered = orders.filter((o) => {
        if (activeTab === "orders") return true;
        if (activeTab === "pending") return ["Order Placed", "Payment Confirmed"].includes(o.status);
        if (activeTab === "processing") return ["Processing", "Packed"].includes(o.status);
        if (activeTab === "shipped") return ["Shipped", "Out for Delivery"].includes(o.status);
        if (activeTab === "delivered") return o.status === "Delivered";
        if (activeTab === "cancelled") return o.status === "Cancelled";
        return true;
      });

      const title = TABS.find((t) => t.id === activeTab)?.label || "Orders";
      main.innerHTML = `
        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 class="font-display" style="font-size:2rem;">${esc(title)} (${filtered.length})</h2>
            <a href="#/shop" class="btn btn-outline btn-sm">Shop More</a>
          </div>
          ${
            !filtered.length
              ? `<p style="color:var(--ink-muted);">No orders in this category yet.</p>`
              : filtered.map(renderOrderCard).join("")
          }
        </div>
      `;
      wireOrderActions(main);
      return;
    }

    if (["refunds", "pending-refunds", "successful-refunds"].includes(activeTab)) {
      const filtered = refunds.filter((r) => {
        if (activeTab === "refunds") return true;
        if (activeTab === "pending-refunds") return ["pending", "approved", "processing"].includes(r.status);
        if (activeTab === "successful-refunds") return r.status === "successful";
        return true;
      });
      const title = TABS.find((t) => t.id === activeTab)?.label || "Refunds";
      main.innerHTML = `
        <div class="panel">
          <h2 class="font-display" style="font-size:2rem;margin-bottom:16px;">${esc(title)} (${filtered.length})</h2>
          ${
            !filtered.length
              ? `<p style="color:var(--ink-muted);">No refunds in this section.</p>`
              : `<div class="data-table-wrap"><table class="data-table">
                  <thead><tr><th>Refund #</th><th>Order</th><th>Amount</th><th>Reason</th><th>Status</th><th>Gateway Ref</th></tr></thead>
                  <tbody>
                    ${filtered
                      .map(
                        (r) => `
                      <tr>
                        <td><strong>${esc(r.refundNumber)}</strong><div style="font-size:0.75rem;color:var(--ink-muted);">${formatDate(r.createdAt)}</div></td>
                        <td><a href="#/track/${esc(r.orderId)}" style="text-decoration:underline;">${esc(r.orderNumber)}</a></td>
                        <td><strong>${formatINR(r.amountPaise)}</strong></td>
                        <td>${esc(r.reason)}${r.adminNote ? `<div style="font-size:0.76rem;color:var(--ink-muted);">Note: ${esc(r.adminNote)}</div>` : ""}</td>
                        <td><span class="status-badge ${r.status === "successful" ? "st-green" : r.status === "rejected" ? "st-red" : "st-amber"}">${esc(r.status)}</span></td>
                        <td>${r.transactions?.[0] ? `<code>${esc(r.transactions[0].refundTxnId)}</code>` : "Awaiting transfer"}</td>
                      </tr>`
                      )
                      .join("")}
                  </tbody>
                </table></div>`
          }
        </div>
      `;
      return;
    }

    if (activeTab === "wishlist") {
      main.innerHTML = `
        <div class="panel">
          <h2 class="font-display" style="font-size:2rem;margin-bottom:16px;">Saved Wishlist (${wishlist.length})</h2>
          ${
            !wishlist.length
              ? `<p style="color:var(--ink-muted);">Your wishlist is empty.</p>`
              : `<div class="product-grid" id="dash-wish-grid">${wishlist.map(renderProductCard).join("")}</div>`
          }
        </div>
      `;
      if (wishlist.length) {
        const g = document.getElementById("dash-wish-grid");
        wireProductGridEvents(g, wishlist);
        g.querySelectorAll(".reveal-on-scroll").forEach((el) => el.classList.add("is-visible"));
      }
      return;
    }

    if (activeTab === "addresses") {
      main.innerHTML = `
        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 class="font-display" style="font-size:2rem;">Saved Addresses (${addresses.length})</h2>
            <a href="#/checkout" class="btn btn-outline btn-sm">Manage in Checkout</a>
          </div>
          ${
            !addresses.length
              ? `<p style="color:var(--ink-muted);">No saved addresses yet.</p>`
              : addresses
                  .map(
                    (a) => `
                  <div style="border:1px solid var(--border-subtle);border-radius:12px;padding:14px;margin-bottom:10px;display:flex;justify-content:space-between;gap:12px;">
                    <div>
                      <strong>${esc(a.customerName)}</strong> · ${esc(a.mobile)}
                      <div style="font-size:0.86rem;color:var(--ink-secondary);">${esc(a.houseNumber)}, ${esc(a.street)}, ${esc(a.city)}, ${esc(a.state)} - ${esc(a.pinCode)}</div>
                    </div>
                    <button class="btn btn-outline btn-sm" data-del-addr="${esc(a.id)}">Delete</button>
                  </div>`
                  )
                  .join("")
          }
        </div>
      `;
      main.querySelectorAll("[data-del-addr]").forEach((btn) => {
        btn.onclick = async () => {
          await api(`/api/addresses/${btn.dataset.delAddr}`, { method: "DELETE" });
          await loadAll();
          render();
        };
      });
      return;
    }

    if (activeTab === "payments") {
      main.innerHTML = `
        <div class="panel">
          <h2 class="font-display" style="font-size:2rem;margin-bottom:16px;">Payment History</h2>
          ${
            !transactions.length
              ? `<p style="color:var(--ink-muted);">No transactions recorded yet.</p>`
              : `<div class="data-table-wrap"><table class="data-table">
                  <thead><tr><th>Txn Ref</th><th>Order</th><th>Method</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
                  <tbody>
                    ${transactions
                      .map(
                        (t) => `
                      <tr>
                        <td><code>${esc(t.transaction_ref)}</code></td>
                        <td>${esc(t.order_number)}</td>
                        <td style="text-transform:uppercase;">${esc(t.method)}</td>
                        <td><strong>${formatINR(t.amount_paise)}</strong></td>
                        <td><span class="status-badge ${t.status === "paid" ? "st-green" : "st-red"}">${esc(t.status)}</span></td>
                        <td>${formatDate(t.created_at)}</td>
                      </tr>`
                      )
                      .join("")}
                  </tbody>
                </table></div>`
          }
        </div>
      `;
    }
  }

  function renderOrderCard(o) {
    const canPay = !o.payment || (o.payment.status !== "paid" && o.status !== "Cancelled");
    const canCancel = ["Order Placed", "Payment Confirmed", "Processing", "Packed"].includes(o.status);
    const canRefund = o.payment?.status === "paid" && !o.refund && ["Cancelled", "Delivered", "Payment Confirmed", "Processing"].includes(o.status);

    return `
      <div style="border:1px solid var(--border-subtle);border-radius:14px;padding:16px;margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--border-subtle);">
          <div>
            <strong>${esc(o.orderNumber)}</strong>
            <span style="color:var(--ink-muted);font-size:0.82rem;margin-left:8px;">Placed ${formatDate(o.createdAt)}</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span class="status-badge ${o.status === "Delivered" ? "st-green" : o.status === "Cancelled" ? "st-red" : "st-amber"}">${esc(o.status)}</span>
            <strong>${formatINR(o.totalPaise)}</strong>
          </div>
        </div>
        <div style="margin:10px 0;font-size:0.88rem;color:var(--ink-secondary);">
          ${o.items.map((it) => `${esc(it.productName)} (${esc(it.selectedSize)} × ${it.quantity})`).join(", ")}
        </div>
        ${o.refund ? `<div style="font-size:0.82rem;margin-bottom:8px;color:var(--info);">Refund ${esc(o.refund.refundNumber)}: <strong>${esc(o.refund.status.toUpperCase())}</strong></div>` : ""}
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="#/track/${esc(o.id)}" class="btn btn-outline btn-sm">Track Order</a>
          ${canPay ? `<a href="#/payment/${esc(o.id)}" class="btn btn-gold btn-sm">Complete Payment</a>` : ""}
          ${canCancel ? `<button class="btn btn-outline btn-sm" data-cancel-order="${esc(o.id)}">Cancel Order</button>` : ""}
          ${canRefund ? `<button class="btn btn-primary btn-sm" data-req-refund="${esc(o.id)}">Request Refund</button>` : ""}
        </div>
      </div>
    `;
  }

  function wireOrderActions(container) {
    container.querySelectorAll("[data-cancel-order]").forEach((btn) => {
      btn.onclick = () => {
        openModal(
          "Cancel Order",
          `<form id="cancel-order-form">
            <div class="field"><label>Reason for Cancellation *</label><textarea name="reason" class="textarea" rows="3" required placeholder="Ordered wrong size / changed mind"></textarea></div>
            <button class="btn btn-danger" style="width:100%;">Confirm Order Cancellation</button>
          </form>`,
          (close) => {
            document.getElementById("cancel-order-form").onsubmit = async (e) => {
              e.preventDefault();
              try {
                await api(`/api/orders/${btn.dataset.cancelOrder}/cancel`, {
                  method: "POST",
                  body: JSON.stringify({ reason: e.target.reason.value.trim() }),
                });
                close();
                showToast("Order cancelled successfully", "success");
                await loadAll();
                render();
              } catch (err) {
                showToast(err.message, "error");
              }
            };
          }
        );
      };
    });

    container.querySelectorAll("[data-req-refund]").forEach((btn) => {
      btn.onclick = () => {
        openModal(
          "Request Refund",
          `<form id="req-refund-form">
            <div class="field"><label>Refund Reason *</label><textarea name="reason" class="textarea" rows="3" required placeholder="Cancelled before shipping / fit issue"></textarea></div>
            <button class="btn btn-gold" style="width:100%;">Submit Refund Request</button>
          </form>`,
          (close) => {
            document.getElementById("req-refund-form").onsubmit = async (e) => {
              e.preventDefault();
              try {
                await api("/api/refunds", {
                  method: "POST",
                  body: JSON.stringify({ orderId: btn.dataset.reqRefund, reason: e.target.reason.value.trim() }),
                });
                close();
                showToast("Refund request submitted for admin review", "success");
                await loadAll();
                render();
              } catch (err) {
                showToast(err.message, "error");
              }
            };
          }
        );
      };
    });
  }

  render();
}
