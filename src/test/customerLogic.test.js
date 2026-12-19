import { describe, it, expect } from 'vitest'
import { aggregateCustomers, isCountedOrder, normalizePhone, toMillis } from '../services/customerLogic.js'

// The panel's customer list is derived from orders: there are no customer
// accounts. These are the rules that make a derived row trustworthy.

const order = (id, phone, total, { status = 'pending', createdAt = 0, name = '', gov = '' } = {}) => ({
  id,
  status,
  total,
  createdAt,
  customer: { phone, name },
  address: { governorate: gov }
})

describe('toMillis', () => {
  it('reads every timestamp shape the database holds', () => {
    expect(toMillis(1000)).toBe(1000)
    expect(toMillis({ toMillis: () => 2000 })).toBe(2000)
    expect(toMillis({ seconds: 3 })).toBe(3000)
    expect(toMillis('2026-01-01T00:00:00Z')).toBe(Date.parse('2026-01-01T00:00:00Z'))
    expect(toMillis(null)).toBe(0)
    expect(toMillis('not a date')).toBe(0)
  })
})

describe('isCountedOrder', () => {
  it('excludes cancelled and returned orders', () => {
    expect(isCountedOrder({ status: 'pending' })).toBe(true)
    expect(isCountedOrder({ status: 'delivered' })).toBe(true)
    expect(isCountedOrder({ status: 'cancelled' })).toBe(false)
    expect(isCountedOrder({ status: 'returned' })).toBe(false)
  })
})

describe('normalizePhone', () => {
  // The blocklist document id is sha256("phone:<normalised>"), written by this
  // panel and read by the order server. Any difference here makes a block
  // silently ineffective, so these vectors mirror the server's rule exactly.
  it('strips spaces, dashes and parentheses like the server', () => {
    expect(normalizePhone('010 1234-5678')).toBe('01012345678')
    expect(normalizePhone('(010) 1234 5678')).toBe('01012345678')
    expect(normalizePhone(' 01012345678 ')).toBe('01012345678')
  })

  it('folds Arabic-Indic digits to Western ones', () => {
    expect(normalizePhone('٠١٠١٢٣٤٥٦٧٨')).toBe('01012345678')
    expect(normalizePhone('010 ١٢٣٤ ٥٦٧٨')).toBe('01012345678')
  })

  it('is idempotent and tolerates empty input', () => {
    expect(normalizePhone(normalizePhone('010-1234-5678'))).toBe('01012345678')
    expect(normalizePhone(null)).toBe('')
    expect(normalizePhone(undefined)).toBe('')
  })
})

describe('aggregateCustomers', () => {
  it('groups orders by phone number', () => {
    const rows = aggregateCustomers([
      order('o1', '01000000001', 100),
      order('o2', '01000000001', 50),
      order('o3', '01000000002', 70)
    ])
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.phone === '01000000001')).toMatchObject({ orders: 2, spend: 150 })
  })

  it('does not count cancelled or returned orders as spend', () => {
    const [row] = aggregateCustomers([
      order('o1', '01000000001', 100, { status: 'delivered' }),
      order('o2', '01000000001', 500, { status: 'cancelled' }),
      order('o3', '01000000001', 300, { status: 'returned' })
    ])
    expect(row.orders).toBe(3)
    expect(row.countedOrders).toBe(1)
    expect(row.spend).toBe(100)
  })

  it('skips an order with no phone instead of inventing a customer', () => {
    expect(aggregateCustomers([order('o1', '', 100), order('o2', '01000000002', 10)]))
      .toHaveLength(1)
  })

  it('the newest order owns the displayed name and governorate', () => {
    const [row] = aggregateCustomers([
      order('old', '01000000001', 10, { createdAt: 1000, name: 'Old Name', gov: 'Cairo' }),
      order('new', '01000000001', 20, { createdAt: 5000, name: 'New Name', gov: 'Giza' })
    ])
    expect(row.name).toBe('New Name')
    expect(row.governorate).toBe('Giza')
    expect(row.lastOrderId).toBe('new')
    expect(row.lastOrderAt).toBe(5000)
  })

  it('sorts by the most recent activity', () => {
    const rows = aggregateCustomers([
      order('a', '01000000001', 10, { createdAt: 1000 }),
      order('b', '01000000002', 10, { createdAt: 9000 }),
      order('c', '01000000003', 10, { createdAt: 5000 })
    ])
    expect(rows.map((r) => r.phone)).toEqual(['01000000002', '01000000003', '01000000001'])
  })

  it('tolerates the legacy flat order shape', () => {
    const [row] = aggregateCustomers([
      { id: 'legacy', status: 'delivered', totalPrice: 80, customerPhone: '01000000009', customerName: 'Legacy', governorate: 'Alexandria' }
    ])
    expect(row).toMatchObject({ phone: '01000000009', name: 'Legacy', governorate: 'Alexandria', spend: 80 })
  })
})
