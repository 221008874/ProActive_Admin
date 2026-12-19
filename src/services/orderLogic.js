// Pure order-status logic. Kept free of Firebase imports so it is testable.

export const ORDER_STATUSES = [
  "pending", "confirmed", "processing", "ready_for_shipment",
  "shipped", "delivered", "cancelled", "returned"
];

// Firestore rules cannot enforce this: they cannot read the order's previous
// status. It is enforced here, inside the transaction that writes the change
// (and again by the Store's admin route, which is the write authority).
export const ALLOWED_TRANSITIONS = {
  pending: ["confirmed", "cancelled"],
  // `shipped` directly from confirmed stays legal for orders already in flight.
  confirmed: ["processing", "shipped", "cancelled"],
  processing: ["ready_for_shipment", "shipped", "cancelled"],
  ready_for_shipment: ["shipped", "cancelled"],
  shipped: ["delivered", "returned"],
  delivered: ["returned"],
  cancelled: [],
  returned: []
};

// The progress line a customer sees; cancelled/returned are terminal
// alternatives outside it. Mirrors TRACK_TIMELINE in the Store.
export const FULFILLMENT_STEPS = [
  "pending", "confirmed", "processing", "ready_for_shipment", "shipped", "delivered"
];

export function canTransition(from, to) {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

export const PAYMENT_STATUSES = ["pending", "paid", "refunded"];

/** Trimmed, length-capped carrier/tracking input; empty becomes null. */
export function normalizeShipping(raw = {}) {
  const clean = (value) => {
    const text = String(value ?? "").trim().slice(0, 80);
    return text || null;
  };
  return { carrier: clean(raw.carrier), trackingNumber: clean(raw.trackingNumber) };
}

/**
 * The parcel state after a transition. Mirrors the Store's admin route; kept
 * pure so the panel's offline fallback and its tests share one rule.
 */
export function nextFulfillment(current = {}, nextStatus, shipping = {}, now = Date.now()) {
  const base = {
    status: "unfulfilled", carrier: null, trackingNumber: null,
    shippedAt: null, deliveredAt: null, ...current
  };
  if (nextStatus === "shipped") {
    return {
      ...base, status: "shipped",
      carrier: shipping.carrier ?? base.carrier,
      trackingNumber: shipping.trackingNumber ?? base.trackingNumber,
      shippedAt: base.shippedAt ?? now
    };
  }
  if (nextStatus === "delivered") return { ...base, status: "delivered", deliveredAt: base.deliveredAt ?? now };
  if (nextStatus === "returned") return { ...base, status: "returned" };
  if (nextStatus === "cancelled") return { ...base, status: "cancelled" };
  return base;
}

/** The money state after a transition (COD is collected on delivery). */
export function nextPayment(current = {}, nextStatus, explicitStatus, now = Date.now()) {
  const base = { method: "cod", status: "pending", paidAt: null, refundedAt: null, ...current };
  if (explicitStatus != null) {
    if (!PAYMENT_STATUSES.includes(explicitStatus)) throw new Error("BAD_PAYMENT_STATUS");
    // Same state twice is a no-op: a double tap must not rewrite timestamps.
    if (explicitStatus === base.status) return base;
    if (explicitStatus === "refunded") {
      if (base.status !== "paid") throw new Error("PAYMENT_NOT_PAID");
      return { ...base, status: "refunded", refundedAt: now };
    }
    if (explicitStatus === "paid") {
      if (base.status === "refunded") throw new Error("PAYMENT_ALREADY_REFUNDED");
      return { ...base, status: "paid", paidAt: base.paidAt ?? now };
    }
    if (base.status !== "pending") throw new Error("PAYMENT_ALREADY_SETTLED");
    return { ...base, status: "pending", paidAt: null };
  }
  // COD is collected on delivery only.
  if (nextStatus === "delivered" && base.status === "pending") {
    return { ...base, status: "paid", paidAt: now };
  }
  return base;
}

export function isTerminal(status) {
  return (ALLOWED_TRANSITIONS[status] ?? []).length === 0;
}

// Cancelling or returning must give stock and coupon usage back exactly once,
// so re-running is a no-op rather than a double credit.
export function isStockRestoringStatus(status) {
  return status === "cancelled" || status === "returned";
}

export function mapsUrlFor(address) {
  if (!address?.lat || !address?.lng) return null;
  return `https://maps.google.com/?q=${address.lat},${address.lng}`;
}

export function whatsappUrlFor(order, template = "") {
  const phone = String(order?.customer?.phone ?? "").replace(/[^\d]/g, "");
  if (!phone) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(template)}`;
}

export function whatsappTemplateFor(order) {
  const number = order?.orderNumber ?? order?.id ?? "";
  const name = order?.customer?.name ?? "";
  const total = order?.total ?? 0;
  return `Hi ${name}, your ProActive order ${number} is confirmed. Total to collect on delivery: ${total} EGP.`;
}