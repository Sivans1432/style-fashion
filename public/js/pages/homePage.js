import { api, esc } from "../api.js";
import { store } from "../state.js";
import { renderProductCard, wireProductGridEvents } from "../components/productCard.js";

const SPECIAL_TABS = [
  { slug: "all", label: "All Pieces" },
  { slug: "new-arrivals", label: "New Arrivals" },
  { slug: "trending", label: "Trending Products" },
  { slug: "best-sellers", label: "Best Sellers" },
  { slug: "mens-fashion", label: "Men's Fashion" },
  { slug: "womens-fashion", label: "Women's Fashion" },
  { slug: "shirts", label: "Shirts" },
  { slug: "t-shirts", label: "T-Shirts" },
  { slug: "jeans", label: "Jeans" },
  { slug: "formal-pants", label: "Formal Pants" },
  { slug: "casual-pants", label: "Casual Pants" },
  { slug: "shoes", label: "Shoes" },
  { slug: "accessories", label: "Accessories" },
];

export async function renderHomePage(root, queryParams) {
  if (queryParams.get("cat")) {
    store.filters.category = queryParams.get("cat");
  }

  root.innerHTML = `
    <div class="container page-enter">
      <section class="hero-banner">
        <div class="hero-copy">
          <span class="hero-kicker">AUTUMN / WINTER ATELIER</span>
          <h1>Tailored Silhouettes for the Modern Wardrobe.</h1>
          <p>Discover sculpted wool blazers, 22-momme mulberry silk, Belgian flax linen, and Italian calfskin footwear with instant UPI & gateway checkout.</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap;">
            <button class="btn btn-gold btn-luxury" id="hero-explore-btn">Explore Collection</button>
            <button class="btn btn-outline" style="color:#fff;border-color:rgba(255,255,255,0.35);" id="hero-new-btn">New Arrivals</button>
          </div>
        </div>
        <div class="hero-visual">
          <img src="/assets/images/hero-atelier.jpg" alt="Maison Véra Atelier Collection" />
        </div>
      </section>

      <section class="collection-duo">
        <div class="collection-tile" data-jump-cat="mens-fashion">
          <img src="/assets/images/men-collection.jpg" alt="Men's Fashion" />
          <div class="collection-overlay">
            <span style="color:var(--gold-bright);font-size:0.76rem;letter-spacing:0.18em;text-transform:uppercase;">Sartorial Edit</span>
            <h3>Men's Fashion</h3>
            <span style="font-size:0.84rem;opacity:0.85;">Blazers, Giza Shirts, Selvedge Denim & Loafers →</span>
          </div>
        </div>
        <div class="collection-tile" data-jump-cat="womens-fashion">
          <img src="/assets/images/women-collection.jpg" alt="Women's Fashion" />
          <div class="collection-overlay">
            <span style="color:var(--gold-bright);font-size:0.76rem;letter-spacing:0.18em;text-transform:uppercase;">Editorial Silk</span>
            <h3>Women's Fashion</h3>
            <span style="font-size:0.84rem;opacity:0.85;">Silk Dresses, Tailored Trousers & Atelier Totes →</span>
          </div>
        </div>
      </section>

      <section id="catalog-section">
        <div style="display:flex;justify-content:space-between;align-items:end;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
          <div>
            <span style="font-size:0.76rem;text-transform:uppercase;letter-spacing:0.16em;color:var(--gold-deep);font-weight:700;">Curated Catalog</span>
            <h2 class="font-display" style="font-size:2.3rem;">The Atelier Collection</h2>
          </div>
          <div id="catalog-count" style="font-size:0.88rem;color:var(--ink-muted);"></div>
        </div>

        <div class="filter-bar">
          <div class="filter-top">
            <input id="flt-q" class="input" type="search" placeholder="Search shirts, silk, blazers, shoes, jeans..." value="${esc(store.filters.q)}" />
            <input id="flt-min" class="input" type="number" min="0" placeholder="Min ₹" value="${esc(store.filters.minPrice)}" />
            <input id="flt-max" class="input" type="number" min="0" placeholder="Max ₹" value="${esc(store.filters.maxPrice)}" />
            <select id="flt-sort" class="select">
              <option value="featured" ${store.filters.sort === "featured" ? "selected" : ""}>Sort: Featured</option>
              <option value="newest" ${store.filters.sort === "newest" ? "selected" : ""}>Newest First</option>
              <option value="price-asc" ${store.filters.sort === "price-asc" ? "selected" : ""}>Price: Low to High</option>
              <option value="price-desc" ${store.filters.sort === "price-desc" ? "selected" : ""}>Price: High to Low</option>
              <option value="rating" ${store.filters.sort === "rating" ? "selected" : ""}>Highest Rated</option>
              <option value="discount" ${store.filters.sort === "discount" ? "selected" : ""}>Best Discount</option>
            </select>
          </div>
          <div class="category-chips" id="cat-chips">
            ${SPECIAL_TABS.map(
              (c) => `<button class="cat-chip ${store.filters.category === c.slug ? "active" : ""}" data-cat="${c.slug}">${esc(c.label)}</button>`
            ).join("")}
          </div>
        </div>

        <div id="product-grid-slot" class="product-grid">
          ${Array.from({ length: 8 })
            .map(() => `<div class="skeleton" style="height:410px;"></div>`)
            .join("")}
        </div>
      </section>
    </div>
  `;

  async function loadAndRenderProducts() {
    const grid = document.getElementById("product-grid-slot");
    const params = new URLSearchParams();
    if (store.filters.q) params.set("q", store.filters.q);
    if (store.filters.category && store.filters.category !== "all") params.set("category", store.filters.category);
    if (store.filters.minPrice) params.set("minPrice", store.filters.minPrice);
    if (store.filters.maxPrice) params.set("maxPrice", store.filters.maxPrice);
    if (store.filters.sort) params.set("sort", store.filters.sort);

    try {
      const { products, total } = await api(`/api/products?${params.toString()}`);
      document.getElementById("catalog-count").textContent = `${total} curated piece${total === 1 ? "" : "s"}`;
      if (!products.length) {
        grid.innerHTML = `
          <div class="panel" style="grid-column:1/-1;text-align:center;padding:48px;">
            <h3 class="font-display" style="font-size:1.8rem;margin-bottom:8px;">No pieces match these filters</h3>
            <p style="color:var(--ink-muted);margin-bottom:16px;">Try clearing your search or price range.</p>
            <button class="btn btn-primary" id="reset-filters-btn">Reset All Filters</button>
          </div>
        `;
        document.getElementById("reset-filters-btn").onclick = () => {
          store.filters = { q: "", category: "all", minPrice: "", maxPrice: "", sort: "featured" };
          renderHomePage(root, new URLSearchParams());
        };
        return;
      }

      grid.innerHTML = products.map(renderProductCard).join("");
      wireProductGridEvents(grid, products);

      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((ent) => {
            if (ent.isIntersecting) {
              ent.target.classList.add("is-visible");
              obs.unobserve(ent.target);
            }
          });
        },
        { threshold: 0.06 }
      );
      grid.querySelectorAll(".reveal-on-scroll").forEach((el) => obs.observe(el));
    } catch (err) {
      grid.innerHTML = `<div class="panel" style="grid-column:1/-1;">Failed to load products: ${esc(err.message)}</div>`;
    }
  }

  let debounce;
  document.getElementById("flt-q").oninput = (e) => {
    store.filters.q = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(loadAndRenderProducts, 220);
  };
  document.getElementById("flt-min").oninput = (e) => {
    store.filters.minPrice = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(loadAndRenderProducts, 250);
  };
  document.getElementById("flt-max").oninput = (e) => {
    store.filters.maxPrice = e.target.value;
    clearTimeout(debounce);
    debounce = setTimeout(loadAndRenderProducts, 250);
  };
  document.getElementById("flt-sort").onchange = (e) => {
    store.filters.sort = e.target.value;
    loadAndRenderProducts();
  };

  root.querySelectorAll("#cat-chips .cat-chip").forEach((btn) => {
    btn.onclick = () => {
      store.filters.category = btn.dataset.cat;
      root.querySelectorAll("#cat-chips .cat-chip").forEach((b) => b.classList.toggle("active", b === btn));
      loadAndRenderProducts();
    };
  });

  root.querySelectorAll("[data-jump-cat]").forEach((tile) => {
    tile.onclick = () => {
      store.filters.category = tile.dataset.jumpCat;
      root.querySelectorAll("#cat-chips .cat-chip").forEach((b) => b.classList.toggle("active", b.dataset.cat === store.filters.category));
      loadAndRenderProducts();
      document.getElementById("catalog-section").scrollIntoView({ behavior: "smooth" });
    };
  });

  document.getElementById("hero-explore-btn").onclick = () => {
    document.getElementById("catalog-section").scrollIntoView({ behavior: "smooth" });
  };
  document.getElementById("hero-new-btn").onclick = () => {
    store.filters.category = "new-arrivals";
    root.querySelectorAll("#cat-chips .cat-chip").forEach((b) => b.classList.toggle("active", b.dataset.cat === "new-arrivals"));
    loadAndRenderProducts();
    document.getElementById("catalog-section").scrollIntoView({ behavior: "smooth" });
  };

  await loadAndRenderProducts();
}
