// Reads for the ops viewer: the server-owned collections the Store's API
// writes with the Admin SDK. The panel only reads them (rate limits can be
// cleared), so this is where an owner sees what the backend actually did:
// queued notifications, rate-limit counters, audit logs and stock movements.

import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query
} from "firebase/firestore";
import { db } from "./firebase";

const toRows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

export async function fetchOutbox(max = 25) {
  return toRows(await getDocs(query(collection(db, "outbox"), orderBy("at", "desc"), limit(max))));
}

export async function fetchRateLimits() {
  return toRows(await getDocs(collection(db, "rate_limits")));
}

/** Removing a counter lifts a false-positive limit; it is rebuilt on the next order. */
export async function clearRateLimit(id) {
  await deleteDoc(doc(db, "rate_limits", id));
}

export async function fetchRecentCustomers(max = 20) {
  return toRows(await getDocs(query(collection(db, "recent_customers"), orderBy("at", "desc"), limit(max))));
}

export async function fetchAdminLogs(max = 25) {
  return toRows(await getDocs(query(collection(db, "admin_logs"), orderBy("at", "desc"), limit(max))));
}

export async function fetchStockMovements(max = 25) {
  return toRows(await getDocs(query(collection(db, "stock_movements"), orderBy("at", "desc"), limit(max))));
}

/** The dirty flag and the published snapshot's own metadata, side by side. */
export async function fetchSnapshotStatus() {
  const [flagSnap, metaSnap] = await Promise.all([
    getDoc(doc(db, "egp_settings", "catalog")),
    getDoc(doc(db, "catalog_snapshots", "meta"))
  ]);
  return {
    flag: flagSnap.exists() ? flagSnap.data() : {},
    meta: metaSnap.exists() ? metaSnap.data() : {}
  };
}
