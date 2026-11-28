import { api, setToken } from "../api.js";
import { store, refreshCart, refreshWishlist, notify } from "../state.js";
import { showToast } from "../components/toast.js";

export function renderAuthPage(root) {
  let mode = "login"; // login | register | forgot

  root.innerHTML = `
    <section class="auth-stage">
      <div class="auth-backdrop"></div>
      <div class="auth-aurora"></div>
      <div class="floating-clothes-layer" aria-hidden="true">
        <svg class="float-garment fg-1" viewBox="0 0 200 220" fill="none">
          <path d="M55 40 L85 26 L100 62 L115 26 L145 40 L178 90 L156 196 L138 196 L135 98 L135 204 L65 204 L65 98 L62 196 L44 196 L22 90 Z" stroke="#dfc080" stroke-width="2.5" fill="rgba(198,161,91,0.12)"/>
        </svg>
        <svg class="float-garment fg-2" viewBox="0 0 200 220" fill="none">
          <path d="M72 30 Q100 50 128 30 L146 68 L132 104 L166 202 Q100 214 34 202 L68 104 L54 68 Z" stroke="#f6f2eb" stroke-width="2.5" fill="rgba(255,255,255,0.08)"/>
        </svg>
        <svg class="float-garment fg-3" viewBox="0 0 200 220" fill="none">
          <path d="M56 36 L86 24 L100 44 L114 24 L144 36 L176 80 L152 102 L140 76 L140 198 L60 198 L60 76 L48 102 L24 80 Z" stroke="#c6a15b" stroke-width="2.5" fill="rgba(198,161,91,0.08)"/>
        </svg>
        <svg class="float-garment fg-4" viewBox="0 0 200 220" fill="none">
          <path d="M62 84 C62 34 138 34 138 84" stroke="#dfc080" stroke-width="5"/>
          <path d="M36 84 L164 84 L174 194 L26 194 Z" stroke="#dfc080" stroke-width="2.5" fill="rgba(198,161,91,0.1)"/>
        </svg>
      </div>

      <div class="auth-editorial">
        <div class="auth-brand-pill">MAISON VÉRA · ATELIER 2026</div>
        <h1>Haute Couture Meets <span>Effortless</span> Commerce.</h1>
        <p>Step inside our curated wardrobe of Italian wool tailoring, 22-momme mulberry silk, Japanese selvedge denim, and instant PayConfirm UPI verification.</p>
        <div class="auth-highlights">
          <div class="auth-highlight-chip">✦ Tailored Mens & Womenswear</div>
          <div class="auth-highlight-chip">✦ PayConfirm Zero-Fee UPI</div>
          <div class="auth-highlight-chip">✦ 7-Stage Live Tracking</div>
        </div>
      </div>

      <div class="auth-card">
        <div class="auth-tabs">
          <button type="button" class="auth-tab active" data-mode="login">Sign In</button>
          <button type="button" class="auth-tab" data-mode="register">Register</button>
          <button type="button" class="auth-tab" data-mode="forgot">Reset</button>
        </div>

        <form id="auth-form" novalidate></form>

        <div class="demo-access">
          <div class="demo-access-title">Instant Test Credentials</div>
          <div class="demo-pills">
            <button type="button" class="demo-pill" id="fill-demo-customer">Customer: ananya@example.com</button>
            <button type="button" class="demo-pill" id="fill-demo-admin">Admin Host: admin@maisonvera.com</button>
            <button type="button" class="demo-pill" id="browse-guest">Explore Storefront →</button>
          </div>
        </div>
      </div>
    </section>
  `;

  const form = document.getElementById("auth-form");
  const tabs = root.querySelectorAll(".auth-tab");

  function renderForm() {
    tabs.forEach((t) => t.classList.toggle("active", t.dataset.mode === mode));
    if (mode === "login") {
      form.innerHTML = `
        <h2 class="font-display" style="font-size:1.95rem;margin-bottom:4px;">Welcome Back</h2>
        <p style="color:var(--ink-light-muted);font-size:0.86rem;margin-bottom:18px;">Sign in to access your wardrobe, bag, and orders.</p>
        <div class="field">
          <label for="auth-email">Email Address</label>
          <input id="auth-email" class="input" type="email" placeholder="you@example.com" required />
          <div class="field-error" id="err-email"></div>
        </div>
        <div class="field">
          <label for="auth-pass">Password</label>
          <div class="password-wrap">
            <input id="auth-pass" class="input" type="password" placeholder="Enter your password" required />
            <button type="button" class="password-toggle" data-toggle-pass="auth-pass">Show</button>
          </div>
          <div class="field-error" id="err-pass"></div>
        </div>
        <div style="display:flex;justify-content:flex-end;margin-bottom:14px;">
          <button type="button" id="goto-forgot" style="color:var(--gold-bright);font-size:0.82rem;">Forgot password?</button>
        </div>
        <button type="submit" class="btn btn-gold btn-luxury" style="width:100%;">Enter Maison Véra</button>
      `;
    } else if (mode === "register") {
      form.innerHTML = `
        <h2 class="font-display" style="font-size:1.95rem;margin-bottom:4px;">Create Atelier Account</h2>
        <p style="color:var(--ink-light-muted);font-size:0.86rem;margin-bottom:18px;">Join for curated drops, saved addresses, and live order tracking.</p>
        <div class="field">
          <label for="reg-name">Full Name</label>
          <input id="reg-name" class="input" type="text" placeholder="Aarav Mehta" required />
          <div class="field-error" id="err-name"></div>
        </div>
        <div class="field">
          <label for="reg-email">Email Address</label>
          <input id="reg-email" class="input" type="email" placeholder="aarav@example.com" required />
          <div class="field-error" id="err-email"></div>
        </div>
        <div class="field">
          <label for="reg-mobile">Mobile Number (10 digits)</label>
          <input id="reg-mobile" class="input" type="tel" placeholder="9876543210" maxlength="10" />
          <div class="field-error" id="err-mobile"></div>
        </div>
        <div class="field">
          <label for="reg-pass">Password (min 6 chars)</label>
          <div class="password-wrap">
            <input id="reg-pass" class="input" type="password" placeholder="Create password" required />
            <button type="button" class="password-toggle" data-toggle-pass="reg-pass">Show</button>
          </div>
          <div class="field-error" id="err-pass"></div>
        </div>
        <button type="submit" class="btn btn-gold btn-luxury" style="width:100%;">Create Account</button>
      `;
    } else {
      form.innerHTML = `
        <h2 class="font-display" style="font-size:1.95rem;margin-bottom:4px;">Reset Password</h2>
        <p style="color:var(--ink-light-muted);font-size:0.86rem;margin-bottom:18px;">Request a 6-digit reset code and update your password.</p>
        <div class="field">
          <label for="fp-email">Registered Email</label>
          <input id="fp-email" class="input" type="email" placeholder="you@example.com" required />
          <div class="field-error" id="err-email"></div>
        </div>
        <div id="fp-step2" hidden>
          <div class="field">
            <label for="fp-code">6-Digit Reset Code</label>
            <input id="fp-code" class="input" type="text" maxlength="6" placeholder="123456" />
          </div>
          <div class="field">
            <label for="fp-newpass">New Password</label>
            <div class="password-wrap">
              <input id="fp-newpass" class="input" type="password" placeholder="Min 6 characters" />
              <button type="button" class="password-toggle" data-toggle-pass="fp-newpass">Show</button>
            </div>
          </div>
        </div>
        <button type="submit" class="btn btn-gold btn-luxury" id="fp-submit" style="width:100%;">Send Reset Code</button>
      `;
    }

    form.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
      btn.onclick = () => {
        const inp = document.getElementById(btn.dataset.togglePass);
        if (!inp) return;
        const isPwd = inp.type === "password";
        inp.type = isPwd ? "text" : "password";
        btn.textContent = isPwd ? "Hide" : "Show";
      };
    });

    const gf = document.getElementById("goto-forgot");
    if (gf) gf.onclick = () => { mode = "forgot"; renderForm(); };
  }

  tabs.forEach((tab) => {
    tab.onclick = () => {
      mode = tab.dataset.mode;
      renderForm();
    };
  });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const clearErrs = () => form.querySelectorAll(".field-error").forEach((el) => (el.textContent = ""));
    clearErrs();

    try {
      if (mode === "login") {
        const email = document.getElementById("auth-email").value.trim();
        const password = document.getElementById("auth-pass").value;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          document.getElementById("err-email").textContent = "Enter a valid email address.";
          return;
        }
        if (!password) {
          document.getElementById("err-pass").textContent = "Password is required.";
          return;
        }
        const res = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
        setToken(res.token);
        store.user = res.user;
        await Promise.all([refreshCart(), refreshWishlist()]);
        notify();
        showToast(`Welcome back, ${res.user.name}`, "success");
        location.hash = res.user.role === "admin" ? "#/admin" : "#/shop";
      } else if (mode === "register") {
        const name = document.getElementById("reg-name").value.trim();
        const email = document.getElementById("reg-email").value.trim();
        const mobile = document.getElementById("reg-mobile").value.trim();
        const password = document.getElementById("reg-pass").value;
        if (name.length < 2) {
          document.getElementById("err-name").textContent = "Name must be at least 2 characters.";
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          document.getElementById("err-email").textContent = "Enter a valid email address.";
          return;
        }
        if (mobile && !/^[6-9]\d{9}$/.test(mobile)) {
          document.getElementById("err-mobile").textContent = "Enter a valid 10-digit Indian mobile number.";
          return;
        }
        if (password.length < 6) {
          document.getElementById("err-pass").textContent = "Minimum 6 characters required.";
          return;
        }
        const res = await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ name, email, mobile, password }),
        });
        setToken(res.token);
        store.user = res.user;
        await refreshCart();
        notify();
        showToast("Atelier account created!", "success");
        location.hash = "#/shop";
      } else {
        const step2 = document.getElementById("fp-step2");
        const email = document.getElementById("fp-email").value.trim();
        if (step2.hidden) {
          const res = await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
          step2.hidden = false;
          document.getElementById("fp-submit").textContent = "Verify & Reset Password";
          if (res.devResetCode) {
            document.getElementById("fp-code").value = res.devResetCode;
            showToast(`Dev Reset Code: ${res.devResetCode}`, "info");
          } else {
            showToast(res.message, "success");
          }
        } else {
          const resetCode = document.getElementById("fp-code").value.trim();
          const newPassword = document.getElementById("fp-newpass").value;
          await api("/api/auth/reset-password", {
            method: "POST",
            body: JSON.stringify({ email, resetCode, newPassword }),
          });
          showToast("Password reset! Please sign in.", "success");
          mode = "login";
          renderForm();
        }
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  document.getElementById("fill-demo-customer").onclick = () => {
    mode = "login";
    renderForm();
    document.getElementById("auth-email").value = "ananya@example.com";
    document.getElementById("auth-pass").value = "Fashion@123";
  };
  document.getElementById("fill-demo-admin").onclick = () => {
    mode = "login";
    renderForm();
    document.getElementById("auth-email").value = "admin@maisonvera.com";
    document.getElementById("auth-pass").value = "Admin@123456";
  };
  document.getElementById("browse-guest").onclick = () => {
    location.hash = "#/shop";
  };

  renderForm();
}
