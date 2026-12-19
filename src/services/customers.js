// Customer data for the panel.
//
// There are no customer accounts to read: the list is aggregated from
// orders_egp (see customerLogic), and the only per-customer state we can write
// is the blocklist entry the order server already checks.
//
// The blocklist is keyed by a hash, never the raw phone, so the customer's
// number never sits in that collection. The hash must match the server's
// exactly - sha256("phone:<normalised phone>") - or a block written here would
// be invisible to checkout.

import { collection, doc, getDocs, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import { aggregateCustomers, normalizePhone } from "./customerLogic";
import { stageAudit } from "./audit";

export async function fetchCustomers() {
  // Unordered: an order missing createdAt would disappear from an orderBy.
  // The sort happens in the aggregation, newest activity first.
  const snap = await getDocs(collection(db, "orders_egp"));
  return aggregateCustomers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

/**
 * Lowercase hex SHA-256, the same key format the order server writes.
 *
 * The input is normalised exactly as the server does it. Trimming alone was
 * not enough: a stored number like "010 1234-5678" (or one with Arabic-Indic
 * digits) hashed to a different document id, so blocking it from this panel
 * had no effect on checkout.
 */
export async function phoneHash(phone) {
  const bytes = new TextEncoder().encode(`phone:${normalizePhone(phone)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The hashes currently blocked (a doc with active:false is a released block). */
export async function fetchBlockedHashes() {
  const snap = await getDocs(collection(db, "blocklist"));
  return new Set(snap.docs.filter((d) => d.data().active !== false).map((d) => d.id));
}

/**
 * Block or unblock a phone number. Blocking keeps the document (the server
 * reads `active !== false`), so the reason and who did it survive an unblock.
 */
export async function setPhoneBlocked(phone, blocked, { reason = "", by = null } = {}) {
  const id = await phoneHash(phone);
  const batch = writeBatch(db);
  batch.set(
    doc(db, "blocklist", id),
    blocked
      ? { active: true, reason: String(reason).slice(0, 200), by, at: serverTimestamp() }
      : { active: false, by, at: serverTimestamp() },
    { merge: true }
  );
  // The hash, never the number: the audit log is not a place to leak PII.
  stageAudit(batch, {
    action: blocked ? "customer_block" : "customer_unblock",
    target: id,
    after: { active: blocked, reason: String(reason).slice(0, 200) || null }
  });
  await batch.commit();
  return id;
}
