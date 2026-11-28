import { api, esc, formatINR, formatDate } from "../api.js";
import { store } from "../state.js";
import { showToast, openModal } from "../components/toast.js";
import { renderSalesBarChart, renderStatusBreakdown, renderRefundStatsMini } from "../components/charts.js";

const ADMIN_NAV = [
  { id: "overview", label: "1. Dashboard Overview" },
  { id: "products", label: "2. Product Management" },
  { id: "categories", label: "3. Categories" },
  { id: "orders-all", label: "4. All Orders" },
  { id: "orders-pending", label: "5. Pending Orders" },
  { id: "orders-processing", label: "6. Processing Orders" },
  { id: "orders-shipped", label: "7. Shipped Orders" },
  { id: "orders-delivered", label: "8. Delivered Orders" },
  { id: "orders-cancelled", label: "9. Cancelled Orders" },
  { id: "refunds-all", label: "10. Refund Management" },
  { id: "refunds-pending", label: "11. Pending Refunds" },
  { id: "refunds-approved", label: "12. Approved Refunds" },
  { id: "refunds-rejected", label: "13. Rejected Refunds" },
  { id: "refunds-successful", label: "14. Successful Refunds" },
  { id: "customers", label: "15. Customers" },
  { id: "transactions", label: "16. Payment Transactions" },
  { id: "reports", label: "17. Reports" },
  { id: "settings", label: "18. Settings" },
];

