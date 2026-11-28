"use strict";
const { db } = require("../db");
const config = require("../config");
const { isUpiId } = require("../utils/validation");

// Official Indian NPCI UPI Handle -> PSP App & Sponsor Bank directory
const HANDLE_MAP = {
  ybl: { app: "PhonePe", bank: "Yes Bank" },
  ibl: { app: "PhonePe", bank: "ICICI Bank" },
  axl: { app: "PhonePe", bank: "Axis Bank" },
  okaxis: { app: "Google Pay", bank: "Axis Bank" },
  okicici: { app: "Google Pay", bank: "ICICI Bank" },
  okhdfcbank: { app: "Google Pay", bank: "HDFC Bank" },
  oksbi: { app: "Google Pay", bank: "State Bank of India" },
  paytm: { app: "Paytm", bank: "Paytm / Partner Bank" },
  ptyes: { app: "Paytm", bank: "Yes Bank" },
  ptaxis: { app: "Paytm", bank: "Axis Bank" },
  pthdfc: { app: "Paytm", bank: "HDFC Bank" },
  ptsbi: { app: "Paytm", bank: "State Bank of India" },
  postbank: { app: "IPPB Mobile", bank: "India Post Payments Bank" },
  ippb: { app: "IPPB Mobile", bank: "India Post Payments Bank" },
  upi: { app: "BHIM", bank: "NPCI BHIM" },
  apl: { app: "Amazon Pay", bank: "Axis Bank" },
  yapl: { app: "Amazon Pay", bank: "Yes Bank" },
  rapl: { app: "Amazon Pay", bank: "RBL Bank" },
  sbi: { app: "YONO SBI", bank: "State Bank of India" },
  icici: { app: "iMobile Pay", bank: "ICICI Bank" },
  hdfcbank: { app: "HDFC PayZapp", bank: "HDFC Bank" },
  pz: { app: "HDFC PayZapp", bank: "HDFC Bank" },
  axisbank: { app: "Axis Mobile", bank: "Axis Bank" },
  kotak: { app: "Kotak 811", bank: "Kotak Mahindra Bank" },
  barodampay: { app: "BOB World", bank: "Bank of Baroda" },
  cnrb: { app: "Canara ai1", bank: "Canara Bank" },
  pnb: { app: "PNB One", bank: "Punjab National Bank" },
  unionbank: { app: "Vyom", bank: "Union Bank of India" },
  indus: { app: "IndusMobile", bank: "IndusInd Bank" },
  federal: { app: "FedMobile", bank: "Federal Bank" },
  idfcfirst: { app: "IDFC FIRST", bank: "IDFC FIRST Bank" },
  airtel: { app: "Airtel Thanks", bank: "Airtel Payments Bank" },
  jio: { app: "JioPay", bank: "Jio Payments Bank" },
  ikwik: { app: "MobiKwik", bank: "MobiKwik / Partner Bank" },
  mbk: { app: "MobiKwik", bank: "HDFC / Partner Bank" },
  freecharge: { app: "Freecharge", bank: "Axis Bank" },
  jupiteraxis: { app: "Jupiter", bank: "Axis Bank" },
  sliceaxis: { app: "slice", bank: "Axis Bank" },
  naviaxis: { app: "CRED / Navi", bank: "Axis Bank" },
  fam: { app: "FamPay", bank: "IDFC FIRST Bank" },
};

async function tryExternalVpaLookup(vpa) {
  // 1. Optional live Razorpay Validate VPA API if merchant keys are configured
  const rzpKey = process.env.RAZORPAY_KEY_ID;
  const rzpSecret = process.env.RAZORPAY_KEY_SECRET;
  if (rzpKey && rzpSecret) {
    try {
      const auth = Buffer.from(`${rzpKey}:${rzpSecret}`).toString("base64");
      const res = await fetch("https://api.razorpay.com/v1/payments/validate/vpa", {
        method: "POST",
        signal: AbortSignal.timeout(5000),
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ vpa }),
      });
      if (res.ok) {
        const data = await res.json();
        return {
          provider: "Razorpay NPCI VPA",
          valid: Boolean(data.success),
          accountName: data.customer_name || null,
        };
      }
    } catch {}
  }

  // 2. Optional live Cashfree UPI Verification API if merchant keys are configured
  const cfId = process.env.CASHFREE_CLIENT_ID;
  const cfSecret = process.env.CASHFREE_CLIENT_SECRET;
  if (cfId && cfSecret) {
    try {
      const baseUrl = process.env.CASHFREE_ENV === "sandbox"
        ? "https://sandbox.cashfree.com"
        : "https://api.cashfree.com";
      const res = await fetch(`${baseUrl}/verification/upi?vpa=${encodeURIComponent(vpa)}`, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
        headers: {
          "x-client-id": cfId,
          "x-client-secret": cfSecret,
          "x-api-version": "2023-08-01",
        },
      });
      if (res.ok) {
        const data = await res.json();
        return {
          provider: "Cashfree NPCI VPA",
          valid: data.valid === true || data.status === "VALID",
          accountName: data.name_at_bank || null,
        };
      }
    } catch {}
  }

  return null;
}

