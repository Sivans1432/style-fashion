import { api, esc, formatINR } from "../api.js";
import { store, refreshCart, refreshWishlist } from "../state.js";
import { showToast } from "./toast.js";

export function renderProductCard(product) {
  const isWish = store.wishlistIds.has(product.id);
  const badge = product.isNewArrival
    ? `<span class="pill-badge pill-gold">New Arrival</span>`
    : product.isBestSeller
    ? `<span class="pill-badge pill-dark">Best Seller</span>`
    : product.isTrending
    ? `<span class="pill-badge pill-dark">Trending</span>`
    : "";

  const sizesHtml = (product.sizes || [])
    .slice(0, 5)
    .map((s) => `<span class="size-tag">${esc(s)}</span>`)
    .join("");

  return `
    <article class="product-card reveal-on-scroll" data-product-id="${esc(product.id)}">
      <div class="product-thumb" data-open-product="${esc(product.id)}">
        <img src="${esc(product.primaryImage)}" alt="${esc(product.name)}" loading="lazy" />
        <div class="product-badges">
          ${badge}
          ${product.discountPercent > 0 ? `<span class="pill-badge pill-discount">-${product.discountPercent}%</span>` : ""}
        </div>
        <button class="wish-float ${isWish ? "active" : ""}" data-wish-toggle="${esc(product.id)}" title="Wishlist">
          ${isWish ? "♥" : "♡"}
        </button>
      </div>
      <div class="product-body">
        <div class="product-cat-row">
          <span>${esc(product.categoryName)}</span>
          <span>★ ${Number(product.rating).toFixed(1)} (${product.reviewCount})</span>
        </div>
        <h3 class="product-title" data-open-product="${esc(product.id)}">${esc(product.name)}</h3>
        <div class="price-row">
          <span class="price-now">${formatINR(product.finalPricePaise)}</span>
          ${product.discountPercent > 0 ? `<span class="price-mrp">${formatINR(product.pricePaise)}</span><span class="price-off">${product.discountPercent}% OFF</span>` : ""}
        </div>
        <div class="sizes-mini">${sizesHtml}</div>
        <div class="card-actions">
          <button class="btn btn-outline btn-sm btn-luxury" data-add-cart="${esc(product.id)}">Add to Bag</button>
          <button class="btn btn-primary btn-sm btn-luxury" data-buy-now="${esc(product.id)}">Buy Now</button>
        </div>
      </div>
    </article>
  `;
}

export function wireProductGridEvents(container, products) {
  const byId = new Map(products.map((p) => [p.id, p]));

  container.querySelectorAll("[data-open-product]").forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute("data-open-product");
      location.hash = `#/product/${id}`;
    };
  });

  container.querySelectorAll("[data-wish-toggle]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (!store.user) {
        showToast("Please sign in to save items to your wishlist.", "error");
        location.hash = "#/login";
        return;
      }
      const id = btn.getAttribute("data-wish-toggle");
      const active = store.wishlistIds.has(id);
      try {
        await api(`/api/wishlist/${id}`, { method: active ? "DELETE" : "POST" });
        await refreshWishlist();
        btn.classList.toggle("active", !active);
        btn.textContent = !active ? "♥" : "♡";
        showToast(!active ? "Added to Wishlist" : "Removed from Wishlist", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });

  container.querySelectorAll("[data-add-cart]").forEach((btn) => {
    btn.onclick = async () => {
      if (!store.user) {
        showToast("Please sign in to add items to your bag.", "error");
        location.hash = "#/login";
        return;
      }
      const p = byId.get(btn.getAttribute("data-add-cart"));
      if (!p) return;
      btn.disabled = true;
      try {
        await api("/api/cart/items", {
          method: "POST",
          body: JSON.stringify({
            productId: p.id,
            quantity: 1,
            selectedSize: p.sizes[0] || "M",
            selectedColor: p.colors[0] || "Standard",
          }),
        });
        await refreshCart();
        showToast(`${p.name} added to your bag`, "success");
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    };
  });

  container.querySelectorAll("[data-buy-now]").forEach((btn) => {
    btn.onclick = () => {
      if (!store.user) {
        showToast("Please sign in to proceed with Buy Now.", "error");
        location.hash = "#/login";
        return;
      }
      const p = byId.get(btn.getAttribute("data-buy-now"));
      if (!p) return;
      store.buyNowDraft = {
        productId: p.id,
        name: p.name,
        imageUrl: p.primaryImage,
        unitPricePaise: p.finalPricePaise,
        unitMrpPaise: p.pricePaise,
        discountPercent: p.discountPercent,
        quantity: 1,
        selectedSize: p.sizes[0] || "M",
        selectedColor: p.colors[0] || "Standard",
      };
      location.hash = "#/checkout?mode=buy_now";
    };
  });
}
