import { api, esc, formatINR } from "../api.js";
import { store, refreshCart } from "../state.js";
import { renderProductCard, wireProductGridEvents } from "../components/productCard.js";
import { showToast } from "../components/toast.js";

export async function renderProductDetailPage(root, productId) {
  root.innerHTML = `
    <div class="container page-enter" style="padding:28px 0;">
      <div class="skeleton" style="height:480px;"></div>
    </div>
  `;

  try {
    const { product, related } = await api(`/api/products/${encodeURIComponent(productId)}`);
    let selectedSize = (product.sizes && product.sizes[0]) || "M";
    let selectedColor = (product.colors && product.colors[0]) || "Standard";
    let quantity = 1;
    let activeImg = product.images[0]?.imageUrl || product.primaryImage;

    const specsEntries = Object.entries(product.specifications || {});

    root.innerHTML = `
      <div class="container page-enter">
        <div style="padding-top:20px;font-size:0.85rem;color:var(--ink-muted);">
          <a href="#/shop">Collections</a> / <a href="#/shop?cat=${esc(product.categorySlug)}">${esc(product.categoryName)}</a> / <strong style="color:var(--ink-primary);">${esc(product.name)}</strong>
        </div>

        <section class="pdp-grid">
          <div class="pdp-gallery">
            <div class="pdp-thumbs" id="pdp-thumbs">
              ${product.images
                .map(
                  (img, idx) => `
                  <div class="pdp-thumb ${idx === 0 ? "active" : ""}" data-img-url="${esc(img.imageUrl)}">
                    <img src="${esc(img.imageUrl)}" alt="${esc(img.altText || product.name)}" />
                  </div>`
                )
                .join("")}
            </div>
            <div class="pdp-main-img">
              <img id="pdp-main-photo" src="${esc(activeImg)}" alt="${esc(product.name)}" />
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:18px;">
            <div>
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
                <span class="status-badge st-amber">${esc(product.categoryName)}</span>
                <span style="font-size:0.84rem;color:var(--ink-muted);">SKU: ${esc(product.sku)} · ★ ${product.rating} (${product.reviewCount} reviews)</span>
              </div>
              <h1 class="font-display" style="font-size:clamp(2rem,3vw,2.75rem);line-height:1.12;">${esc(product.name)}</h1>
            </div>

            <div class="price-row">
              <span style="font-size:1.75rem;font-weight:700;">${formatINR(product.finalPricePaise)}</span>
              ${product.discountPercent > 0 ? `<span class="price-mrp" style="font-size:1.05rem;">${formatINR(product.pricePaise)}</span><span class="status-badge st-green">Save ${product.discountPercent}%</span>` : ""}
            </div>

            <p style="color:var(--ink-secondary);font-size:0.96rem;">${esc(product.description)}</p>

            <div>
              <div style="font-size:0.82rem;font-weight:700;margin-bottom:8px;">SELECT SIZE</div>
              <div class="option-pills" id="pdp-sizes">
                ${(product.sizes || []).map((s, i) => `<button class="option-pill ${i === 0 ? "active" : ""}" data-size="${esc(s)}">${esc(s)}</button>`).join("")}
              </div>
            </div>

            <div>
              <div style="font-size:0.82rem;font-weight:700;margin-bottom:8px;">COLOUR: <span id="pdp-color-label">${esc(selectedColor)}</span></div>
              <div class="option-pills" id="pdp-colors">
                ${(product.colors || []).map((c, i) => `<button class="option-pill ${i === 0 ? "active" : ""}" data-color="${esc(c)}">${esc(c)}</button>`).join("")}
              </div>
            </div>

            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
              <div style="display:inline-flex;align-items:center;border:1px solid var(--border-subtle);border-radius:var(--radius-pill);background:#fff;">
                <button class="btn btn-sm" id="qty-minus">−</button>
                <span id="qty-val" style="min-width:34px;text-align:center;font-weight:700;">1</span>
                <button class="btn btn-sm" id="qty-plus">+</button>
              </div>
              <span style="font-size:0.84rem;color:${product.stock > 0 ? "var(--success)" : "var(--danger)"};font-weight:600;">
                ${product.stock > 0 ? `${product.stock} pieces ready to ship` : "Out of Stock"}
              </span>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <button class="btn btn-outline btn-luxury" id="pdp-add-cart" ${product.stock <= 0 ? "disabled" : ""}>Add to Bag</button>
              <button class="btn btn-gold btn-luxury" id="pdp-buy-now" ${product.stock <= 0 ? "disabled" : ""}>Buy Now</button>
            </div>

            <div class="panel" style="padding:16px;">
              <div style="font-size:0.82rem;font-weight:700;margin-bottom:8px;">FABRIC & CARE</div>
              <p style="font-size:0.9rem;color:var(--ink-secondary);margin-bottom:12px;"><strong>Material:</strong> ${esc(product.fabric)} · <strong>Style:</strong> ${esc(product.style)}</p>
              <div class="spec-grid">
                ${specsEntries.map(([k, v]) => `<div class="spec-item"><strong>${esc(k)}</strong><span>${esc(v)}</span></div>`).join("")}
              </div>
            </div>

            <div class="panel" style="padding:16px;">
              <div style="font-size:0.82rem;font-weight:700;margin-bottom:8px;">CHECK DELIVERY AVAILABILITY</div>
              <div style="display:flex;gap:8px;">
                <input id="pin-check-input" class="input" maxlength="6" placeholder="Enter 6-digit PIN Code (e.g. 560001)" />
                <button class="btn btn-primary btn-sm" id="pin-check-btn">Check</button>
              </div>
              <div id="pin-check-result" style="font-size:0.84rem;margin-top:8px;color:var(--ink-secondary);"></div>
            </div>
          </div>
        </section>

        <section style="padding-top:26px;border-top:1px solid var(--border-subtle);">
          <span style="font-size:0.76rem;text-transform:uppercase;letter-spacing:0.16em;color:var(--gold-deep);font-weight:700;">Tailored Recommendations</span>
          <h2 class="font-display" style="font-size:2.1rem;margin-bottom:20px;">Pairs & Similar Aesthetics</h2>
          <div id="related-grid" class="product-grid">
            ${related.map(renderProductCard).join("")}
          </div>
        </section>
      </div>
    `;

    const relatedGrid = document.getElementById("related-grid");
    wireProductGridEvents(relatedGrid, related);
    relatedGrid.querySelectorAll(".reveal-on-scroll").forEach((el) => el.classList.add("is-visible"));

    root.querySelectorAll(".pdp-thumb").forEach((t) => {
      t.onclick = () => {
        root.querySelectorAll(".pdp-thumb").forEach((x) => x.classList.remove("active"));
        t.classList.add("active");
        document.getElementById("pdp-main-photo").src = t.dataset.imgUrl;
      };
    });

    root.querySelectorAll("#pdp-sizes .option-pill").forEach((b) => {
      b.onclick = () => {
        selectedSize = b.dataset.size;
        root.querySelectorAll("#pdp-sizes .option-pill").forEach((x) => x.classList.toggle("active", x === b));
      };
    });

    root.querySelectorAll("#pdp-colors .option-pill").forEach((b) => {
      b.onclick = () => {
        selectedColor = b.dataset.color;
        document.getElementById("pdp-color-label").textContent = selectedColor;
        root.querySelectorAll("#pdp-colors .option-pill").forEach((x) => x.classList.toggle("active", x === b));
      };
    });

    document.getElementById("qty-minus").onclick = () => {
      quantity = Math.max(1, quantity - 1);
      document.getElementById("qty-val").textContent = String(quantity);
    };
    document.getElementById("qty-plus").onclick = () => {
      quantity = Math.min(Math.min(10, product.stock), quantity + 1);
      document.getElementById("qty-val").textContent = String(quantity);
    };

    document.getElementById("pdp-add-cart").onclick = async () => {
      if (!store.user) {
        showToast("Please sign in to add items to your bag.", "error");
        location.hash = "#/login";
        return;
      }
      try {
        await api("/api/cart/items", {
          method: "POST",
          body: JSON.stringify({ productId: product.id, quantity, selectedSize, selectedColor }),
        });
        await refreshCart();
        showToast("Added to Shopping Bag", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };

    document.getElementById("pdp-buy-now").onclick = () => {
      if (!store.user) {
        showToast("Please sign in to continue.", "error");
        location.hash = "#/login";
        return;
      }
      store.buyNowDraft = {
        productId: product.id,
        name: product.name,
        imageUrl: product.primaryImage,
        unitPricePaise: product.finalPricePaise,
        unitMrpPaise: product.pricePaise,
        discountPercent: product.discountPercent,
        quantity,
        selectedSize,
        selectedColor,
      };
      location.hash = "#/checkout?mode=buy_now";
    };

    document.getElementById("pin-check-btn").onclick = async () => {
      const pinCode = document.getElementById("pin-check-input").value.trim();
      const out = document.getElementById("pin-check-result");
      try {
        const res = await api("/api/orders/check-delivery", { method: "POST", body: JSON.stringify({ pinCode }) });
        out.innerHTML = `<span style="color:var(--success);font-weight:600;">✓ ${esc(res.message)} · Est. by ${esc(res.expectedDeliveryDate)}</span>`;
      } catch (err) {
        out.innerHTML = `<span style="color:var(--danger);">${esc(err.message)}</span>`;
      }
    };
  } catch (err) {
    root.innerHTML = `<div class="container" style="padding:48px 0;"><div class="panel">${esc(err.message)}</div></div>`;
  }
}
