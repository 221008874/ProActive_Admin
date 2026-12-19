// Order write authority.
//
// The Store API route writes stock movements, the audit log and the outbox in
// one transaction. A direct browser write can only do part of that, so it is an
// explicit opt-in - never a silent fallback - and when it runs it must carry the
// same side effects it can (audit + notification).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/firebase.js', () => ({
  db: { __db: true },
  auth: { currentUser: { uid: 'uid-1', email: 'owner@example.com' } }
}))

const storeState = { configured: true }
const postJson = vi.fn()
vi.mock('../services/storeApi.js', () => ({
  storeApi: {
    isConfigured: () => storeState.configured,
    postJson: (...args) => postJson(...args)
  }
}))

vi.mock('../services/catalogDirty.js', () => ({
  commitCatalogBatch: async () => {},
  scheduleCatalogRebuild: () => {}
}))

const writes = []
const orderState = {
  data: {
    status: 'confirmed',
    orderNumber: 'PA-1',
    customer: { phone: '01012345678' },
    items: [],
    payment: {},
    fulfillment: {}
  }
}
const runTransaction = vi.fn(async (_db, fn) => fn({
  get: async () => ({
    exists: () => true,
    data: () => orderState.data
  }),
  update: (ref, data) => writes.push({ type: 'update', ref, data }),
  set: (ref, data) => writes.push({ type: 'set', ref, data })
}))

vi.mock('firebase/firestore', () => ({
  doc: (target, ...rest) => (target?.__col
    ? { __path: `${target.__col}/auto-id` }
    : { __path: [target?.__db ? 'db' : target, ...rest].filter(Boolean).join('/') }),
  collection: (_db, name) => ({ __col: name }),
  getDoc: async () => ({ exists: () => false }),
  getDocs: async () => ({ docs: [] }),
  query: (...args) => ({ args }),
  where: (...args) => ({ args }),
  orderBy: (...args) => ({ args }),
  runTransaction: (...args) => runTransaction(...args),
  arrayUnion: (value) => ({ __arrayUnion: value }),
  increment: (value) => ({ __increment: value }),
  writeBatch: () => ({ set() {}, commit: async () => {} }),
  serverTimestamp: () => ({ __serverTimestamp: true })
}))

const { directOrderWritesAllowed, setStatus, cancelOrder } = await import('../services/orders.js')

beforeEach(() => {
  storeState.configured = true
  postJson.mockReset()
  runTransaction.mockClear()
  writes.length = 0
  orderState.data = {
    status: 'confirmed',
    orderNumber: 'PA-1',
    customer: { phone: '01012345678' },
    items: [],
    payment: {},
    fulfillment: {}
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('order write path', () => {
  it('uses the Store API whenever it is configured', async () => {
    postJson.mockResolvedValue({ ok: true })
    await setStatus('o1', 'shipped', { shipping: { carrier: 'X' } })

    expect(postJson).toHaveBeenCalledWith('/admin/order/status', {
      orderId: 'o1',
      status: 'shipped',
      shipping: { carrier: 'X' }
    })
    expect(runTransaction).not.toHaveBeenCalled()
  })

  it('fails loudly instead of falling back when neither path is enabled', async () => {
    storeState.configured = false
    vi.stubEnv('VITE_ALLOW_DIRECT_ORDER_WRITES', '')

    await expect(setStatus('o1', 'confirmed')).rejects.toMatchObject({
      code: 'ORDER_API_NOT_CONFIGURED'
    })
    expect(runTransaction).not.toHaveBeenCalled()
    expect(postJson).not.toHaveBeenCalled()
  })

  it('reads the opt-in flag from the environment', () => {
    vi.stubEnv('VITE_ALLOW_DIRECT_ORDER_WRITES', 'true')
    expect(directOrderWritesAllowed()).toBe(true)
    vi.stubEnv('VITE_ALLOW_DIRECT_ORDER_WRITES', 'false')
    expect(directOrderWritesAllowed()).toBe(false)
  })

  it('the opt-in path stages the audit entry and the shipped notification atomically', async () => {
    storeState.configured = false
    vi.stubEnv('VITE_ALLOW_DIRECT_ORDER_WRITES', 'true')

    await setStatus('o1', 'shipped', { shipping: { carrier: 'Aramex', trackingNumber: 'T1' } })

    expect(runTransaction).toHaveBeenCalledTimes(1)
    const audit = writes.find((w) => w.ref.__path === 'admin_logs/auto-id')
    expect(audit?.data).toMatchObject({
      action: 'order_status',
      target: 'o1',
      before: { status: 'confirmed' },
      after: { status: 'shipped' }
    })

    const outbox = writes.find((w) => w.ref.__path === 'outbox/auto-id')
    expect(outbox?.data).toMatchObject({
      type: 'order_shipped',
      status: 'pending',
      payload: { orderId: 'o1', carrier: 'Aramex', trackingNumber: 'T1' }
    })

    const orderUpdate = writes.find((w) => w.type === 'update' && w.ref.__path === 'db/orders_egp/o1')
    expect(orderUpdate?.data).toMatchObject({ status: 'shipped' })
  })

  it('the opt-in return path restocks, logs the movement, releases the coupon and audits', async () => {
    storeState.configured = false
    vi.stubEnv('VITE_ALLOW_DIRECT_ORDER_WRITES', 'true')
    orderState.data = {
      status: 'shipped',
      customer: { phone: '01012345678' },
      items: [
        { productId: 'p1', variantId: 'red_M', qty: 2 },
        { productId: 'p1', variantId: 'red_L', qty: 0 },
        { productId: 'p2', qty: 1 } // legacy line: no variantId
      ],
      coupon: { code: 'SAVE10' },
      payment: {},
      fulfillment: {}
    }

    await cancelOrder('o1', 'returned')

    // Only restockable lines move stock, and each gets a movement row.
    const movements = writes.filter((w) => w.ref.__path === 'stock_movements/auto-id')
    expect(movements).toHaveLength(1)
    expect(movements[0].data).toMatchObject({
      productId: 'p1', variantId: 'red_M', delta: 2, reason: 'return', orderId: 'o1'
    })

    const coupon = writes.find((w) => w.type === 'update' && w.ref.__path === 'db/egp_coupons/SAVE10')
    expect(coupon).toBeTruthy()

    const audit = writes.find((w) => w.ref.__path === 'admin_logs/auto-id')
    expect(audit?.data).toMatchObject({
      action: 'order_return',
      target: 'o1',
      before: { status: 'shipped' },
      after: { status: 'returned', restocked: 1 }
    })
  })
})
