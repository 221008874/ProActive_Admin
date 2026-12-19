// Store -> admin contract.
//
// The fixtures are the documents the storefront's server writes (see
// ProActive_Store/server/_core/orderCore.js and the admin routes), fed through
// the panel's real readers. A rename on either side fails here rather than in a
// page that silently shows a blank cell.

import { describe, it, expect } from 'vitest'
import { toOrderView } from '../services/orderView'
import { normalizeCoupon, couponLabel, couponValue } from '../services/couponLogic'
import { computeDenorm } from '../services/productLogic'

// The exact shape /api/placeOrder writes (orderCore.placeOrderTransaction).
const STORE_ORDER = {
  orderNumber: 'PA-ABC123',
  status: 'pending',
  adminConfirmed: false,
  paymentMethod: 'cod',
  customer: { name: 'Jane Doe', phone: '01012345678', email: null },
  address: {
    governorateId: 'cairo', governorate: 'Cairo', street: '1 Main St',
    city: 'Cairo', building: null, notes: null, lat: null, lng: null
  },
  items: [{
    productId: 'p1', variantId: 'red_M', title: { ar: 'قميص', en: 'Shirt' },
    color: 'Red', size: 'M', unitPrice: 100, qty: 2, lineTotal: 200, image: null
  }],
  subtotal: 200,
  discount: 10,
  shippingCost: 60,
  total: 250,
  coupon: { code: 'SAVE10', type: 'fixed', value: 10 },
  statusHistory: [{ status: 'pending', at: 1, by: 'customer' }],
  createdAt: { seconds: 10 }
}

describe('the order view maps a store-written order', () => {
  const view = toOrderView({ id: 'o1', data: () => STORE_ORDER })

  it('resolves the nested customer and address', () => {
    expect(view.customerName).toBe('Jane Doe')
    expect(view.customerPhone).toBe('01012345678')
    expect(view.customerAddress).toBe('1 Main St, Cairo, Cairo')
    expect(view.governorate).toBe('Cairo')
  })

  it('keeps the stored total rather than re-summing lines', () => {
    expect(view.totalPrice).toBe(250)
    expect(view.totalItems).toBe(2)
    expect(view.orderId).toBe('PA-ABC123')
  })

  it('maps a server line to quantity and price', () => {
    expect(view.items[0]).toMatchObject({ quantity: 2, price: 100 })
    // The bilingual title is passed through; consumers resolve it with loc().
    expect(view.items[0].name).toEqual({ ar: 'قميص', en: 'Shirt' })
  })

  it('still renders the legacy flat order shape', () => {
    const legacy = toOrderView({
      id: 'o2',
      data: () => ({ customerName: 'Old', customerPhone: '011', totalPrice: 50, status: 'delivered', items: [{ name: 'Dress', quantity: 1, price: 50 }] })
    })
    expect(legacy).toMatchObject({ customerName: 'Old', totalPrice: 50 })
    expect(legacy.items[0]).toMatchObject({ name: 'Dress', quantity: 1, price: 50 })
  })
})

describe('the panel reads a store coupon document', () => {
  it('resolves the current shape', () => {
    expect(normalizeCoupon({ code: 'SAVE10', type: 'percent', value: 10 }))
      .toMatchObject({ type: 'percent', value: 10 })
  })

  it('resolves a legacy amount-only document as a fixed coupon', () => {
    expect(couponValue({ amount: 15 })).toBe(15)
    expect(normalizeCoupon({ code: 'OLD', amount: 15 }))
      .toMatchObject({ type: 'fixed', value: 15 })
    expect(couponLabel({ amount: 15 }, 'en')).toBe('15 EGP off')
  })
})

describe('the panel reads a store variant document', () => {
  it('computes the denormalised fields the storefront filters on', () => {
    const denorm = computeDenorm([
      { colorId: 'red', size: 'M', stock: 3, active: true },
      { colorId: 'red', size: 'L', stock: 0, active: true },
      { colorId: 'blue', size: 'M', stock: 2, active: false }
    ])
    expect(denorm.totalStock).toBe(3)          // inactive variants do not count
    expect(denorm.availableColors).toEqual(['red'])
    expect(denorm.availableSizes).toEqual(['M'])
  })
})
