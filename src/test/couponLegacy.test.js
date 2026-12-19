import { describe, it, expect } from 'vitest'
import { couponValue, normalizeCoupon, couponLabel } from '../services/couponLogic.js'

// Legacy coupon documents were written as { amount: 10 } with no `type`. The
// storefront still accepts them, so the panel must show the same worth it will
// charge - reading only `value` showed "0 EGP off".

describe('legacy coupon documents', () => {
  it('reads the old flat amount when there is no value', () => {
    expect(couponValue({ amount: 10 })).toBe(10)
  })

  it('prefers value when both exist', () => {
    expect(couponValue({ value: 25, amount: 10 })).toBe(25)
  })

  it('treats a missing type as fixed and resolves the amount', () => {
    expect(normalizeCoupon({ id: 'A', amount: 10 }))
      .toMatchObject({ id: 'A', type: 'fixed', value: 10 })
  })

  it('keeps a percent coupon percent', () => {
    expect(normalizeCoupon({ type: 'percent', value: 15 }))
      .toMatchObject({ type: 'percent', value: 15 })
  })

  it('labels a legacy coupon with its real worth', () => {
    expect(couponLabel({ amount: 10 }, 'en')).toBe('10 EGP off')
    expect(couponLabel({ amount: 10 }, 'ar')).toBe('خصم 10 EGP')
  })

  it('handles junk without throwing', () => {
    expect(couponValue({ value: 'abc' })).toBe(0)
    expect(couponValue(null)).toBe(0)
    expect(normalizeCoupon(null)).toBe(null)
  })
})
