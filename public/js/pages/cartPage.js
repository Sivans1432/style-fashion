import { api, esc, formatINR } from "../api.js";
import { store, refreshCart } from "../state.js";
import { showToast } from "../components/toast.js";

export async function renderCartPage(root) {
  if (!store.user) {
    location.hash = "#/login";
    return;
  }

  await refreshCart();
  const cart = store.cart;

  if (!cart.items.length) {
    root.innerHTML = `
      <div class="container page-enter" style="padding:52px 0;">
        <div class="panel" style="text-align:center;padding:56px 24px;">
          <h1 class="font-display" style="font-size:2.4rem;margin-bottom:8px;">Your Shopping Bag is Empty</h1>
          <p style="color:var(--ink-muted);margin-bottom:24px;">Explore our curated collection of tailored luxury pieces.</p>
          <a href="#/shop" class="btn btn-gold btn-luxury">Continue Shopping</a>
        </div>
      </div>
    `;
    return;
  }

  const remainingFree = Math.max(0, (cart.freeShippingThresholdPaise ?? 0) - cart.subtotalPaise);

  root.innerHTML = `
    <div class="container page-enter" style="padding:32px 0 64px;">
      <h1 class="font-display" style="font-size:2.4rem;margin-bottom:6px;">Shopping Bag</h1>
      <p style="color:var(--ink-muted);margin-bottom:24px;">
        ${remainingFree === 0 ? "✦ You unlocked complimentary Express Atelier Delivery!" : `Add ${formatINR(remainingFree)} more for complimentary delivery.`}
      </p>

      <div class="two-col">
        <div class="panel" style="display:flex;flex-direction:column;gap:18px;">
          ${cart.items
            .map(
              (item) => `
              <div style="display:grid;grid-template-columns:92px 1fr auto;gap:16px;align-items:center;padding-bottom:16px;border-bottom:1px solid var(--border-subtle);">
                <img src="${esc(item.imageUrl)}" alt="${esc(item.name)}" style="width:92px;height:110px;object-fit:cover;border-radius:10px;background:#17161a;" />
                <div>
                  <a href="#/product/${esc(item.productId)}" class="font-display" style="font-size:1.3rem;font-weight:600;">${esc(item.name)}</a>
                  <div style="font-size:0.84rem;color:var(--ink-muted);margin:4px 0 10px;">
                    Size: <strong>${esc(item.selectedSize)}</strong> · Colour: <strong>${esc(item.selectedColor)}</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:12px;">
                    <div style="display:inline-flex;border:1px solid var(--border-subtle);border-radius:99px;">
                      <button class="btn btn-sm" data-cart-dec="${esc(item.id)}" data-qty="${item.quantity}">−</button>
                      <span style="padding:6px 10px;font-weight:700;font-size:0.86rem;">${item.quantity}</span>
                      <button class="btn btn-sm" data-cart-inc="${esc(item.id)}" data-qty="${item.quantity}">+</button>
                    </div>
                    <button class="btn btn-outline btn-sm" data-cart-del="${esc(item.id)}">Remove</button>
                  </div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size:1.1rem;font-weight:700;">${formatINR(item.lineTotalPaise)}</div>
                  <div style="font-size:0.8rem;color:var(--ink-muted);">${formatINR(item.unitPricePaise)} each</div>
                </div>
              </div>`
            )
            .join("")}
        </div>

        <aside class="panel">
          <h3 class="font-display" style="font-size:1.7rem;margin-bottom:14px;">Order Summary</h3>
          <div class="summary-row"><span>MRP Subtotal</span><span>${formatINR(cart.mrpSubtotalPaise)}</span></div>
          <div class="summary-row" style="color:var(--success);"><span>Atelier Discounts</span><span>−${formatINR(cart.discountPaise)}</span></div>
          <div class="summary-row"><span>Subtotal</span><span>${formatINR(cart.subtotalPaise)}</span></div>
          <div class="summary-row"><span>Delivery Charges</span><span>${cart.deliveryChargePaise === 0 ? "FREE" : formatINR(cart.deliveryChargePaise)}</span></div>
          <div class="summary-row summary-total"><span>Final Total</span><span>${formatINR(cart.totalPaise)}</span></div>

          <div style="display:flex;flex-direction:column;gap:10px;margin-top:20px;">
            <button class="btn btn-gold btn-luxury" id="proceed-checkout-btn">Proceed to Checkout</button>
            <a href="#/shop" class="btn btn-outline">Continue Shopping</a>
          </div>
        </aside>
      </div>
    </div>
  `;

  root.querySelectorAll("[data-cart-dec]").forEach((btn) => {
    btn.onclick = async () => {
      const qty = Number(btn.dataset.qty) - 1;
      await api(`/api/cart/items/${btn.dataset.cartDec}`, { method: "PUT", body: JSON.stringify({ quantity: qty }) });
      renderCartPage(root);
    };
  });
  root.querySelectorAll("[data-cart-inc]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const qty = Number(btn.dataset.qty) + 1;
        await api(`/api/cart/items/${btn.dataset.cartInc}`, { method: "PUT", body: JSON.stringify({ quantity: qty }) });
        renderCartPage(root);
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });
  root.querySelectorAll("[data-cart-del]").forEach((btn) => {
    btn.onclick = async () => {
      await api(`/api/cart/items/${btn.dataset.cartDel}`, { method: "DELETE" });
      showToast("Item removed from bag", "info");
      renderCartPage(root);
    };
  });

  document.getElementById("proceed-checkout-btn").onclick = () => {
    store.buyNowDraft = null;
    location.hash = "#/checkout";
  };
}
