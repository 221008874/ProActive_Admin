// Pure customer aggregation. Kept free of Firebase imports so it is testable.
//
// The store has no customer accounts: a customer IS the phone number on their
// orders, so the panel's customer list is derived from orders_egp. One person
// with two phone spellings is two rows - the phone is the identity, exactly as
// the anti-abuse layer treats it.

// Arabic-Indic -> Western digits, the same fold the order server does.
const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩']

/**
 * One phone representation, mirroring the Store's normalizePhone
 * (server/_core/orderCore.js): digits only, Arabic-Indic folded, no spaces,
 * dashes or parentheses.
 *
 * This must stay identical to the server's rule. The blocklist is keyed by
 * sha256("phone:<normalised>"), so a different normalisation here produces a
 * different key and a block that silently never applies at checkout.
 */
export function normalizePhone(raw) {
  const folded = String(raw ?? '').replace(/[٠-٩]/g, (ch) => ARABIC_INDIC.indexOf(ch))
  return folded.replace(/[\s\-()]/g, '')
}

/** A Firestore Timestamp, a Date, an ISO string or millis -> millis. */
export function toMillis(value) {
  if (!value) return 0;
  if (typeof value === "number") return value;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value.seconds != null) return Number(value.seconds) * 1000;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Cancelled and returned orders do not count toward what a customer spent. */
export function isCountedOrder(order) {
  return !["cancelled", "returned"].includes(order?.status);
}

/**
 * One row per phone number: order count, spend (excluding cancelled/returned),
 * the latest order's name and governorate, and when that order was.
 */
export function aggregateCustomers(orders = []) {
  const byPhone = new Map();

  for (const order of orders) {
    const phone = String(order?.customer?.phone ?? order?.customerPhone ?? "").trim();
    // An order without a phone cannot be attributed to a customer row.
    if (!phone) continue;

    const at = toMillis(order?.createdAt);
    const current = byPhone.get(phone) ?? {
      phone,
      name: "",
      governorate: "",
      orders: 0,
      countedOrders: 0,
      spend: 0,
      lastOrderAt: 0,
      lastOrderId: null
    };

    current.orders += 1;
    if (isCountedOrder(order)) {
      current.countedOrders += 1;
      current.spend += Number(order?.total ?? order?.totalPrice ?? 0) || 0;
    }

    // The newest order owns the display fields: a customer who moved or
    // corrected their name should read as their latest self.
    if (at >= current.lastOrderAt) {
      current.lastOrderAt = at;
      current.lastOrderId = order?.id ?? null;
      current.name = String(order?.customer?.name ?? order?.customerName ?? current.name ?? "");
      current.governorate = String(
        order?.address?.governorate ?? order?.governorate ?? current.governorate ?? ""
      );
    }

    byPhone.set(phone, current);
  }

  return [...byPhone.values()].sort((a, b) => b.lastOrderAt - a.lastOrderAt);
}
