import { store, logoutUser } from "../state.js";
import { esc } from "../api.js";

export function renderNavbar(currentRoute) {
  const root = document.getElementById("navbar-root");
  if (!root) return;

  // Hide main navbar on Page 1 animated login screen unless logged in
  if (currentRoute.startsWith("#/login") && !store.user) {
    root.innerHTML = "";
    return;
  }

  const cartCount = store.cart?.itemCount || 0;
  const wishCount = store.wishlistIds?.size || 0;
  const isAdmin = store.user?.role === "admin";

  root.innerHTML = `
    <div class="promo-marquee">
      <div class="promo-track">
        <span>NEW SEASON ATELIER COLLECTION LIVE</span>
        <span>•</span>
        <span>COMPLIMENTARY EXPRESS DELIVERY OVER ₹2,999</span>
        <span>•</span>
        <span>INSTANT ZERO-FEE PAYCONFIRM UPI & GATEWAY CHECKOUT</span>
        <span>•</span>
        <span>NEW SEASON ATELIER COLLECTION LIVE</span>
        <span>•</span>
        <span>COMPLIMENTARY EXPRESS DELIVERY OVER ₹2,999</span>
      </div>
    </div>
    <header class="navbar">
      <div class="container navbar-inner">
        <a href="#/shop" class="brand-logo">
          <span class="brand-mark">MV</span>
          <span>MAISON VÉRA</span>
        </a>
        <nav class="nav-links">
          <a href="#/shop" class="nav-link ${currentRoute === "#/shop" ? "active" : ""}">Collections</a>
          <a href="#/shop?cat=new-arrivals" class="nav-link">New Arrivals</a>
          <a href="#/shop?cat=mens-fashion" class="nav-link">Men</a>
          <a href="#/shop?cat=womens-fashion" class="nav-link">Women</a>
          ${store.user ? `<a href="#/dashboard" class="nav-link ${currentRoute.startsWith("#/dashboard") ? "active" : ""}">My Account</a>` : ""}
          ${isAdmin ? `<a href="#/admin" class="nav-link ${currentRoute.startsWith("#/admin") ? "active" : ""}" style="color:var(--gold-deep);">Admin Host</a>` : ""}
        </nav>
        <div class="nav-actions">
          ${
            store.user
              ? `
                <a href="#/dashboard?tab=wishlist" class="icon-btn" title="Wishlist">
                  <span>♡</span>
                  <span class="badge-count">${wishCount}</span>
                </a>
                <a href="#/cart" class="icon-btn" title="Shopping Bag">
                  <span>Bag</span>
                  <span class="badge-count">${cartCount}</span>
                </a>
                <button class="btn btn-outline btn-sm" id="nav-user-pill" title="Dashboard">${esc(store.user.name.split(" ")[0])}</button>
                <button class="btn btn-outline btn-sm" id="nav-logout-btn">Sign Out</button>
              `
              : `<a href="#/login" class="btn btn-primary btn-sm">Sign In</a>`
          }
        </div>
      </div>
    </header>
  `;

  const userBtn = document.getElementById("nav-user-pill");
  if (userBtn) {
    userBtn.onclick = () => {
      location.hash = isAdmin ? "#/admin" : "#/dashboard";
    };
  }
  const logoutBtn = document.getElementById("nav-logout-btn");
  if (logoutBtn) {
    logoutBtn.onclick = () => {
      logoutUser();
      location.hash = "#/login";
    };
  }
}
