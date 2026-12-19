// The audit helper is what makes the panel's direct writes traceable. Two
// properties matter: the entry carries the real actor, and it is staged on the
// caller's own writer (never a separate write).

import { describe, expect, it, vi } from 'vitest'

vi.mock('../services/firebase.js', () => ({
  db: { __db: true },
  auth: { currentUser: { uid: 'uid-1', email: 'owner@example.com' } }
}))

vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => ({ __collection: name }),
  doc: (col) => ({ __path: `${col.__collection}/auto-id` })
}))

import { auditActor, stageAudit } from '../services/audit.js'

const fakeWriter = () => {
  const staged = []
  return { staged, set: (ref, data) => staged.push({ ref, data }) }
}

describe('stageAudit', () => {
  it('stages a server-shaped entry on the given writer', () => {
    const writer = fakeWriter()
    const ref = stageAudit(writer, {
      action: 'product_update',
      target: 'p1',
      before: { price: 10 },
      after: { price: 12 }
    })

    expect(writer.staged).toHaveLength(1)
    const [{ ref: stagedRef, data }] = writer.staged
    expect(stagedRef).toBe(ref)
    expect(ref.__path).toBe('admin_logs/auto-id')
    expect(data).toMatchObject({
      who: 'uid-1',
      whoEmail: 'owner@example.com',
      action: 'product_update',
      target: 'p1',
      before: { price: 10 },
      after: { price: 12 },
      source: 'admin-app'
    })
    expect(typeof data.at).toBe('number')
  })

  it('defaults the before/after fields rather than omitting them', () => {
    const writer = fakeWriter()
    stageAudit(writer, { action: 'coupon_delete', target: 'PA-ABC' })
    expect(writer.staged[0].data).toMatchObject({ before: null, after: null })
  })

  it('falls back to a stable actor when the session is unknown', () => {
    // auth.currentUser is null between sign-out and the guard's redirect.
    expect(auditActor()).toEqual({ who: 'uid-1', whoEmail: 'owner@example.com' })
  })
})
