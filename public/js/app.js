import { bootstrapSession, loadCategories, subscribe, store } from "./state.js";
import { renderNavbar } from "./components/navbar.js";
import { renderFooter } from "./components/footer.js";
import { renderAuthPage } from "./pages/authPage.js";
import { renderHomePage } from "./pages/homePage.js";
import { renderProductDetailPage } from "./pages/productDetailPage.js";
import { renderCartPage } from "./pages/cartPage.js";
import { renderCheckoutPage } from "./pages/checkoutPage.js";
import { renderPaymentPage } from "./pages/paymentPage.js?v=2";
import { renderSuccessPage } from "./pages/successPage.js";
import { renderTrackingPage } from "./pages/trackingPage.js";
import { renderCustomerDashboardPage } from "./pages/customerDashboardPage.js";
import { renderAdminDashboardPage } from "./pages/adminDashboardPage.js";

function parseHash() {
  const raw = location.hash || "#/login";
  const [pathPart, queryPart] = raw.split("?");
  return {
    raw,
    path: pathPart,
    query: new URLSearchParams(queryPart || ""),
  };
}

async function route() {
  const { raw, path, query } = parseHash();
  const root = document.getElementById("page-root");

  // If user is already logged in and hits #/login, transition smoothly to shop or admin
  if (path === "#/login" && store.user) {
    location.hash = store.user.role === "admin" ? "#/admin" : "#/shop";
    return;
  }

  renderNavbar(raw);
  renderFooter(raw);
  window.scrollTo({ top: 0, behavior: "smooth" });

  let m;
  if (path === "#/login" || path === "#/" || path === "") {
    renderAuthPage(root);
  } else if (path === "#/shop") {
    await renderHomePage(root, query);
  } else if ((m = path.match(/^#\/product\/([^/]+)$/))) {
    await renderProductDetailPage(root, m[1]);
  } else if (path === "#/cart") {
    await renderCartPage(root);
  } else if (path === "#/checkout") {
    await renderCheckoutPage(root, query);
  } else if ((m = path.match(/^#\/payment\/([^/]+)$/))) {
    await renderPaymentPage(root, m[1]);
  } else if ((m = path.match(/^#\/success\/([^/]+)$/))) {
    await renderSuccessPage(root, m[1]);
  } else if ((m = path.match(/^#\/track\/([^/]+)$/))) {
    await renderTrackingPage(root, m[1]);
  } else if (path === "#/dashboard") {
    await renderCustomerDashboardPage(root, query);
  } else if (path === "#/admin") {
    await renderAdminDashboardPage(root);
  } else {
    location.hash = "#/shop";
  }
}

async function init() {
  await Promise.all([bootstrapSession(), loadCategories()]);
  subscribe(() => {
    const { raw } = parseHash();
    renderNavbar(raw);
  });
  window.addEventListener("hashchange", route);
  if (!location.hash) {
    location.hash = store.user ? (store.user.role === "admin" ? "#/admin" : "#/shop") : "#/login";
  } else {
    route();
  }
}

init();
