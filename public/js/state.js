import { api, getToken, setToken } from "./api.js";

export const store = {
  user: null,
  cart: { items: [], itemCount: 0, subtotalPaise: 0, discountPaise: 0, deliveryChargePaise: 0, totalPaise: 0 },
  wishlistIds: new Set(),
  categories: [],
  buyNowDraft: null,
  selectedAddressId: null,
  filters: {
    q: "",
    category: "all",
    minPrice: "",
    maxPrice: "",
    sort: "featured",
  },
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function notify() {
  listeners.forEach((fn) => fn(store));
}

export async function bootstrapSession() {
  if (!getToken()) {
    store.user = null;
    return;
  }
  try {
    const { user } = await api("/api/auth/me");
    store.user = user;
    await Promise.all([refreshCart(), refreshWishlist()]);
  } catch {
    setToken("");
    store.user = null;
  }
}

export async function refreshCart() {
  if (!store.user) return;
  try {
    store.cart = await api("/api/cart");
    notify();
  } catch {}
}

export async function refreshWishlist() {
  if (!store.user) return;
  try {
    const { items } = await api("/api/wishlist");
    store.wishlistIds = new Set(items.map((x) => x.id));
    notify();
  } catch {}
}

export async function loadCategories() {
  try {
    const { categories } = await api("/api/categories");
    store.categories = categories;
  } catch {}
}

export function logoutUser() {
  api("/api/auth/logout", { method: "POST" }).catch(() => {});
  setToken("");
  store.user = null;
  store.cart = { items: [], itemCount: 0, subtotalPaise: 0, discountPaise: 0, deliveryChargePaise: 0, totalPaise: 0 };
  store.wishlistIds = new Set();
  store.buyNowDraft = null;
  notify();
}
