import { api, esc, formatINR } from "../api.js";
import { store } from "../state.js";
import { showToast } from "../components/toast.js";

export async function renderPaymentPage(root, orderId) {
  if (!store.user) {
    location.hash = "#/login";
    return;
  }

  root.innerHTML = `<div class="container" style="padding:40px 0;"><div class="skeleton" style="height:420px;"></div></div>`;

  let order;
  try {
    const res = await api(`/api/orders/${encodeURIComponent(orderId)}`);
    order = res.order;
  } catch (err) {
    root.innerHTML = `<div class="container" style="padding:40px 0;"><div class="panel">${esc(err.message)}</div></div>`;
    return;
  }

  if (order.payment && order.payment.status === "paid") {
    location.hash = `#/success/${order.id}`;
    return;
  }

  let activeMethod = "upi"; // upi | card | wallet
  let activePayment = null;
  let pollTimer = null;

  const cleanup = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };
  window.addEventListener("hashchange", cleanup, { once: true });

  root.innerHTML = `
    <div class="container page-enter" style="padding:32px 0 64px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px;">
        <div>
          <span style="font-size:0.78rem;color:var(--gold-deep);font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">Secure Gateway · PayConfirm Integrated</span>
          <h1 class="font-display" style="font-size:2.4rem;">Complete Payment</h1>
        </div>
        <div class="status-badge st-amber">Order #${esc(order.orderNumber)}</div>
      </div>

      <div class="two-col">
        <div class="panel">
          <div class="pay-methods" id="pay-method-tabs">
            <button type="button" class="pay-tab active" data-method="upi">
              <strong>UPI (PayConfirm)</strong>
              <div style="font-size:0.76rem;color:var(--ink-muted);">QR · Unique Paise · 0% Fee</div>
            </button>
            <button type="button" class="pay-tab" data-method="card">
              <strong>Credit / Debit Card</strong>
              <div style="font-size:0.76rem;color:var(--ink-muted);">Visa · Mastercard · RuPay</div>
            </button>
            <button type="button" class="pay-tab" data-method="wallet">
              <strong>Digital Wallet</strong>
              <div style="font-size:0.76rem;color:var(--ink-muted);">Paytm · PhonePe · Amazon</div>
            </button>
          </div>

          <div id="payment-stage-body"></div>
        </div>

        <aside class="panel">
          <h3 class="font-display" style="font-size:1.65rem;margin-bottom:14px;">Payable Summary</h3>
          <div class="summary-row"><span>Order ID</span><strong>${esc(order.orderNumber)}</strong></div>
          <div class="summary-row"><span>Items</span><span>${order.items.length}</span></div>
          <div class="summary-row"><span>Subtotal</span><span>${formatINR(order.subtotalPaise)}</span></div>
          <div class="summary-row"><span>Delivery</span><span>${order.deliveryChargePaise === 0 ? "FREE" : formatINR(order.deliveryChargePaise)}</span></div>
          <div class="summary-row summary-total"><span>Total Amount</span><span>${formatINR(order.totalPaise)}</span></div>
          <div style="margin-top:16px;padding:12px;border-radius:10px;background:var(--bg-ivory);font-size:0.82rem;color:var(--ink-secondary);">
            🔒 Backend gateway verification enforced. Success is only shown after verified gateway confirmation.
          </div>
        </aside>
      </div>
    </div>
  `;

  const bodySlot = document.getElementById("payment-stage-body");

  function renderFailureScreen(reason) {
    cleanup();
    bodySlot.innerHTML = `
      <div style="text-align:center;padding:28px 14px;border:1px solid var(--danger);border-radius:14px;background:var(--danger-bg);">
        <div style="font-size:2.4rem;color:var(--danger);margin-bottom:8px;">✕</div>
        <h3 class="font-display" style="font-size:1.9rem;color:var(--danger);">Payment Not Completed</h3>
        <p style="color:var(--ink-secondary);margin:8px 0 20px;">${esc(reason || "The payment failed or was cancelled.")}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-primary" id="retry-pay-btn">Try Again</button>
          <a href="#/dashboard" class="btn btn-outline">Go to My Orders</a>
        </div>
      </div>
    `;
    document.getElementById("retry-pay-btn").onclick = () => renderMethodView();
  }

  function renderMethodView() {
    cleanup();
    root.querySelectorAll("#pay-method-tabs .pay-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.method === activeMethod);
    });

    if (activeMethod === "upi") {
      bodySlot.innerHTML = `
        <h3 class="font-display" style="font-size:1.65rem;margin-bottom:8px;">Pay via PayConfirm UPI</h3>
        <p style="color:var(--ink-secondary);font-size:0.9rem;margin-bottom:16px;">
          PayConfirm generates a unique paise amount and verifies your incoming bank SMS / UPI notification in real time.
        </p>
        <div class="field">
          <label>Your UPI ID (Enter & Verify Name & Bank)</label>
          <div style="display:flex;gap:8px;">
            <input id="upi-payer-id" class="input" placeholder="e.g. 6302694410@ybl or name@okaxis" style="flex:1;" />
            <button type="button" class="btn btn-outline btn-sm" id="verify-upi-btn" style="white-space:nowrap;">Verify UPI</button>
          </div>
          <div id="upi-verify-card" style="margin-top:10px;"></div>
        </div>
        <button class="btn btn-gold btn-luxury" id="generate-upi-qr-btn" style="width:100%;">
          Generate Unique PayConfirm UPI QR
        </button>
        <div id="upi-live-panel" style="margin-top:18px;"></div>
      `;

      const upiInput = document.getElementById("upi-payer-id");
      const verifyBtn = document.getElementById("verify-upi-btn");
      const verifyCard = document.getElementById("upi-verify-card");

      async function runUpiVerify() {
        const val = upiInput.value.trim();
        if (!val) {
          verifyCard.innerHTML = "";
          return;
        }
        verifyBtn.disabled = true;
        verifyBtn.textContent = "Verifying...";
        try {
          const res = await fetch("/api/payments/verify-upi", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${localStorage.getItem("mv_auth_token") || ""}`,
            },
            body: JSON.stringify({ upiId: val }),
          });
          const data = await res.json();
          if (!res.ok || !data.validFormat) {
            verifyCard.innerHTML = `
              <div style="padding:10px 14px;border-radius:10px;background:var(--danger-bg);color:var(--danger);font-size:0.84rem;">
                ✕ ${esc(data.error || "Invalid UPI ID")}
              </div>`;
          } else {
            verifyCard.innerHTML = `
              <div style="padding:12px 14px;border-radius:10px;border:1px solid ${data.verified ? "var(--success)" : "var(--border-gold)"};background:${data.verified ? "var(--success-bg)" : "var(--bg-ivory)"};font-size:0.85rem;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <strong style="color:${data.verified ? "var(--success)" : "var(--gold-deep)"};">
                    ${data.verified ? "✓ Verified UPI ID" : "✓ Valid UPI Format"}
                  </strong>
                  <span style="font-size:0.75rem;color:var(--ink-muted);">${esc(data.pspApp)}</span>
                </div>
                <div><strong>Name:</strong> ${esc(data.accountName || "Not returned (requires live NPCI VPA API key in .env)")}</div>
                <div><strong>Bank:</strong> ${esc(data.bankName)}</div>
              </div>`;
          }
        } catch (err) {
          verifyCard.innerHTML = `<div style="color:var(--danger);font-size:0.82rem;">${esc(err.message)}</div>`;
        } finally {
          verifyBtn.disabled = false;
          verifyBtn.textContent = "Verify UPI";
        }
      }

      verifyBtn.onclick = runUpiVerify;
      let upiDebounce;
      upiInput.oninput = () => {
        clearTimeout(upiDebounce);
        const v = upiInput.value.trim();
        if (!v) {
          verifyCard.innerHTML = "";
          return;
        }
        if (v.includes("@") && v.split("@")[1]?.length >= 2) {
          upiDebounce = setTimeout(runUpiVerify, 400);
        }
      };
      upiInput.onblur = () => {
        if (upiInput.value.trim()) runUpiVerify();
      };

      const genBtn = document.getElementById("generate-upi-qr-btn");
      genBtn.onclick = async () => {
        genBtn.disabled = true;
        try {
          const payerUpi = document.getElementById("upi-payer-id").value.trim();
          const res = await api("/api/payments/initiate", {
            method: "POST",
            body: JSON.stringify({
              orderId: order.id,
              method: "upi",
              details: { upiId: payerUpi },
            }),
          });
          activePayment = res.payment;
          showUpiQrPanel(activePayment);
        } catch (err) {
          showToast(err.message, "error");
          genBtn.disabled = false;
        }
      };

      // Auto-resume active pending UPI payment if already created for this order
      if (order.payment && order.payment.method === "upi" && order.payment.status === "pending" && (!order.payment.expiresAt || order.payment.expiresAt > Date.now())) {
        activePayment = order.payment;
        showUpiQrPanel(activePayment);
      }
    } else if (activeMethod === "card") {
      bodySlot.innerHTML = `
        <h3 class="font-display" style="font-size:1.65rem;margin-bottom:8px;">Credit / Debit Card Payment</h3>
        <p style="color:var(--ink-muted);font-size:0.84rem;margin-bottom:16px;">
          Test Mode: Use any valid Luhn card (e.g. <code>4111111111111111</code>). Cards ending <code>0002</code> or <code>0009</code> test bank decline.
        </p>
        <form id="card-pay-form" novalidate>
          <div class="field">
            <label>Cardholder Name *</label>
            <input name="holderName" class="input" value="${esc(store.user.name)}" required />
          </div>
          <div class="field">
            <label>Card Number *</label>
            <input name="cardNumber" class="input" maxlength="19" placeholder="4111 1111 1111 1111" required />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div class="field">
              <label>Expiry (MM/YY) *</label>
              <input name="expiry" class="input" maxlength="5" placeholder="12/28" required />
            </div>
            <div class="field">
              <label>CVV *</label>
              <input name="cvv" type="password" class="input" maxlength="4" placeholder="123" required />
            </div>
          </div>
          <button type="submit" class="btn btn-gold btn-luxury" style="width:100%;">Continue to 3DS Verification</button>
        </form>
        <div id="card-challenge-slot" style="margin-top:18px;"></div>
      `;

      document.getElementById("card-pay-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        try {
          const res = await api("/api/payments/initiate", {
            method: "POST",
            body: JSON.stringify({
              orderId: order.id,
              method: "card",
              details: {
                holderName: f.holderName.value.trim(),
                cardNumber: f.cardNumber.value.trim(),
                expiry: f.expiry.value.trim(),
                cvv: f.cvv.value.trim(),
              },
            }),
          });
          activePayment = res.payment;
          showOtpChallengePanel(activePayment);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    } else {
      bodySlot.innerHTML = `
        <h3 class="font-display" style="font-size:1.65rem;margin-bottom:8px;">Digital Wallet Checkout</h3>
        <p style="color:var(--ink-muted);font-size:0.84rem;margin-bottom:16px;">
          Test Mode: Enter mobile (ending <code>0000</code> tests insufficient wallet balance).
        </p>
        <form id="wallet-pay-form" novalidate>
          <div class="field">
            <label>Select Wallet Provider *</label>
            <select name="walletProvider" class="select">
              <option value="Paytm Wallet">Paytm Wallet</option>
              <option value="PhonePe Wallet">PhonePe Wallet</option>
              <option value="Amazon Pay">Amazon Pay</option>
              <option value="Mobikwik">Mobikwik</option>
            </select>
          </div>
          <div class="field">
            <label>Wallet Linked Mobile Number *</label>
            <input name="walletMobile" class="input" maxlength="10" value="${esc(store.user.mobile || "9876543210")}" required />
          </div>
          <button type="submit" class="btn btn-gold btn-luxury" style="width:100%;">Authorize Wallet Payment</button>
        </form>
        <div id="wallet-challenge-slot" style="margin-top:18px;"></div>
      `;

      document.getElementById("wallet-pay-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        try {
          const res = await api("/api/payments/initiate", {
            method: "POST",
            body: JSON.stringify({
              orderId: order.id,
              method: "wallet",
              details: {
                walletProvider: f.walletProvider.value,
                walletMobile: f.walletMobile.value.trim(),
              },
            }),
          });
          activePayment = res.payment;
          showOtpChallengePanel(activePayment);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    }
  }

  function showUpiQrPanel(p) {
    const slot = document.getElementById("upi-live-panel");
    slot.innerHTML = `
      <div class="upi-box">
        <div style="font-size:0.78rem;text-transform:uppercase;letter-spacing:0.14em;color:var(--gold-deep);font-weight:700;">Pay Exactly (Including Paise)</div>
        <div class="font-display" style="font-size:2.8rem;font-weight:700;margin:4px 0;">₹${esc(p.uniqueAmount)}</div>
        <p style="font-size:0.84rem;color:var(--ink-secondary);">PayConfirm matched amount · Expires in <strong id="upi-countdown">15:00</strong></p>

        <div class="qr-frame" id="upi-qr-frame">${p.qrSvg || ""}</div>

        <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          <button type="button" class="btn btn-outline btn-sm" id="copy-upi-id">Copy UPI: ${esc(p.upiVpa)}</button>
          <button type="button" class="btn btn-outline btn-sm" id="copy-upi-amt">Copy ₹${esc(p.uniqueAmount)}</button>
          <button type="button" class="btn btn-outline btn-sm" id="download-qr-btn">Download QR</button>
        </div>

        <p style="font-size:0.78rem;color:var(--ink-muted);margin-bottom:12px;">
          Receiving Bank: <strong>India Post Payments Bank (••••8666)</strong> · Pay exactly <strong>₹${esc(p.uniqueAmount)}</strong>
        </p>

        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-bottom:16px;">
          <a href="${esc(p.upiLink)}" class="btn btn-primary btn-sm">Open UPI App</a>
          <a href="${esc(p.payUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Open PayConfirm Page ↗</a>
          <button type="button" class="btn btn-outline btn-sm" id="check-upi-now">Check Status Now</button>
          <button type="button" class="btn btn-danger btn-sm" id="cancel-upi-btn">Cancel Payment</button>
        </div>

        <div id="upi-status-line" style="font-size:0.9rem;font-weight:600;color:var(--warning);margin-bottom:10px;">
          ${
            p.submittedUtr
              ? `⏳ UTR <code>${esc(p.submittedUtr)}</code> submitted! Waiting for Admin verification...`
              : `⏳ Scan &amp; pay exact ₹${esc(p.uniqueAmount)} — waiting for automatic confirmation or UTR verification.`
          }
        </div>

        <div style="border-top:1px dashed var(--border-gold);padding-top:14px;text-align:left;">
          <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--ink-secondary);margin-bottom:6px;">
            Paid? Enter 12-Digit UPI Ref / UTR Number (Prevents Fake Claims)
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="upi-utr-input" class="input" maxlength="12" inputmode="numeric" placeholder="12-digit Ref No from PhonePe/Paytm/GPay" value="${esc(p.submittedUtr || "")}" ${p.submittedUtr ? "disabled" : ""} style="flex:1;min-width:210px;" />
            <button type="button" class="btn btn-gold btn-sm" id="submit-utr-btn" ${p.submittedUtr ? "disabled" : ""}>${p.submittedUtr ? "UTR Sent" : "Submit UTR"}</button>
          </div>
          <div id="utr-submit-msg" style="font-size:0.8rem;color:var(--ink-muted);margin-top:8px;">
            ${p.submittedUtr ? `✓ Sent UTR ${esc(p.submittedUtr)} to Admin. Once Admin verifies it in their bank app, this screen updates automatically.` : "Only real 12-digit UTRs from a completed payment are accepted."}
          </div>
        </div>
      </div>
    `;

    document.getElementById("copy-upi-id").onclick = () => {
      navigator.clipboard?.writeText(p.upiVpa);
      showToast("UPI ID copied", "success");
    };
    document.getElementById("copy-upi-amt").onclick = () => {
      navigator.clipboard?.writeText(p.uniqueAmount);
      showToast("Exact amount copied", "success");
    };
    document.getElementById("download-qr-btn").onclick = () => {
      const svgEl = document.querySelector("#upi-qr-frame svg");
      if (!svgEl) return;
      const blob = new Blob([svgEl.outerHTML], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `maison-vera-upi-${order.orderNumber}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const pollOnce = async (manual = false) => {
      try {
        const res = await api(`/api/payments/${p.id}/status`);
        const cur = res.payment;
        if (cur.status === "paid") {
          cleanup();
          showToast("PayConfirm verified your payment!", "success");
          location.hash = `#/success/${order.id}`;
        } else if (cur.status === "expired" || cur.status === "failed") {
          renderFailureScreen(cur.failureReason || "UPI payment expired or failed.");
        } else if (manual) {
          showToast("Still pending — waiting for PayConfirm bank SMS / Admin verification.", "info");
        }
      } catch {}
    };

    document.getElementById("check-upi-now").onclick = () => pollOnce(true);

    document.getElementById("cancel-upi-btn").onclick = async () => {
      await api(`/api/payments/${p.id}/cancel`, { method: "POST", body: JSON.stringify({ reason: "Cancelled by user" }) });
      renderFailureScreen("Payment was cancelled by you.");
    };

    const submitUtrBtn = document.getElementById("submit-utr-btn");
    const utrInput = document.getElementById("upi-utr-input");

    if (submitUtrBtn && utrInput) {
      submitUtrBtn.onclick = async () => {
        const utr = utrInput.value.replace(/\s+/g, "").trim();
        if (!/^\d{12}$/.test(utr)) {
          showToast("Please enter a valid 12-digit UTR / Ref No", "error");
          return;
        }
        submitUtrBtn.disabled = true;
        try {
          const res = await api(`/api/payments/${p.id}/submit-utr`, {
            method: "POST",
            body: JSON.stringify({ utr }),
          });
          utrInput.disabled = true;
          submitUtrBtn.textContent = "UTR Sent";
          document.getElementById("upi-status-line").innerHTML = `⏳ UTR <code>${esc(utr)}</code> submitted! Waiting for Admin verification...`;
          document.getElementById("utr-submit-msg").innerHTML = `<span style="color:var(--success);font-weight:600;">✓ ${esc(res.message)}</span>`;
          showToast("UTR sent to Admin! Waiting for Mark Paid.", "success");
        } catch (err) {
          showToast(err.message, "error");
          submitUtrBtn.disabled = false;
        }
      };
    }

    const wake = () => {
      if (!document.hidden) pollOnce();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);

    const prevCleanup = cleanup;
    pollTimer = setInterval(() => {
      const cd = document.getElementById("upi-countdown");
      if (cd && p.expiresAt) {
        const secs = Math.max(0, Math.floor((p.expiresAt - Date.now()) / 1000));
        cd.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
      }
      pollOnce();
    }, 1500);
    window.addEventListener(
      "hashchange",
      () => {
        prevCleanup();
        document.removeEventListener("visibilitychange", wake);
        window.removeEventListener("focus", wake);
      },
      { once: true }
    );
  }

  function showOtpChallengePanel(p) {
    const slotId = p.method === "card" ? "card-challenge-slot" : "wallet-challenge-slot";
    const slot = document.getElementById(slotId);
    slot.innerHTML = `
      <div style="border:1px solid var(--border-gold);background:var(--bg-ivory);border-radius:14px;padding:18px;">
        <h4 class="font-display" style="font-size:1.35rem;margin-bottom:6px;">Gateway Challenge Verification</h4>
        <p style="font-size:0.84rem;color:var(--ink-secondary);margin-bottom:12px;">
          ${esc(p.payerInfo)} · ${esc(p.hint || "Enter the OTP sent by your bank.")}
        </p>
        <div style="display:flex;gap:10px;margin-bottom:12px;">
          <input id="gw-otp-input" class="input" maxlength="6" placeholder="Enter OTP (123456)" />
          <button type="button" class="btn btn-gold" id="gw-otp-verify-btn">Verify & Pay</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-danger btn-sm" id="gw-sim-fail-btn">Simulate Failure</button>
          <button type="button" class="btn btn-outline btn-sm" id="gw-cancel-btn">Cancel</button>
        </div>
      </div>
    `;

    document.getElementById("gw-otp-verify-btn").onclick = async () => {
      const otp = document.getElementById("gw-otp-input").value.trim();
      try {
        const res = await api(`/api/payments/${p.id}/verify-challenge`, {
          method: "POST",
          body: JSON.stringify({ otp }),
        });
        if (res.payment.status === "paid") {
          showToast("Payment verified!", "success");
          location.hash = `#/success/${order.id}`;
        } else {
          renderFailureScreen(res.payment.failureReason || "Gateway declined the transaction.");
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    };

    document.getElementById("gw-sim-fail-btn").onclick = async () => {
      const res = await api(`/api/payments/${p.id}/verify-challenge`, {
        method: "POST",
        body: JSON.stringify({ simulateFailReason: "Simulated gateway authorization failure" }),
      });
      renderFailureScreen(res.payment.failureReason);
    };

    document.getElementById("gw-cancel-btn").onclick = async () => {
      await api(`/api/payments/${p.id}/cancel`, { method: "POST", body: JSON.stringify({ reason: "Cancelled by customer" }) });
      renderFailureScreen("Payment was cancelled.");
    };
  }

  root.querySelectorAll("#pay-method-tabs .pay-tab").forEach((tab) => {
    tab.onclick = () => {
      activeMethod = tab.dataset.method;
      renderMethodView();
    };
  });

  renderMethodView();
}