async function verifyUpiDetails(rawVpa, currentUser = null) {
  const vpa = String(rawVpa || "").trim().toLowerCase();
  if (!vpa || !isUpiId(vpa)) {
    return {
      validFormat: false,
      vpa,
      error: "Invalid UPI ID format. Example: name@okaxis or 9876543210@ybl",
    };
  }

  const [prefix, handle] = vpa.split("@");
  const handleInfo = HANDLE_MAP[handle] || {
    app: handle.toUpperCase(),
    bank: `${handle.toUpperCase()} UPI Partner Bank`,
  };

  // 1. Check live external NPCI VPA API if configured
  const ext = await tryExternalVpaLookup(vpa);
  if (ext) {
    if (!ext.valid) {
      return {
        validFormat: true,
        verified: false,
        vpa,
        pspApp: handleInfo.app,
        bankName: handleInfo.bank,
        accountName: null,
        source: ext.provider,
        error: "UPI ID was rejected by NPCI VPA lookup.",
      };
    }
    return {
      validFormat: true,
      verified: true,
      vpa,
      pspApp: handleInfo.app,
      bankName: handleInfo.bank,
      accountName: ext.accountName,
      source: ext.provider,
    };
  }

  // 2. Check configured Merchant Settlement VPA
  if (vpa === String(config.payconfirm.vpa || "").toLowerCase()) {
    return {
      validFormat: true,
      verified: true,
      vpa,
      pspApp: handleInfo.app,
      bankName: `${config.settlementBank.bankName} (••••${config.settlementBank.accountLast4})`,
      accountName: config.settlementBank.beneficiaryName,
      source: "Verified Merchant Bank Record",
    };
  }

  // 3. Check previously paid transactions in SQLite for this VPA
  const paidMatch = db
    .prepare(
      `SELECT u.name FROM payments p
       JOIN users u ON u.id = p.user_id
       WHERE LOWER(p.payer_info) = ? AND p.status = 'paid'
       ORDER BY p.paid_at DESC LIMIT 1`
    )
    .get(vpa);
  if (paidMatch) {
    return {
      validFormat: true,
      verified: true,
      vpa,
      pspApp: handleInfo.app,
      bankName: handleInfo.bank,
      accountName: paidMatch.name,
      source: "Verified Previous Store Payment",
    };
  }

  // 4. Check if VPA matches logged-in user's mobile or email prefix
  if (currentUser) {
    const cleanMobile = String(currentUser.mobile || "").replace(/\D/g, "").slice(-10);
    const emailPrefix = String(currentUser.email || "").split("@")[0].toLowerCase();
    if ((cleanMobile && prefix === cleanMobile) || (emailPrefix && prefix === emailPrefix)) {
      return {
        validFormat: true,
        verified: false,
        vpa,
        pspApp: handleInfo.app,
        bankName: handleInfo.bank,
        accountName: `${currentUser.name} (Profile Match — Live NPCI lookup requires Razorpay/Cashfree VPA API)`,
        source: "Handle Directory + User Profile",
      };
    }
  }

  // 5. Valid format + authentic PSP/Bank mapping, without pretending an unverified stranger name
  return {
    validFormat: true,
    verified: false,
    vpa,
    pspApp: handleInfo.app,
    bankName: `${handleInfo.bank} (UPI PSP Handle)`,
    accountName: null,
    source: "NPCI Handle Directory (Add RAZORPAY_KEY_ID/SECRET or CASHFREE_CLIENT_ID/SECRET in .env for live holder name lookup)",
  };
}

module.exports = { verifyUpiDetails, HANDLE_MAP };
