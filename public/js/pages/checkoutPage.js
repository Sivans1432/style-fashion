import { api, esc, formatINR } from "../api.js";
import { store, refreshCart } from "../state.js";
import { showToast } from "../components/toast.js";

export async function renderCheckoutPage(root, queryParams) {
  if (!store.user) {
    location.hash = "#/login";
    return;
  }

  const isBuyNow = queryParams.get("mode") === "buy_now" && store.buyNowDraft;
  if (!isBuyNow) {
    await refreshCart();
  }

  const items = isBuyNow ? [store.buyNowDraft] : store.cart.items;
  if (!items.length) {
    showToast("Your bag is empty. Add items before checkout.", "error");
    location.hash = "#/shop";
    return;
  }

  let addresses = [];
  try {
    const res = await api("/api/addresses");
    addresses = res.addresses;
  } catch {}

  let editingAddressId = null;
  let selectedAddressId = store.selectedAddressId || (addresses[0] ? addresses[0].id : null);

  let mrpSubtotalPaise = 0;
  let subtotalPaise = 0;
  items.forEach((it) => {
    const mrp = (it.unitMrpPaise || it.unitPricePaise) * it.quantity;
    const tot = it.unitPricePaise * it.quantity;
    mrpSubtotalPaise += mrp;
    subtotalPaise += tot;
  });
  const discountPaise = Math.max(0, mrpSubtotalPaise - subtotalPaise);
  const deliveryPaise = isBuyNow
    ? (store.cart?.freeShippingThresholdPaise === 0 ? 0 : (subtotalPaise >= (store.cart?.freeShippingThresholdPaise ?? 0) ? 0 : (store.cart?.deliveryChargePaise ?? 0)))
    : (store.cart?.deliveryChargePaise ?? 0);
  const grandTotalPaise = subtotalPaise + deliveryPaise;

  root.innerHTML = `
    <div class="container page-enter" style="padding:32px 0 64px;">
      <h1 class="font-display" style="font-size:2.4rem;margin-bottom:6px;">Delivery Address & Checkout</h1>
      <p style="color:var(--ink-muted);margin-bottom:24px;">Confirm your shipping destination before selecting payment method.</p>

      <div class="two-col">
        <div style="display:flex;flex-direction:column;gap:20px;">
          <div class="panel" id="saved-addresses-panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <h3 class="font-display" style="font-size:1.55rem;">Saved Delivery Addresses</h3>
              <button class="btn btn-outline btn-sm" id="new-addr-toggle">+ Add New Address</button>
            </div>
            <div id="saved-addr-list" style="display:grid;gap:12px;"></div>
          </div>

          <div class="panel" id="addr-form-panel">
            <h3 class="font-display" style="font-size:1.55rem;margin-bottom:14px;" id="addr-form-title">Shipping Address Details</h3>
            <form id="address-form" novalidate>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                <div class="field">
                  <label>Customer Name *</label>
                  <input name="customerName" class="input" value="${esc(store.user.name)}" required />
                </div>
                <div class="field">
                  <label>Mobile Number *</label>
                  <input name="mobile" class="input" maxlength="10" value="${esc(store.user.mobile || "")}" placeholder="9876543210" required />
                </div>
                <div class="field">
                  <label>Email *</label>
                  <input name="email" type="email" class="input" value="${esc(store.user.email)}" required />
                </div>
                <div class="field">
                  <label>House Number *</label>
                  <input name="houseNumber" class="input" placeholder="Flat 4B / Villa 12" required />
                </div>
                <div class="field" style="grid-column:1/-1;">
                  <label>Street *</label>
                  <input name="street" class="input" placeholder="MG Road, Indiranagar" required />
                </div>
                <div class="field">
                  <label>City *</label>
                  <input name="city" class="input" placeholder="Bengaluru" required />
                </div>
                <div class="field">
                  <label>State *</label>
                  <input name="state" class="input" placeholder="Karnataka" required />
                </div>
                <div class="field">
                  <label>PIN Code *</label>
                  <input name="pinCode" class="input" maxlength="6" placeholder="560038" required />
                </div>
                <div class="field">
                  <label>Landmark</label>
                  <input name="landmark" class="input" placeholder="Near Metro Station" />
                </div>
              </div>
              <div style="display:flex;gap:10px;margin-top:8px;">
                <button type="submit" class="btn btn-primary btn-sm" id="save-addr-btn">Save Address</button>
                <button type="button" class="btn btn-outline btn-sm" id="cancel-edit-btn" hidden>Cancel Edit</button>
              </div>
            </form>
          </div>
        </div>

        <aside class="panel">
          <h3 class="font-display" style="font-size:1.7rem;margin-bottom:14px;">Order Summary</h3>
          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px;">
            ${items
              .map(
                (it) => `
              <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.88rem;padding-bottom:8px;border-bottom:1px solid var(--border-subtle);">
                <div>
                  <strong>${esc(it.name)}</strong>
                  <div style="color:var(--ink-muted);font-size:0.78rem;">Qty: ${it.quantity} · ${esc(it.selectedSize)} · ${esc(it.selectedColor)}</div>
                </div>
                <strong>${formatINR(it.unitPricePaise * it.quantity)}</strong>
              </div>`
              )
              .join("")}
          </div>

          <div class="summary-row"><span>Subtotal</span><span>${formatINR(subtotalPaise)}</span></div>
          <div class="summary-row" style="color:var(--success);"><span>Discounts</span><span>−${formatINR(discountPaise)}</span></div>
          <div class="summary-row"><span>Delivery Charges</span><span>${deliveryPaise === 0 ? "FREE" : formatINR(deliveryPaise)}</span></div>
          <div class="summary-row summary-total"><span>Grand Total</span><span>${formatINR(grandTotalPaise)}</span></div>

          <button class="btn btn-gold btn-luxury" id="continue-payment-btn" style="width:100%;margin-top:18px;">
            CONTINUE TO PAYMENT
          </button>
        </aside>
      </div>
    </div>
  `;

  const form = document.getElementById("address-form");
  const formPanel = document.getElementById("addr-form-panel");

  function fillForm(addr) {
    form.customerName.value = addr?.customerName || store.user.name || "";
    form.mobile.value = addr?.mobile || store.user.mobile || "";
    form.email.value = addr?.email || store.user.email || "";
    form.houseNumber.value = addr?.houseNumber || "";
    form.street.value = addr?.street || "";
    form.city.value = addr?.city || "";
    form.state.value = addr?.state || "";
    form.pinCode.value = addr?.pinCode || "";
    form.landmark.value = addr?.landmark || "";
  }

  function renderSavedAddresses() {
    const list = document.getElementById("saved-addr-list");
    if (!addresses.length) {
      list.innerHTML = `<p style="color:var(--ink-muted);font-size:0.88rem;">No saved addresses yet. Fill the address form below.</p>`;
      formPanel.hidden = false;
      return;
    }

    list.innerHTML = addresses
      .map(
        (a) => `
      <div style="border:2px solid ${selectedAddressId === a.id ? "var(--gold-deep)" : "var(--border-subtle)"};border-radius:12px;padding:14px;display:flex;justify-content:space-between;gap:12px;align-items:start;">
        <label style="display:flex;gap:10px;cursor:pointer;flex:1;">
          <input type="radio" name="selectedAddr" value="${esc(a.id)}" ${selectedAddressId === a.id ? "checked" : ""} />
          <div>
            <strong>${esc(a.customerName)}</strong> · <span style="color:var(--ink-muted);">${esc(a.mobile)}</span>
            <div style="font-size:0.86rem;color:var(--ink-secondary);margin-top:3px;">
              ${esc(a.houseNumber)}, ${esc(a.street)}, ${esc(a.city)}, ${esc(a.state)} - ${esc(a.pinCode)}
              ${a.landmark ? ` (${esc(a.landmark)})` : ""}
            </div>
          </div>
        </label>
        <button type="button" class="btn btn-outline btn-sm" data-edit-addr="${esc(a.id)}">Edit</button>
      </div>`
      )
      .join("");

    list.querySelectorAll('input[name="selectedAddr"]').forEach((r) => {
      r.onchange = () => {
        selectedAddressId = r.value;
        store.selectedAddressId = selectedAddressId;
        renderSavedAddresses();
      };
    });

    list.querySelectorAll("[data-edit-addr]").forEach((btn) => {
      btn.onclick = () => {
        const addr = addresses.find((x) => x.id === btn.dataset.editAddr);
        if (!addr) return;
        editingAddressId = addr.id;
        document.getElementById("addr-form-title").textContent = "Edit Delivery Address";
        document.getElementById("cancel-edit-btn").hidden = false;
        formPanel.hidden = false;
        fillForm(addr);
        formPanel.scrollIntoView({ behavior: "smooth" });
      };
    });
  }

  document.getElementById("new-addr-toggle").onclick = () => {
    editingAddressId = null;
    document.getElementById("addr-form-title").textContent = "Add New Delivery Address";
    document.getElementById("cancel-edit-btn").hidden = true;
    fillForm(null);
    formPanel.hidden = false;
    formPanel.scrollIntoView({ behavior: "smooth" });
  };

  document.getElementById("cancel-edit-btn").onclick = () => {
    editingAddressId = null;
    document.getElementById("addr-form-title").textContent = "Shipping Address Details";
    document.getElementById("cancel-edit-btn").hidden = true;
    fillForm(null);
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const payload = {
      customerName: form.customerName.value.trim(),
      mobile: form.mobile.value.trim(),
      email: form.email.value.trim(),
      houseNumber: form.houseNumber.value.trim(),
      street: form.street.value.trim(),
      city: form.city.value.trim(),
      state: form.state.value.trim(),
      pinCode: form.pinCode.value.trim(),
      landmark: form.landmark.value.trim(),
      isDefault: true,
    };

    try {
      if (editingAddressId) {
        const res = await api(`/api/addresses/${editingAddressId}`, { method: "PUT", body: JSON.stringify(payload) });
        addresses = addresses.map((a) => (a.id === editingAddressId ? res.address : a));
        selectedAddressId = res.address.id;
        editingAddressId = null;
        showToast("Address updated!", "success");
      } else {
        const res = await api("/api/addresses", { method: "POST", body: JSON.stringify(payload) });
        addresses.unshift(res.address);
        selectedAddressId = res.address.id;
        showToast("Address saved!", "success");
      }
      store.selectedAddressId = selectedAddressId;
      document.getElementById("cancel-edit-btn").hidden = true;
      renderSavedAddresses();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  document.getElementById("continue-payment-btn").onclick = async () => {
    const btn = document.getElementById("continue-payment-btn");
    btn.disabled = true;
    try {
      let bodyPayload = isBuyNow
        ? { mode: "buy_now", buyNowItem: store.buyNowDraft }
        : { mode: "cart" };

      if (selectedAddressId) {
        bodyPayload.addressId = selectedAddressId;
      } else {
        // Save inline address automatically
        const inlineAddr = {
          customerName: form.customerName.value.trim(),
          mobile: form.mobile.value.trim(),
          email: form.email.value.trim(),
          houseNumber: form.houseNumber.value.trim(),
          street: form.street.value.trim(),
          city: form.city.value.trim(),
          state: form.state.value.trim(),
          pinCode: form.pinCode.value.trim(),
          landmark: form.landmark.value.trim(),
          isDefault: true,
        };
        const saved = await api("/api/addresses", { method: "POST", body: JSON.stringify(inlineAddr) });
        bodyPayload.addressId = saved.address.id;
      }

      const { order } = await api("/api/orders", { method: "POST", body: JSON.stringify(bodyPayload) });
      store.buyNowDraft = null;
      await refreshCart();
      location.hash = `#/payment/${order.id}`;
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
    }
  };

  renderSavedAddresses();
}
