// Order status lifecycle for the admin panel.
//
// The order's own `status` field is now the single source of truth -
// `confirmedPayments_egp` is legacy and is no longer written.

import { doc, collection, getDoc, getDocs, query, where, orderBy, runTransaction, arrayUnion, increment, writeBatch } from "firebase/firestore";
import { db, auth } from "../services/firebase";
import { commitCatalogBatch, scheduleCatalogRebuild } from "./catalogDirty";
import { canTransition, nextFulfillment, nextPayment, normalizeShipping } from "./orderLogic";
import { computeDenorm } from "./productLogic";
import { serverTimestamp } from "firebase/firestore";
import { storeApi } from "./storeApi";

export {
  ORDER_STATUSES,
  ALLOWED_TRANSITIONS,
  canTransition,
  isTerminal,
  isStockRestoringStatus,
  mapsUrlFor,
  whatsappUrlFor,
  whatsappTemplateFor
} from "./orderLogic";

const actor = () => auth?.currentUser?.email ?? "admin";

export async function setStatus(orderId, status, extra = {}) {
  // With the Store API configured, every order mutation goes through its admin
  // route: that is the path that writes stock_movements and admin_logs in the
  // same transaction. The local transaction below is the fallback for a
  // deployment without VITE_STORE_API_BASE.
  if (storeApi.isConfigured()) {
    // `shipping` and `paymentStatus` are validated server-side; the panel only
    // supplies them.
    return storeApi.postJson("/admin/order/status", { orderId, status, ...extra });
  }

  const ref = doc(db, "orders_egp", orderId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error("NOT_FOUND");
      err.code = "NOT_FOUND";
      throw err;
    }

    const order = snap.data();
    const current = order.status ?? "pending";
    if (!canTransition(current, status)) {
      const err = new Error(`BAD_TRANSITION:${current}->${status}`);
      err.code = "BAD_TRANSITION";
      throw err;
    }

    const now = Date.now();
    const shipping = normalizeShipping(extra.shipping ?? {});
    tx.update(ref, {
      status,
      adminConfirmed: status !== "pending",
      // Same separation as the Store's route, so the offline fallback cannot
      // leave payment/fulfillment disagreeing with the status.
      fulfillment: nextFulfillment(order.fulfillment ?? {}, status, shipping, now),
      payment: nextPayment(order.payment ?? { method: order.paymentMethod ?? "cod" }, status, extra.paymentStatus, now),
      updatedAt: now,
      statusHistory: arrayUnion({ status, at: now, by: actor() })
    });
  });

  // Told to the caller so the panel can say the notification/audit steps did
  // not run: this path writes the shared database directly, but it cannot
  // queue the owner's webhook or the stock-movement log the server route owns.
  return { ok: true, fallback: true };
}

// Cancel / return puts stock and coupon usage back. Idempotent: running it
// twice must not double-credit the stock.
export async function cancelOrder(orderId, newStatus = "cancelled") {
  // Same single-write-path rule as setStatus. A return sends an explicit
  // per-item decision (all lines restocked by default); a cancel restocks
  // everything.
  if (storeApi.isConfigured()) {
    const snap = await getDoc(doc(db, "orders_egp", orderId));
    const items = snap.exists() ? snap.data().items ?? [] : [];
    return storeApi.postJson("/admin/order/status", {
      orderId,
      status: newStatus,
      ...(newStatus === "returned"
        ? {
            restockItems: items.map((i) => ({
              productId: i.productId,
              variantId: i.variantId,
              restock: true
            }))
          }
        : { restock: true })
    });
  }

  const ref = doc(db, "orders_egp", orderId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error("NOT_FOUND");
      err.code = "NOT_FOUND";
      throw err;
    }

    const order = snap.data();
    if (["cancelled", "returned"].includes(order.status)) return;

    for (const item of order.items ?? []) {
      // Legacy orders have no variantId; their stock was never per-variant.
      if (!item.variantId) continue;

      tx.update(doc(db, "products_egp", item.productId, "variants", item.variantId), {
        stock: increment(item.qty)
      });
      tx.update(doc(db, "products_egp", item.productId), {
        totalStock: increment(item.qty),
        soldCount: increment(-(item.qty ?? 0))
      });
    }

    if (order.coupon?.code) {
      tx.update(doc(db, "egp_coupons", order.coupon.code), { usedCount: increment(-1) });
    }

    tx.update(ref, {
      status: newStatus,
      adminConfirmed: false,
      statusHistory: arrayUnion({ status: newStatus, at: Date.now(), by: actor() })
    });
  });

  // Restocking moved product stock, which the published snapshot cards carry.
  // The restock above does not touch products_egp.updatedAt, so the Store's
  // product-only partial patch cannot detect it either - publishing here is the
  // only thing that keeps the storefront's stock honest after a cancellation.
  //
  // This writes the DIRTY FLAG as well as asking for a rebuild. Without it, a
  // cancellation whose store API is not configured (VITE_STORE_API_BASE unset,
  // which is the default) left the flag clear: nothing told the Store the
  // catalogue had changed, so the restocked stock only reached the shop on the
  // next full build - and the button/API path was never told either.
  //
  // availableColors / availableSizes are recomputed for the same reason: a
  // restocked variant must return to the colour swatch and size pill the
  // storefront filters on. The reads are outside the transaction (a transaction
  // cannot query), which is the same trade-off setVariantStock makes.
  // Re-read the order (the transaction is closed) to learn which products were
  // restocked, then rewrite their denormalised fields. The reads are outside the
  // transaction because a Firestore transaction cannot run a query - the same
  // trade-off setVariantStock makes.
  const restockedSnap = await getDoc(ref);
  const items = restockedSnap.exists() ? restockedSnap.data().items ?? [] : [];
  const productIds = [...new Set(items.filter((i) => i.variantId).map((i) => i.productId))];

  const batch = writeBatch(db);
  for (const productId of productIds) {
    const variantsSnap = await getDocs(collection(db, "products_egp", productId, "variants"));
    const denorm = computeDenorm(variantsSnap.docs.map((d) => ({ ...d.data(), id: d.id })));
    batch.set(doc(db, "products_egp", productId), {
      totalStock: denorm.totalStock,
      availableColors: denorm.availableColors,
      availableSizes: denorm.availableSizes,
      updatedAt: serverTimestamp()
    }, { merge: true });
  }
  await commitCatalogBatch(batch);

  scheduleCatalogRebuild();
  return { ok: true, fallback: true };
}

/**
 * Orders with one status, newest first. `status` accepts an array so the
 * "cancelled and returned" tab can be one read rather than two.
 */
export async function fetchOrdersByStatus(status) {
  const where_ = Array.isArray(status) ? where("status", "in", status) : where("status", "==", status);
  const snap = await getDocs(
    query(collection(db, "orders_egp"), where_, orderBy("createdAt", "desc"))
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Every order, newest first. Used for the status-tab counts, so a count can
 * never disagree with the rows behind it: both come from the same read.
 */
export async function fetchOrders() {
  const snap = await getDocs(query(collection(db, "orders_egp"), orderBy("createdAt", "desc")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Replaces the old pendingOrders filter, which keyed off status + adminConfirmed.
export async function fetchPendingOrders() {
  const snap = await getDocs(
    query(
      collection(db, "orders_egp"),
      where("status", "==", "pending"),
      orderBy("createdAt", "desc")
    )
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}