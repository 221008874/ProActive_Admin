// Shipping lifecycle: the new intermediate states, and the separation of the
// parcel state from the money state.

import { describe, it, expect } from 'vitest'
import {
  ORDER_STATUSES, ALLOWED_TRANSITIONS, canTransition, FULFILLMENT_STEPS,
  normalizeShipping, nextFulfillment, nextPayment
} from '../services/orderLogic'
import { orderStatusLabel, orderActionLabel } from '../services/orderLabels'

const t = (key) => key

describe('lifecycle states', () => {
  it('adds the fulfillment steps and keeps one transition key per status', () => {
    for (const status of ['processing', 'ready_for_shipment']) expect(ORDER_STATUSES).toContain(status)
    expect(Object.keys(ALLOWED_TRANSITIONS).sort()).toEqual([...ORDER_STATUSES].sort())
    expect(FULFILLMENT_STEPS).toEqual([
      'pending', 'confirmed', 'processing', 'ready_for_shipment', 'shipped', 'delivered'
    ])
  })

  it('allows the new path and keeps the direct legacy path', () => {
    expect(canTransition('confirmed', 'processing')).toBe(true)
    expect(canTransition('processing', 'ready_for_shipment')).toBe(true)
    expect(canTransition('ready_for_shipment', 'shipped')).toBe(true)
    // Orders already in flight still move straight to shipped.
    expect(canTransition('confirmed', 'shipped')).toBe(true)
    expect(canTransition('ready_for_shipment', 'delivered')).toBe(false)
    expect(canTransition('delivered', 'shipped')).toBe(false)
  })
})

describe('nextFulfillment', () => {
  it('records carrier and tracking on shipment and keeps them afterwards', () => {
    const shipped = nextFulfillment({}, 'shipped', { carrier: 'Bosta', trackingNumber: 'T1' }, 100)
    expect(shipped).toMatchObject({
      status: 'shipped', carrier: 'Bosta', trackingNumber: 'T1', shippedAt: 100
    })

    const delivered = nextFulfillment(shipped, 'delivered', {}, 200)
    expect(delivered).toMatchObject({
      status: 'delivered', carrier: 'Bosta', trackingNumber: 'T1', deliveredAt: 200
    })
  })

  it('marks a return without inventing a new shipment', () => {
    const returned = nextFulfillment({ status: 'delivered', shippedAt: 100 }, 'returned', {}, 300)
    expect(returned.status).toBe('returned')
    expect(returned.shippedAt).toBe(100)
  })
})

describe('nextPayment', () => {
  it('collects cash on delivery', () => {
    expect(nextPayment({ status: 'pending' }, 'delivered', undefined, 50))
      .toMatchObject({ status: 'paid', paidAt: 50 })
  })

  it('does not collect money on other transitions', () => {
    expect(nextPayment({ status: 'pending' }, 'shipped', undefined, 50).status).toBe('pending')
  })

  it('refuses a refund before the money was collected', () => {
    expect(() => nextPayment({ status: 'pending' }, 'confirmed', 'refunded', 50))
      .toThrow('PAYMENT_NOT_PAID')
  })

  it('refunds a paid order', () => {
    expect(nextPayment({ status: 'paid', paidAt: 10 }, 'returned', 'refunded', 60))
      .toMatchObject({ status: 'refunded', paidAt: 10, refundedAt: 60 })
  })

  it('rejects an unknown payment status', () => {
    expect(() => nextPayment({}, 'confirmed', 'charged', 1)).toThrow('BAD_PAYMENT_STATUS')
  })

  it('cannot un-refund or un-collect a settled payment', () => {
    const refunded = { status: 'refunded', paidAt: 10, refundedAt: 20 }
    expect(() => nextPayment(refunded, 'returned', 'paid', 30)).toThrow('PAYMENT_ALREADY_REFUNDED')
    expect(() => nextPayment({ status: 'paid', paidAt: 10 }, 'confirmed', 'pending', 30))
      .toThrow('PAYMENT_ALREADY_SETTLED')
  })

  it('is idempotent for the same payment state, without rewriting timestamps', () => {
    const paid = { method: 'cod', status: 'paid', paidAt: 10, refundedAt: null }
    expect(nextPayment(paid, 'confirmed', 'paid', 99)).toEqual(paid)

    // A repeated refund is a no-op: no second refund, no new timestamp.
    const refunded = { method: 'cod', status: 'refunded', paidAt: 10, refundedAt: 20 }
    expect(nextPayment(refunded, 'returned', 'refunded', 99)).toEqual(refunded)
  })
})

describe('normalizeShipping', () => {
  it('trims, caps and turns blanks into null', () => {
    expect(normalizeShipping({ carrier: '  Bosta ', trackingNumber: '   ' }))
      .toEqual({ carrier: 'Bosta', trackingNumber: null })
    expect(normalizeShipping({ carrier: 'x'.repeat(200) }).carrier).toHaveLength(80)
    expect(normalizeShipping()).toEqual({ carrier: null, trackingNumber: null })
  })
})

describe('labels', () => {
  it('has a translation key for every status', () => {
    for (const status of ORDER_STATUSES) {
      expect(orderStatusLabel(t, status), status).not.toBe(status)
    }
    // An unknown status degrades to the raw token rather than an empty pill.
    expect(orderStatusLabel(t, 'weird')).toBe('weird')
  })

  it('has a translation key for every offered action', () => {
    for (const action of ['confirm', 'process', 'ready', 'ship', 'deliver', 'return', 'cancel']) {
      expect(orderActionLabel(t, action), action).not.toBe(action)
    }
  })
})
