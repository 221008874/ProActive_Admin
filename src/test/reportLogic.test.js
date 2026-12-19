import { describe, it, expect } from 'vitest'
import {
  statsKeyToDate, sortStats, withinDays, summarize, couponTotals, csvCell, statsToCsv
} from '../services/reportLogic.js'

// stats_daily is written by the Store's nightly rollup. These are the rules the
// panel applies to it.

const DAY = 86400000
const now = Date.parse('2026-03-15T12:00:00Z')

const rows = [
  { key: '2026-03-15', orders: 2, cancelled: 0, revenue: 1000, items: 4, couponUses: { SAVE10: 1 } },
  { key: '2026-03-14', orders: 3, cancelled: 1, revenue: 500, items: 6, couponUses: { SAVE10: 2, HALF: 1 } },
  { key: '2026-01-01', orders: 1, cancelled: 0, revenue: 100, items: 1 }
]

describe('day keys', () => {
  it('parses a yyyy-mm-dd key and rejects anything else', () => {
    expect(statsKeyToDate('2026-03-15')?.getFullYear()).toBe(2026)
    expect(statsKeyToDate('2026-03-15')?.getMonth()).toBe(2)
    expect(statsKeyToDate('nope')).toBeNull()
    expect(statsKeyToDate(undefined)).toBeNull()
  })

  it('sorts newest first', () => {
    expect(sortStats(rows).map((r) => r.key)).toEqual(['2026-03-15', '2026-03-14', '2026-01-01'])
  })

  it('keeps only the last N days (all when days is 0)', () => {
    expect(withinDays(rows, 7, now).map((r) => r.key)).toEqual(['2026-03-15', '2026-03-14'])
    expect(withinDays(rows, 0, now)).toHaveLength(3)
    // A day exactly on the cutoff is kept.
    expect(withinDays(rows, 75, now).map((r) => r.key)).toContain('2026-01-01')
  })
})

describe('summarize', () => {
  it('totals the days and averages over net orders', () => {
    const s = summarize(rows)
    expect(s).toMatchObject({ orders: 6, cancelled: 1, revenue: 1600, items: 11 })
    // (1600) / (6 - 1)
    expect(s.averageOrder).toBe(320)
  })

  it('is all zeros for an empty range, with no division by zero', () => {
    expect(summarize([])).toEqual({ orders: 0, cancelled: 0, revenue: 0, items: 0, averageOrder: 0 })
  })
})

describe('couponTotals', () => {
  it('aggregates redemptions per code and sorts by them', () => {
    expect(couponTotals(rows)).toEqual([
      { code: 'SAVE10', redemptions: 3 },
      { code: 'HALF', redemptions: 1 }
    ])
  })

  it('ignores malformed counters instead of producing NaN', () => {
    expect(couponTotals([{ key: '2026-03-15', couponUses: { X: 'oops', Y: 2 } }]))
      .toEqual([{ code: 'Y', redemptions: 2 }, { code: 'X', redemptions: 0 }])
  })
})

describe('CSV export', () => {
  it('quotes only cells that need it', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell(null)).toBe('')
  })

  it('writes a header plus one row per day', () => {
    const csv = statsToCsv(rows.slice(0, 2))
    expect(csv.split('\n')).toEqual([
      'date,orders,cancelled,revenue,items',
      '2026-03-15,2,0,1000,4',
      '2026-03-14,3,1,500,6'
    ])
  })
})