export async function renderAdminDashboardPage(root) {
  if (!store.user || store.user.role !== "admin") {
    showToast("Admin access required", "error");
    location.hash = "#/login";
    return;
  }

  let activeSection = "overview";

  async function renderSection() {
    root.innerHTML = `
      <div class="container dash-shell page-enter">
        <aside class="dash-sidebar">
          <div style="padding:10px 12px 16px;border-bottom:1px solid rgba(255,255,255,0.1);margin-bottom:8px;">
            <div style="font-size:0.72rem;color:var(--gold-bright);letter-spacing:0.14em;text-transform:uppercase;">Host Command Center</div>
            <div class="font-display" style="font-size:1.45rem;color:#fff;">Admin Atelier</div>
            <div style="font-size:0.76rem;color:var(--ink-light-muted);">${esc(store.user.email)}</div>
          </div>
          ${ADMIN_NAV.map(
            (n) => `<button class="dash-nav-item ${activeSection === n.id ? "active" : ""}" data-sec="${n.id}">${esc(n.label)}</button>`
          ).join("")}
        </aside>
        <section id="admin-main-slot"><div class="skeleton" style="height:400px;"></div></section>
      </div>
    `;

    root.querySelectorAll("[data-sec]").forEach((btn) => {
      btn.onclick = () => {
        activeSection = btn.dataset.sec;
        renderSection();
      };
    });

    const main = document.getElementById("admin-main-slot");

    try {
      if (activeSection === "overview") {
        const data = await api("/api/admin/overview");
        const m = data.metrics;
        main.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h1 class="font-display" style="font-size:2.2rem;">Dashboard Overview</h1>
            <span class="status-badge ${data.payconfirmConnected ? "st-green" : "st-red"}">
              PayConfirm Gateway: ${data.payconfirmConnected ? "ONLINE" : "OFFLINE"}
            </span>
          </div>
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">Total Sales</div><div class="kpi-value">${formatINR(m.totalSalesPaise)}</div></div>
            <div class="kpi-card"><div class="kpi-label">Total Orders</div><div class="kpi-value">${m.totalOrders}</div></div>
            <div class="kpi-card"><div class="kpi-label">Pending Orders</div><div class="kpi-value">${m.pendingOrders}</div></div>
            <div class="kpi-card"><div class="kpi-label">Delivered Orders</div><div class="kpi-value">${m.deliveredOrders}</div></div>
            <div class="kpi-card"><div class="kpi-label">Cancelled Orders</div><div class="kpi-value">${m.cancelledOrders}</div></div>
            <div class="kpi-card"><div class="kpi-label">Total Customers</div><div class="kpi-value">${m.totalCustomers}</div></div>
            <div class="kpi-card"><div class="kpi-label">Pending Refund Amt</div><div class="kpi-value">${formatINR(m.pendingRefundPaise)}</div></div>
            <div class="kpi-card"><div class="kpi-label">Completed Refunds</div><div class="kpi-value">${formatINR(m.completedRefundPaise)}</div></div>
          </div>
          <div class="charts-grid">
            <div class="panel">
              <h3 class="font-display" style="font-size:1.5rem;margin-bottom:10px;">7-Day Revenue Trend</h3>
              ${renderSalesBarChart(data.charts.salesSeries)}
            </div>
            <div class="panel">
              <h3 class="font-display" style="font-size:1.5rem;margin-bottom:10px;">Orders by Stage</h3>
              ${renderStatusBreakdown(data.charts.orderStatusBreakdown)}
              <h4 style="margin:18px 0 8px;font-size:0.84rem;text-transform:uppercase;color:var(--ink-muted);">Refund Pipeline</h4>
              ${renderRefundStatsMini(data.charts.refundBreakdown)}
            </div>
          </div>
        `;
        return;
      }

      if (activeSection === "products") {
        const [{ products }, { categories }] = await Promise.all([api("/api/admin/products"), api("/api/admin/categories")]);
        main.innerHTML = `
          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
              <h2 class="font-display" style="font-size:2rem;">Product Management (${products.length})</h2>
              <button class="btn btn-gold btn-sm" id="add-product-btn">+ Add Product</button>
            </div>
            <div class="data-table-wrap"><table class="data-table">
              <thead><tr><th>Piece</th><th>Category</th><th>Price</th><th>Discount</th><th>Stock</th><th>Actions</th></tr></thead>
              <tbody>
                ${products
                  .map(
                    (p) => `
                  <tr>
                    <td style="display:flex;gap:10px;align-items:center;">
                      <img src="${esc(p.primaryImage)}" style="width:44px;height:52px;object-fit:cover;border-radius:6px;" />
                      <div><strong>${esc(p.name)}</strong><div style="font-size:0.75rem;color:var(--ink-muted);">${esc(p.sku)}</div></div>
                    </td>
                    <td>${esc(p.categoryName)}</td>
                    <td><strong>${formatINR(p.finalPricePaise)}</strong><div style="font-size:0.74rem;color:var(--ink-muted);">MRP ${formatINR(p.pricePaise)}</div></td>
                    <td>${p.discountPercent}%</td>
                    <td>${p.stock}</td>
                    <td>
                      <button class="btn btn-outline btn-sm" data-edit-prod="${esc(p.id)}">Edit</button>
                      <button class="btn btn-danger btn-sm" data-del-prod="${esc(p.id)}">Delete</button>
                    </td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table></div>
          </div>
        `;

        const openProductModal = (prod = null) => {
          let uploadedImages = prod ? prod.images.map((i) => i.imageUrl) : [];
          openModal(
            prod ? "Edit Product" : "Add New Fashion Product",
            `<form id="adm-prod-form">
              <div class="field"><label>Product Name *</label><input name="name" class="input" value="${esc(prod?.name || "")}" required /></div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div class="field"><label>Category *</label>
                  <select name="categoryId" class="select">
                    ${categories.map((c) => `<option value="${esc(c.id)}" ${prod?.categoryId === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
                  </select>
                </div>
                <div class="field"><label>Gender</label>
                  <select name="gender" class="select">
                    ${["Men", "Women", "Unisex"].map((g) => `<option value="${g}" ${prod?.gender === g ? "selected" : ""}>${g}</option>`).join("")}
                  </select>
                </div>
                <div class="field"><label>MRP (₹) *</label><input name="price" type="number" class="input" value="${prod ? prod.price : 2999}" required /></div>
                <div class="field"><label>Discount (%)</label><input name="discountPercent" type="number" min="0" max="90" class="input" value="${prod ? prod.discountPercent : 10}" /></div>
                <div class="field"><label>Stock *</label><input name="stock" type="number" min="0" class="input" value="${prod ? prod.stock : 25}" required /></div>
                <div class="field"><label>Fabric</label><input name="fabric" class="input" value="${esc(prod?.fabric || "100% Organic Cotton")}" /></div>
              </div>
              <div class="field"><label>Sizes (comma-separated)</label><input name="sizes" class="input" value="${esc(prod ? prod.sizes.join(",") : "S,M,L,XL")}" /></div>
              <div class="field"><label>Colours (comma-separated)</label><input name="colors" class="input" value="${esc(prod ? prod.colors.join(",") : "Obsidian Black,Ivory")}" /></div>
              <div class="field"><label>Description</label><textarea name="description" class="textarea" rows="3">${esc(prod?.description || "")}</textarea></div>
              <div class="field"><label>Upload Product Image</label><input id="prod-img-file" type="file" accept="image/*" class="input" /></div>
              <button class="btn btn-gold" style="width:100%;">${prod ? "Update Product" : "Create Product"}</button>
            </form>`,
            (close) => {
              document.getElementById("prod-img-file").onchange = (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  uploadedImages = [reader.result, ...uploadedImages];
                  showToast("Image ready to upload", "info");
                };
                reader.readAsDataURL(file);
              };
              document.getElementById("adm-prod-form").onsubmit = async (e) => {
                e.preventDefault();
                const f = e.target;
                const payload = {
                  name: f.name.value.trim(),
                  categoryId: f.categoryId.value,
                  gender: f.gender.value,
                  price: Number(f.price.value),
                  discountPercent: Number(f.discountPercent.value),
                  stock: Number(f.stock.value),
                  fabric: f.fabric.value.trim(),
                  sizes: f.sizes.value.split(",").map((s) => s.trim()).filter(Boolean),
                  colors: f.colors.value.split(",").map((s) => s.trim()).filter(Boolean),
                  description: f.description.value.trim(),
                  images: uploadedImages,
                };
                try {
                  if (prod) await api(`/api/admin/products/${prod.id}`, { method: "PUT", body: JSON.stringify(payload) });
                  else await api("/api/admin/products", { method: "POST", body: JSON.stringify(payload) });
                  close();
                  showToast(prod ? "Product updated" : "Product created", "success");
                  renderSection();
                } catch (err) {
                  showToast(err.message, "error");
                }
              };
            }
          );
        };

        document.getElementById("add-product-btn").onclick = () => openProductModal(null);
        main.querySelectorAll("[data-edit-prod]").forEach((b) => {
          b.onclick = () => openProductModal(products.find((x) => x.id === b.dataset.editProd));
        });
        main.querySelectorAll("[data-del-prod]").forEach((b) => {
          b.onclick = async () => {
            await api(`/api/admin/products/${b.dataset.delProd}`, { method: "DELETE" });
            showToast("Product removed", "info");
            renderSection();
          };
        });
        return;
      }

      if (activeSection === "categories") {
        const { categories } = await api("/api/admin/categories");
        main.innerHTML = `
          <div class="panel">
            <h2 class="font-display" style="font-size:2rem;margin-bottom:14px;">Categories</h2>
            <form id="new-cat-form" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:18px;">
              <input name="name" class="input" style="flex:1;min-width:180px;" placeholder="New Category Name" required />
              <input name="description" class="input" style="flex:2;min-width:220px;" placeholder="Description" />
              <button class="btn btn-gold btn-sm">Create Category</button>
            </form>
            <div class="data-table-wrap"><table class="data-table">
              <thead><tr><th>Name</th><th>Slug</th><th>Products</th><th>Status</th></tr></thead>
              <tbody>
                ${categories
                  .map(
                    (c) => `<tr><td><strong>${esc(c.name)}</strong></td><td><code>${esc(c.slug)}</code></td><td>${c.product_count}</td><td>${c.is_active ? "Active" : "Inactive"}</td></tr>`
                  )
                  .join("")}
              </tbody>
            </table></div>
          </div>
        `;
        document.getElementById("new-cat-form").onsubmit = async (e) => {
          e.preventDefault();
          try {
            await api("/api/admin/categories", {
              method: "POST",
              body: JSON.stringify({ name: e.target.name.value.trim(), description: e.target.description.value.trim() }),
            });
            showToast("Category created", "success");
            renderSection();
          } catch (err) {
            showToast(err.message, "error");
          }
        };
        return;
      }

      if (activeSection.startsWith("orders-")) {
        const mapStatus = {
          "orders-all": "all",
          "orders-pending": "Pending",
          "orders-processing": "Processing",
          "orders-shipped": "Shipped",
          "orders-delivered": "Delivered",
          "orders-cancelled": "Cancelled",
        };
        const st = mapStatus[activeSection] || "all";
        const catFilter = main.dataset.catFilter || "all";
        const [{ orders }, { categories }] = await Promise.all([
          api(`/api/admin/orders?status=${encodeURIComponent(st)}&category=${encodeURIComponent(catFilter)}`),
          api("/api/admin/categories"),
        ]);

        main.innerHTML = `
          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
              <h2 class="font-display" style="font-size:2rem;">Orders (${orders.length})</h2>
              <div style="display:flex;gap:8px;">
                <input id="adm-ord-q" class="input" placeholder="Search Order / Customer" style="width:200px;" />
                <select id="adm-ord-cat" class="select" style="width:170px;">
                  <option value="all" ${catFilter === "all" ? "selected" : ""}>All Categories</option>
                  ${categories.map((c) => `<option value="${esc(c.slug)}" ${catFilter === c.slug ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
                </select>
              </div>
            </div>
            <div class="data-table-wrap"><table class="data-table" id="adm-orders-table">
              <thead><tr><th>Order</th><th>Customer</th><th>Amount</th><th>Payment</th><th>Status</th><th>Update Stage</th></tr></thead>
              <tbody>
                ${orders
                  .map(
                    (o) => `
                  <tr data-ord-text="${esc([o.orderNumber, o.customerName, o.customerEmail, o.status].join(" ").toLowerCase())}">
                    <td><strong>${esc(o.orderNumber)}</strong><div style="font-size:0.75rem;color:var(--ink-muted);">${formatDate(o.createdAt)}</div></td>
                    <td>${esc(o.customerName)}<div style="font-size:0.75rem;color:var(--ink-muted);">${esc(o.customerEmail)}</div></td>
                    <td><strong>${formatINR(o.totalPaise)}</strong></td>
                    <td>${o.payment ? `${esc(o.payment.method.toUpperCase())} · <span class="status-badge ${o.payment.status === "paid" ? "st-green" : "st-amber"}">${esc(o.payment.status)}</span>` : "Unpaid"}</td>
                    <td><span class="status-badge ${o.status === "Delivered" ? "st-green" : o.status === "Cancelled" ? "st-red" : "st-amber"}">${esc(o.status)}</span></td>
                    <td>
                      <div style="display:flex;gap:6px;">
                        <select class="select" data-stage-sel="${esc(o.id)}" style="padding:6px 8px;font-size:0.8rem;">
                          ${["Order Placed", "Payment Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery", "Delivered", "Cancelled"]
                            .map((s) => `<option value="${s}" ${o.status === s ? "selected" : ""}>${s}</option>`)
                            .join("")}
                        </select>
                        <button class="btn btn-primary btn-sm" data-save-stage="${esc(o.id)}">Update</button>
                      </div>
                    </td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table></div>
          </div>
        `;

        document.getElementById("adm-ord-q").oninput = (e) => {
          const q = e.target.value.toLowerCase();
          main.querySelectorAll("#adm-orders-table tbody tr").forEach((tr) => {
            tr.hidden = q && !tr.dataset.ordText.includes(q);
          });
        };
        document.getElementById("adm-ord-cat").onchange = (e) => {
          main.dataset.catFilter = e.target.value;
          renderSection();
        };

        main.querySelectorAll("[data-save-stage]").forEach((btn) => {
          btn.onclick = async () => {
            const id = btn.dataset.saveStage;
            const sel = main.querySelector(`[data-stage-sel="${id}"]`);
            await api(`/api/admin/orders/${id}/status`, {
              method: "PUT",
              body: JSON.stringify({ status: sel.value }),
            });
            showToast(`Order moved to ${sel.value}`, "success");
            renderSection();
          };
        });
        return;
      }

      if (activeSection.startsWith("refunds-")) {
        const mapR = {
          "refunds-all": "all",
          "refunds-pending": "pending",
          "refunds-approved": "approved",
          "refunds-rejected": "rejected",
          "refunds-successful": "successful",
        };
        const filterStatus = mapR[activeSection] || "all";
        const { refunds } = await api(`/api/admin/refunds?status=${encodeURIComponent(filterStatus)}`);

        main.innerHTML = `
          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
              <div>
                <h2 class="font-display" style="font-size:2rem;">Refund Management (${refunds.length})</h2>
                <p style="font-size:0.84rem;color:var(--ink-muted);">Approval and Gateway Money Transfer are strictly separated. Refunds become Successful only after gateway verification.</p>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${["refunds-all", "refunds-pending", "refunds-approved", "refunds-rejected", "refunds-successful"]
                  .map((id) => `<button class="cat-chip ${activeSection === id ? "active" : ""}" data-r-jump="${id}">${esc(id.replace("refunds-", "").toUpperCase())}</button>`)
                  .join("")}
              </div>
            </div>
            ${
              !refunds.length
                ? `<p style="color:var(--ink-muted);">No refund requests in this category.</p>`
                : `<div class="data-table-wrap"><table class="data-table">
                    <thead><tr><th>Refund #</th><th>Order</th><th>Customer</th><th>Amount</th><th>Reason</th><th>Status</th><th>Gateway Txn</th><th>Actions</th></tr></thead>
                    <tbody>
                      ${refunds
                        .map(
                          (r) => `
                        <tr>
                          <td><strong>${esc(r.refundNumber)}</strong><div style="font-size:0.75rem;color:var(--ink-muted);">${formatDate(r.createdAt)}</div></td>
                          <td>${esc(r.orderNumber)}<div style="font-size:0.75rem;color:var(--ink-muted);">${esc(r.paymentMethod.toUpperCase())}</div></td>
                          <td>${esc(r.customerName)}<div style="font-size:0.75rem;color:var(--ink-muted);">${esc(r.customerEmail)}</div></td>
                          <td><strong>${formatINR(r.amountPaise)}</strong></td>
                          <td>${esc(r.reason)}</td>
                          <td><span class="status-badge ${r.status === "successful" ? "st-green" : r.status === "rejected" ? "st-red" : r.status === "approved" ? "st-blue" : "st-amber"}">${esc(r.status)}</span></td>
                          <td>${r.transactions?.[0] ? `<code>${esc(r.transactions[0].refundTxnId)}</code>` : "—"}</td>
                          <td>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                              ${r.status === "pending" ? `<button class="btn btn-primary btn-sm" data-r-approve="${esc(r.id)}">Approve</button><button class="btn btn-danger btn-sm" data-r-reject="${esc(r.id)}">Reject</button>` : ""}
                              ${r.status === "approved" ? `<button class="btn btn-gold btn-sm" data-r-process="${esc(r.id)}">Process Gateway Refund</button>` : ""}
                              ${r.status === "successful" ? `<button class="btn btn-outline btn-sm" data-r-verify="${esc(r.id)}">Verify Status</button>` : ""}
                            </div>
                          </td>
                        </tr>`
                        )
                        .join("")}
                    </tbody>
                  </table></div>`
            }
          </div>
        `;

        main.querySelectorAll("[data-r-jump]").forEach((b) => {
          b.onclick = () => {
            activeSection = b.dataset.rJump;
            renderSection();
          };
        });
        main.querySelectorAll("[data-r-approve]").forEach((b) => {
          b.onclick = async () => {
            await api(`/api/admin/refunds/${b.dataset.rApprove}/approve`, { method: "POST", body: JSON.stringify({}) });
            showToast("Refund approved! Now click Process Gateway Refund to transfer funds.", "info");
            renderSection();
          };
        });
        main.querySelectorAll("[data-r-reject]").forEach((b) => {
          b.onclick = async () => {
            await api(`/api/admin/refunds/${b.dataset.rReject}/reject`, { method: "POST", body: JSON.stringify({ adminNote: "Declined by admin" }) });
            showToast("Refund rejected", "info");
            renderSection();
          };
        });
        main.querySelectorAll("[data-r-process]").forEach((b) => {
          b.onclick = async () => {
            b.disabled = true;
            try {
              const res = await api(`/api/admin/refunds/${b.dataset.rProcess}/process`, { method: "POST", body: JSON.stringify({}) });
              showToast(`Gateway refund confirmed! Txn: ${res.refundTransaction.refund_txn_id}`, "success");
              renderSection();
            } catch (err) {
              showToast(err.message, "error");
              b.disabled = false;
            }
          };
        });
        main.querySelectorAll("[data-r-verify]").forEach((b) => {
          b.onclick = async () => {
            const res = await api(`/api/admin/refunds/${b.dataset.rVerify}/verify`);
            showToast(`Verified: ${res.verified} (${res.refundTransaction?.refund_txn_id || ""})`, "success");
          };
        });
        return;
      }

      if (activeSection === "customers") {
        const { customers } = await api("/api/admin/customers");
        main.innerHTML = `
          <div class="panel">
            <h2 class="font-display" style="font-size:2rem;margin-bottom:14px;">Customers (${customers.length})</h2>
            <div class="data-table-wrap"><table class="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Mobile</th><th>Orders</th><th>Total Spent</th><th>Joined</th></tr></thead>
              <tbody>
                ${customers
                  .map(
                    (c) => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.email)}</td><td>${esc(c.mobile || "—")}</td><td>${c.order_count}</td><td><strong>${formatINR(c.total_spent_paise)}</strong></td><td>${formatDate(c.created_at)}</td></tr>`
                  )
                  .join("")}
              </tbody>
            </table></div>
          </div>
        `;
        return;
      }

      if (activeSection === "transactions") {
        const data = await api("/api/admin/transactions");
        main.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:20px;">
            <div class="panel">
              <h2 class="font-display" style="font-size:2rem;margin-bottom:14px;">Store Payment Transactions (${data.transactions.length})</h2>
              <div class="data-table-wrap"><table class="data-table">
                <thead><tr><th>Txn Ref</th><th>Order</th><th>Customer</th><th>Method</th><th>Amount</th><th>Status</th><th>UTR / Gateway ID</th></tr></thead>
                <tbody>
                  ${data.transactions
                    .map(
                      (t) => `<tr><td><code>${esc(t.transaction_ref)}</code></td><td>${esc(t.order_number)}</td><td>${esc(t.customer_name)}</td><td>${esc(t.method.toUpperCase())}</td><td><strong>${formatINR(t.amount_paise)}</strong></td><td><span class="status-badge ${t.status === "paid" ? "st-green" : "st-red"}">${esc(t.status)}</span></td><td><code>${esc(t.utr || t.gateway_txn_id || "—")}</code></td></tr>`
                    )
                    .join("")}
                </tbody>
              </table></div>
            </div>

            <div class="panel">
              <h3 class="font-display" style="font-size:1.65rem;margin-bottom:8px;">Automatic Confirmation Setup (Zero Manual Admin Clicks)</h3>
              <p style="font-size:0.86rem;color:var(--ink-secondary);margin-bottom:12px;">
                Connect your Android phone (receiving <strong>IPPB ••••8666</strong> SMS &amp; <strong>PhonePe</strong> alerts) to auto-confirm orders in 1–5 seconds with zero admin clicks:
              </p>
              <div style="background:var(--bg-ivory);border:1px solid var(--border-gold);border-radius:12px;padding:14px;font-size:0.82rem;line-height:1.7;">
                <div><strong>Open Store on Phone (Same Wi-Fi):</strong> <code>http://${esc(data.watcherSetup?.lanIps?.[0] || "YOUR_PC_IP")}:${esc(data.watcherSetup?.storePort || 3000)}</code></div>
                <div><strong>POST Endpoint (Same Wi-Fi):</strong> <code>http://${esc(data.watcherSetup?.lanIps?.[0] || "YOUR_PC_IP")}:${esc(data.watcherSetup?.payconfirmPort || 8080)}/api/sms</code></div>
                <div><strong>Header:</strong> <code>x-watcher-secret: ${esc(data.watcherSetup?.watcherSecret || "")}</code></div>
                <div><strong>JSON Body:</strong> <code>{"sms":"{notification_or_sms_text}","source":"notification"}</code></div>
                <div><strong>Termux Watcher (<code>D:\\payment code\\watcher\\start.sh</code>):</strong> <code>SENDER_MATCH="${esc(data.watcherSetup?.senderMatch)}"</code> · <code>NOTIFY_APPS="${esc(data.watcherSetup?.notifyApps)}"</code></div>
              </div>
              <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
                <button class="btn btn-outline btn-sm" id="dl-watcher-sh">Download Ready start.sh</button>
                <button class="btn btn-outline btn-sm" id="dl-watcher-js">Download watcher.js</button>
              </div>
            </div>

            <div class="panel">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap;">
                <h3 class="font-display" style="font-size:1.65rem;">Live PayConfirm (D:\\payment code) Feed</h3>
                <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  <button class="cat-chip active" data-pc-flt="review">Needs Review (UTR)</button>
                  <button class="cat-chip" data-pc-flt="paid">Paid</button>
                  <button class="cat-chip" data-pc-flt="all">All</button>
                  <button class="btn btn-outline btn-sm" id="refresh-txns-btn">Refresh</button>
                </div>
              </div>
              <div class="data-table-wrap"><table class="data-table" id="pc-feed-table">
                <thead><tr><th>Order</th><th>Customer</th><th>Unique Amt</th><th>Status</th><th>UTR</th><th>Action</th></tr></thead>
                <tbody>
                  ${(data.payconfirmPayments || [])
                    .map(
                      (p) => {
                        const displayUtr = p.utr || p.submittedUtr;
                        const hasUtr = p.status !== "paid" && Boolean(p.submittedUtr);
                        const catTag = p.status === "paid" ? "paid" : hasUtr ? "review" : "other";
                        return `<tr data-pc-cat="${catTag}" style="${hasUtr ? "background:rgba(198,161,91,0.14);" : ""}">
                          <td><strong>${esc(p.storeOrderNumber || p.orderId)}</strong></td>
                          <td>${esc(p.customerName || p.payer || "—")}<div style="font-size:0.74rem;color:var(--ink-muted);">${esc(p.customerEmail || "")}</div></td>
                          <td><strong>₹${esc(p.amount)}</strong></td>
                          <td><span class="status-badge ${p.status === "paid" ? "st-green" : hasUtr ? "st-blue" : "st-amber"}">${hasUtr ? "UTR Submitted" : esc(p.status)}</span></td>
                          <td>${displayUtr ? `<code style="font-weight:700;">${esc(displayUtr)}</code>` : "—"}</td>
                          <td>
                            ${
                              p.status !== "paid"
                                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                                    <button class="btn ${hasUtr ? "btn-gold" : "btn-primary"} btn-sm" data-pc-mark="${esc(p.paymentId)}" data-pc-utr="${esc(p.submittedUtr || "")}">Mark Paid</button>
                                    ${hasUtr ? `<button class="btn btn-danger btn-sm" data-pc-reject="${esc(p.paymentId)}">Reject Fake</button>` : ""}
                                   </div>`
                                : "Verified"
                            }
                          </td>
                        </tr>`;
                      }
                    )
                    .join("")}
                </tbody>
              </table></div>
            </div>

            <div class="panel">
              <h3 class="font-display" style="font-size:1.65rem;margin-bottom:10px;">Incoming Phone Watcher Credits (SMS / Notifications)</h3>
              <div class="data-table-wrap"><table class="data-table">
                <thead><tr><th>Amount</th><th>Source</th><th>Result</th><th>UTR</th><th>Raw Alert Text</th></tr></thead>
                <tbody>
                  ${(data.payconfirmIncoming || [])
                    .map(
                      (ic) => `<tr><td><strong>${ic.amountPaise ? formatINR(ic.amountPaise) : "—"}</strong></td><td>${esc(ic.source || "sms")}</td><td><span class="status-badge ${ic.status === "matched" ? "st-green" : ic.status === "duplicate" ? "st-gray" : "st-amber"}">${esc(ic.status)}</span></td><td><code>${esc(ic.utr || "—")}</code></td><td style="max-width:340px;word-break:break-word;font-size:0.8rem;">${esc(ic.text || "")}</td></tr>`
                    )
                    .join("") || `<tr><td colspan="5" style="color:var(--ink-muted);">No SMS or notifications received from phone watcher yet.</td></tr>`}
                </tbody>
              </table></div>
            </div>
          </div>
        `;
        const dlBtn = document.getElementById("dl-watcher-sh");
        if (dlBtn) {
          dlBtn.onclick = async () => {
            const r = await fetch("/api/admin/watcher-start.sh", {
              headers: { Authorization: `Bearer ${localStorage.getItem("mv_auth_token") || ""}` },
            });
            const txt = await r.text();
            const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "start.sh";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          };
        }
        const dlJsBtn = document.getElementById("dl-watcher-js");
        if (dlJsBtn) {
          dlJsBtn.onclick = async () => {
            const r = await fetch("/api/admin/watcher-js", {
              headers: { Authorization: `Bearer ${localStorage.getItem("mv_auth_token") || ""}` },
            });
            const txt = await r.text();
            const blob = new Blob([txt], { type: "application/javascript;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "watcher.js";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          };
        }
        const refBtn = document.getElementById("refresh-txns-btn");
        if (refBtn) refBtn.onclick = () => renderSection();
        const applyPcFilter = (flt) => {
          main.querySelectorAll("[data-pc-flt]").forEach((b) => b.classList.toggle("active", b.dataset.pcFlt === flt));
          const rows = main.querySelectorAll("#pc-feed-table tbody tr");
          let shown = 0;
          rows.forEach((tr) => {
            const hide = flt !== "all" && tr.dataset.pcCat !== flt;
            tr.hidden = hide;
            if (!hide) shown++;
          });
          // If no rows in 'review' (e.g. initial view), automatically show 'all' so admin isn't staring at blank table
          if (flt === "review" && shown === 0) {
            main.querySelectorAll("[data-pc-flt]").forEach((b) => b.classList.toggle("active", b.dataset.pcFlt === "all"));
            rows.forEach((tr) => (tr.hidden = false));
          }
        };
        applyPcFilter("review");
        main.querySelectorAll("[data-pc-flt]").forEach((b) => {
          b.onclick = () => applyPcFilter(b.dataset.pcFlt);
        });
        main.querySelectorAll("[data-pc-reject]").forEach((b) => {
          b.onclick = async () => {
            await api(`/api/admin/payconfirm/${b.dataset.pcReject}/reject-utr`, {
              method: "POST",
              body: JSON.stringify({ reason: "Fake or unverified UTR rejected by Admin" }),
            });
            showToast("Fake UTR rejected and marked failed", "info");
            renderSection();
          };
        });
        main.querySelectorAll("[data-pc-mark]").forEach((b) => {
          b.onclick = () => {
            const prefillUtr = b.dataset.pcUtr || "";
            openModal(
              "Verify UTR & Mark Paid",
              `<form id="pc-mark-form">
                <p style="font-size:0.88rem;color:var(--ink-secondary);margin-bottom:12px;">Check this 12-digit UTR / Ref No in your bank or PhonePe app, then confirm Mark Paid to update the customer's dashboard.</p>
                <div class="field"><label>12-Digit UTR / Ref No</label><input name="utr" class="input" maxlength="12" value="${esc(prefillUtr)}" placeholder="e.g. 221542714927" /></div>
                <button class="btn btn-gold" style="width:100%;">Confirm Mark Paid</button>
              </form>`,
              (close) => {
                document.getElementById("pc-mark-form").onsubmit = async (e) => {
                  e.preventDefault();
                  const utr = e.target.utr.value.trim();
                  if (utr && !/^\d{12}$/.test(utr)) {
                    showToast("UTR must be exactly 12 digits (or leave empty)", "error");
                    return;
                  }
                  await api(`/api/admin/payconfirm/${b.dataset.pcMark}/mark-paid`, {
                    method: "POST",
                    body: JSON.stringify({ utr }),
                  });
                  close();
                  showToast("PayConfirm payment verified & order confirmed!", "success");
                  renderSection();
                };
              }
            );
          };
        });
        return;
      }

      if (activeSection === "reports") {
        const rep = await api("/api/admin/reports");
        main.innerHTML = `
          <div class="charts-grid">
            <div class="panel">
              <h2 class="font-display" style="font-size:1.85rem;margin-bottom:14px;">Top Performing Pieces</h2>
              ${rep.topProducts
                .map(
                  (p) => `<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-subtle);"><span>${esc(p.product_name)} (${p.units_sold} sold)</span><strong>${formatINR(p.revenue_paise)}</strong></div>`
                )
                .join("") || `<p style="color:var(--ink-muted);">No sales data yet.</p>`}
            </div>
            <div class="panel">
              <h2 class="font-display" style="font-size:1.85rem;margin-bottom:14px;">Payment Method Split</h2>
              ${rep.paymentMethods
                .map(
                  (m) => `<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-subtle);"><span style="text-transform:uppercase;font-weight:700;">${esc(m.method)} (${m.count})</span><strong>${formatINR(m.total_paise)}</strong></div>`
                )
                .join("") || `<p style="color:var(--ink-muted);">No completed payments yet.</p>`}
            </div>
          </div>
        `;
        return;
      }

      if (activeSection === "settings") {
        const data = await api("/api/admin/settings");
        const s = data.settings;
        main.innerHTML = `
          <div class="panel">
            <h2 class="font-display" style="font-size:2rem;margin-bottom:14px;">Store & Gateway Settings</h2>
            <form id="adm-settings-form" style="max-width:520px;">
              <div class="field"><label>Store Name</label><input name="store_name" class="input" value="${esc(s.store_name || "")}" /></div>
              <div class="field"><label>Tagline</label><input name="store_tagline" class="input" value="${esc(s.store_tagline || "")}" /></div>
              <div class="field"><label>Free Shipping Threshold (Paise)</label><input name="free_shipping_threshold_paise" type="number" class="input" value="${esc(s.free_shipping_threshold_paise || "299900")}" /></div>
              <div class="field"><label>Delivery Charge (Paise)</label><input name="delivery_charge_paise" type="number" class="input" value="${esc(s.delivery_charge_paise || "14900")}" /></div>
              <div class="field"><label>Support Email</label><input name="support_email" class="input" value="${esc(s.support_email || "")}" /></div>
              <div class="field"><label>Receiving Merchant UPI ID (IPPB VPA)</label><input name="upi_vpa" class="input" value="${esc(data.payconfirmConfig.upiVpa || "")}" placeholder="yourmobile@postbank or name@ybl" /></div>
              <button class="btn btn-gold">Save Settings</button>
            </form>
            <div style="margin-top:20px;padding:16px;border-radius:12px;background:var(--bg-ivory);font-size:0.86rem;line-height:1.7;">
              <div><strong>PayConfirm Gateway Binding:</strong> ${esc(data.payconfirmConfig.url)} · UPI VPA: <code>${esc(data.payconfirmConfig.upiVpa)}</code> · Mode: <strong>${esc(data.payconfirmConfig.paymentMode.toUpperCase())}</strong></div>
              <div><strong>Settlement Bank Account:</strong> ${esc(data.payconfirmConfig.settlementBank?.beneficiaryName || "")} · ${esc(data.payconfirmConfig.settlementBank?.bankName || "")} (A/c ••••${esc(data.payconfirmConfig.settlementBank?.accountLast4 || "")}, IFSC: <code>${esc(data.payconfirmConfig.settlementBank?.ifsc || "")}</code>)</div>
            </div>
          </div>
        `;
        document.getElementById("adm-settings-form").onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target;
          await api("/api/admin/settings", {
            method: "PUT",
            body: JSON.stringify({
              store_name: f.store_name.value,
              store_tagline: f.store_tagline.value,
              free_shipping_threshold_paise: f.free_shipping_threshold_paise.value,
              delivery_charge_paise: f.delivery_charge_paise.value,
              support_email: f.support_email.value,
              upi_vpa: f.upi_vpa.value.trim(),
            }),
          });
          showToast("Store settings & PayConfirm UPI ID updated", "success");
          renderSection();
        };
      }
    } catch (err) {
      main.innerHTML = `<div class="panel">${esc(err.message)}</div>`;
    }
  }

  renderSection();
}
