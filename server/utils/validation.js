"use strict";
const { fail } = require("./http");

function isEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || "").trim());
}

function isMobile(v) {
  return /^[6-9]\d{9}$/.test(String(v || "").replace(/[\s\-+()]/g, "").slice(-10));
}

function isPinCode(v) {
  return /^[1-9][0-9]{5}$/.test(String(v || "").trim());
}

function isUpiId(v) {
  return /^[a-zA-Z0-9._\-]{2,64}@[a-zA-Z0-9.\-]{2,32}$/.test(String(v || "").trim());
}

function luhnCheck(numStr) {
  const digits = String(numStr || "").replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleIt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (doubleIt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doubleIt = !doubleIt;
  }
  return sum % 10 === 0;
}

function detectCardBrand(digits) {
  if (/^4/.test(digits)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  if (/^(60|65|81|82|508)/.test(digits)) return "RuPay";
  if (/^3[47]/.test(digits)) return "Amex";
  return "Card";
}

function validateAddress(body) {
  const fields = {
    customer_name: String(body.customer_name || body.customerName || "").trim(),
    mobile: String(body.mobile || "").replace(/\s+/g, "").trim(),
    email: String(body.email || "").trim().toLowerCase(),
    house_number: String(body.house_number || body.houseNumber || "").trim(),
    street: String(body.street || "").trim(),
    city: String(body.city || "").trim(),
    state: String(body.state || "").trim(),
    pin_code: String(body.pin_code || body.pinCode || "").trim(),
    landmark: String(body.landmark || "").trim(),
  };

  if (fields.customer_name.length < 2) throw fail(400, "Customer name must be at least 2 characters");
  if (!isMobile(fields.mobile)) throw fail(400, "Please enter a valid 10-digit Indian mobile number");
  if (!isEmail(fields.email)) throw fail(400, "Please enter a valid email address");
  if (!fields.house_number) throw fail(400, "House / Flat number is required");
  if (fields.street.length < 3) throw fail(400, "Street / Area is required");
  if (fields.city.length < 2) throw fail(400, "City is required");
  if (fields.state.length < 2) throw fail(400, "State is required");
  if (!isPinCode(fields.pin_code)) throw fail(400, "PIN Code must be a valid 6-digit Indian PIN code");

  return fields;
}

module.exports = {
  isEmail,
  isMobile,
  isPinCode,
  isUpiId,
  luhnCheck,
  detectCardBrand,
  validateAddress,
};
