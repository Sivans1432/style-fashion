import { store } from "../state.js";

export function renderFooter(currentRoute) {
  const root = document.getElementById("footer-root");
  if (!root) return;
  if (currentRoute.startsWith("#/login") && !store.user) {
    root.innerHTML = "";
    return;
  }

  root.innerHTML = `
    <footer class="site-footer">
      <div class="container">
        <div class="footer-grid">
          <div>
            <div class="font-display" style="font-size:1.75rem;color:#fff;letter-spacing:0.08em;margin-bottom:10px;">MAISON VÉRA</div>
            <p style="font-size:0.88rem;max-width:300px;">Contemporary luxury tailoring, natural fibers, and verified PayConfirm UPI & gateway commerce.</p>
          </div>
          <div>
            <h4>Collections</h4>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:0.86rem;">
              <a href="#/shop?cat=mens-fashion">Men's Fashion</a>
              <a href="#/shop?cat=womens-fashion">Women's Fashion</a>
              <a href="#/shop?cat=new-arrivals">New Arrivals</a>
              <a href="#/shop?cat=best-sellers">Best Sellers</a>
            </div>
          </div>
          <div>
            <h4>Client Care</h4>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:0.86rem;">
              <a href="#/dashboard">My Orders & Tracking</a>
              <a href="#/dashboard?tab=refunds">Refunds & Returns</a>
              <a href="#/cart">Shopping Bag</a>
              <a href="#/checkout">Checkout</a>
            </div>
          </div>
          <div>
            <h4>Security & Payments</h4>
            <p style="font-size:0.84rem;line-height:1.6;">Protected by HMAC-SHA256 signed PayConfirm UPI verification, 3DS Card checks, and role-based refund settlement.</p>
          </div>
        </div>
        <div style="border-top:1px solid rgba(255,255,255,0.1);padding-top:18px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:0.8rem;">
          <span>© ${new Date().getFullYear()} Maison Véra Atelier. All rights reserved.</span>
          <span>PayConfirm Integrated Platform</span>
        </div>
      </div>
    </footer>
  `;
}
