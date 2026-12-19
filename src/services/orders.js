// Order status lifecycle for the admin panel.
//
// The order's own `status` field is now the single source of truth -
// `confirmedPayments_egp` is legacy and is no longer written.

import { doc, collection, getDoc, getDocs, query, where, orderBy, runTransaction, arrayUnion, increment, writeBatch } from "firebase/firestore";
import { db, auth } from "../services/firebase";
import { commitCatalogBatch, scheduleCatalogRebuild } from "./catalogDirty";
import { stageAudit } from "./audit";
import { canTransition, nextFulfillment, nextPayment, normalizeShipping } from "./orderLogic";
import { computeDenorm } from "./productLogic";
import { serverTimestamp } from "firebase/firestore";
import { storeApi } from "./storeApi";

const actor = () => auth?.currentUser?.email ?? "admin";

/**
 * Is a direct browser write allowed?
 *
 * The Store API is the single write authority for orders: its admin route
 * writes stock movements, the audit log and the notification outbox inside the
 * same transaction. The local transaction below cannot do all of that, so it is
 * an explicit opt-in for a deployment without the API - never a silent
 * fallback. Without either, the action fails loudly instead of half-working.
 */
export function directOrderWritesAllowed() {
  return import.meta.env.VITE_ALLOW_DIRECT_ORDER_WRITES === "true";
}

function requireOrderWritePath() {
  if (storeApi.isConfigured()) return "api";
  if (directOrderWritesAllowed()) return "direct";
  const err = new Error("Order changes need the Store API. Set VITE_STORE_API_BASE.");
  err.code = "ORDER_API_NOT_CONFIGURED";
  throw err;
}

export async function setStatus(orderId, status, extra = {}) {
  if (requireOrderWritePath() === "api") {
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
    // Same separation as the Store's route, so the offline fallback cannot
    // leave payment/fulfillment disagreeing with the status.
    const payment = nextPayment(order.payment ?? { method: order.paymentMethod ?? "cod" }, status, extra.paymentStatus, now);
    const fulfillment = nextFulfillment(order.fulfillment ?? {}, status, shipping, now);

    tx.update(ref, {
      status,
      adminConfirmed: status !== "pending",
      fulfillment,
      payment,
      updatedAt: now,
      statusHistory: arrayUnion({ status, at: now, by: actor() })
    });

    // Parity with the server route where a client transaction can have it:
    // the audit entry and, for shipped/delivered, the notification outbox row
    // land atomically with the status change.
    stageAudit(tx, {
      action: "order_status",
      target: orderId,
      before: { status: current },
      after: { status }
    });

    const notifyType = status === "shipped"
      ? "order_shipped"
      : status === "delivered" ? "order_delivered" : null;
    if (notifyType) {
      tx.set(doc(collection(db, "outbox")), {
        type: notifyType,
        status: "pending",
        attempts: 0,
        at: now,
        expireAt: new Date(now + 30 * 24 * 60 * 60 * 1000),
        payload: {
          orderId,
          orderNumber: order.orderNumber ?? orderId,
          status,
          carrier: fulfillment.carrier,
          trackingNumber: fulfillment.trackingNumber,
          phone: order.customer?.phone ?? order.customerPhone ?? null
        }
      });
    }
  });

  return { ok: true, fallback: true };
}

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

// Cancel / return puts stock and coupon usage back. Idempotent: running it
// twice must not double-credit the stock.
export async function cancelOrder(orderId, newStatus = "cancelled") {
  // Same single-write-path rule as setStatus. A return sends an explicit
  // per-item decision (all lines restocked by default); a cancel restocks
  // everything.
  if (requireOrderWritePath() === "api") {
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

  // Collected inside the transaction so the denormalisation repair below does
  // not need a second read of the order.
  let restocked = [];

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error("NOT_FOUND");
      err.code = "NOT_FOUND";
      throw err;
    }

    const order = snap.data();
    if (["cancelled", "returned"].includes(order.status)) {
      restocked = [];
      return;
    }

    const now = Date.now();
    const reason = newStatus === "cancelled" ? "cancel" : "return";
    const by = auth?.currentUser?.uid ?? "admin";

    // Only lines that can actually be restocked: legacy orders have no
    // variantId, and a zero/undefined qty would corrupt the increment.
    restocked = (order.items ?? []).filter((i) => i.variantId && Number(i.qty ?? 0) > 0);

    for (const item of restocked) {
      tx.update(doc(db, "products_egp", item.productId, "variants", item.variantId), {
        stock: increment(item.qty)
      });
      tx.update(doc(db, "products_egp", item.productId), {
        totalStock: increment(item.qty),
        soldCount: increment(-item.qty)
      });
      // The movement row the Store's admin route would have written, so the
      // Ops trail explains the stock change on either path.
      tx.set(doc(collection(db, "stock_movements")), {
        productId: item.productId,
        variantId: item.variantId,
        delta: item.qty,
        reason,
        orderId,
        by,
        at: now
      });
    }

    if (order.coupon?.code) {
      tx.update(doc(db, "egp_coupons", order.coupon.code), { usedCount: increment(-1) });
    }

    tx.update(ref, {
      status: newStatus,
      adminConfirmed: false,
      updatedAt: now,
      statusHistory: arrayUnion({ status: newStatus, at: now, by: actor() })
    });

    stageAudit(tx, {
      action: newStatus === "returned" ? "order_return" : "order_cancel",
      target: orderId,
      before: { status: order.status },
      after: { status: newStatus, restocked: restocked.length }
    });
  });

  // Restocking moved product stock, which the published snapshot cards carry.
  // The restock above does not touch products_egp.updatedAt, so the Store's
  // product-only partial patch cannot detect it either - publishing here is the
  // only thing that keeps the storefront's stock honest after a cancellation.
  //
  // This writes the DIRTY FLAG as well as asking for a rebuild: the restock
  // does not touch products_egp.updatedAt, so the Store's product-only partial
  // patch cannot detect it either - publishing here is the only thing that
  // keeps the storefront's stock honest after a cancellation.
  //
  // availableColors / availableSizes are recomputed for the same reason: a
  // restocked variant must return to the colour swatch and size pill the
  // storefront filters on. The reads are outside the transaction (a transaction
  // cannot query), which is the same trade-off setVariantStock makes. The list
  // of restocked lines is captured inside the transaction above, so no second
  // read of the order is needed.
  const productIds = [...new Set(restocked.map((i) => i.productId))];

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