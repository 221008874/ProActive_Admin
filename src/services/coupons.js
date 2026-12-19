// Coupon writes for the admin panel.
//
 // Coupon documents are keyed by the uppercased code, so redemption is a plain
 // getDoc instead of a query, and two people cannot generate the same code.

import { doc, collection, writeBatch, serverTimestamp, getDocs, query, orderBy } from "firebase/firestore";
import { db } from "../services/firebase";
import { randomCode, normalizeCode, validateCoupon, normalizeCoupon } from "./couponLogic";
import { stageAudit } from "./audit";

export { randomCode, normalizeCode, validateCoupon, normalizeCoupon, couponLabel, MAX_PER_BATCH } from "./couponLogic";

// NOTE: coupon documents are deliberately NOT part of the storefront catalog
// snapshot (see Store server/_core/catalogCore.js collectCatalogData), so
// coupon writes must not set egp_settings/catalog.dirty -- that would only
// trigger a rebuild which cannot publish the change.

// Returns the generated codes so the caller can feed them into the existing QR
// + A4 PDF sheet export.
export async function bulkGenerate({ count, prefix = "PA", type, value, minOrder = 0, maxUses = 1, expiresAt = null }) {
  const { errors, isValid } = validateCoupon({ count, type, value, minOrder, maxUses, expiresAt });
  if (!isValid) {
    const err = new Error("Invalid coupon");
    err.code = "VALIDATION";
    err.errors = errors;
    throw err;
  }

  const batch = writeBatch(db);
  const codes = [];

  for (let i = 0; i < count; i++) {
    const code = normalizeCode(`${prefix}-${randomCode(6)}`);
    codes.push(code);
    batch.set(doc(db, "egp_coupons", code), {
      code,
      type,
      value: Number(value),
      minOrder: Number(minOrder) || 0,
      maxUses: maxUses === null || maxUses === "" ? null : Number(maxUses),
      usedCount: 0,
      expiresAt: expiresAt ?? null,
      active: true,
      createdAt: serverTimestamp()
    });
  }

  stageAudit(batch, {
    action: "coupon_generate",
    target: `${prefix}-* (${count})`,
    after: { count, type, value: Number(value), minOrder: Number(minOrder) || 0 }
  })
  await batch.commit();
  return codes;
}

export async function setCouponActive(code, active) {
  const id = normalizeCode(code);
  const batch = writeBatch(db);
  batch.update(doc(db, "egp_coupons", id), { active });
  stageAudit(batch, { action: active ? "coupon_activate" : "coupon_deactivate", target: id });
  await batch.commit();
}

export async function updateCoupon(code, changes) {
  const ref = doc(db, "egp_coupons", normalizeCode(code));
  const patch = { ...changes };
  if (patch.value !== undefined) patch.value = Number(patch.value);
  if (patch.maxUses !== undefined && (patch.maxUses === "" || patch.maxUses === null)) {
    patch.maxUses = null;
  }
  const batch = writeBatch(db);
  batch.update(ref, patch);
  stageAudit(batch, { action: "coupon_update", target: ref.id, after: patch });
  await batch.commit();
}

export async function deleteCoupon(code) {
  const id = normalizeCode(code);
  const batch = writeBatch(db);
  batch.delete(doc(db, "egp_coupons", id));
  stageAudit(batch, { action: "coupon_delete", target: id });
  await batch.commit();
}

export async function fetchCoupons() {
  const snap = await getDocs(query(collection(db, "egp_coupons"), orderBy("createdAt", "desc")));
  // normalizeCoupon resolves a legacy `amount`-only document to a value + type
  // so the table, the edit dialog and the printed sheet show what the shop
  // will actually charge.
  return snap.docs.map((d) => normalizeCoupon({ id: d.id, ...d.data() }));
}