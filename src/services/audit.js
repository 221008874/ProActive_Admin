// Audit entries for the panel's DIRECT Firestore writes.
//
// The Store's server routes write admin_logs for orders, stock, imports,
// documents and homepage publishes. Everything else the owner changes is
// written straight from this app (products, coupons, categories, settings,
// size guides, blocklist), so without this helper those changes leave no
// trace at all - the Ops page would show a partial history that looks complete.
//
// The entry is staged on the SAME batch/transaction as the change: a follow-up
// write can be lost to a closed tab, and an audit trail with holes is worse than
// none because it reads as authoritative. The document shape matches the
// server's (who/whoEmail/action/target/before/after/at) plus `source`, so the
// existing Ops table renders both without special-casing.

import { collection, doc } from 'firebase/firestore'
import { auth, db } from './firebase'

/** Who is making the change, in the same shape the server writes. */
export function auditActor() {
  const user = auth?.currentUser
  return { who: user?.uid ?? 'admin', whoEmail: user?.email ?? null }
}

/**
 * Stage one admin_logs entry on a WriteBatch or Transaction.
 *
 * @param {{set: Function}} writer  the batch/transaction committing the change
 * @param {{action: string, target: string, before?: any, after?: any}} entry
 * @returns the staged document reference (its id is generated locally)
 */
export function stageAudit(writer, { action, target, before = null, after = null }) {
  const ref = doc(collection(db, 'admin_logs'))
  writer.set(ref, {
    ...auditActor(),
    action,
    target,
    before,
    after,
    at: Date.now(),
    source: 'admin-app'
  })
  return ref
}
