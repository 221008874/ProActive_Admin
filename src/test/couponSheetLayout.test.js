import { describe, it, expect, vi, beforeEach } from 'vitest'

// Geometry guard for the printable A4 coupon sheet.
//
// The defect this locks out: cards were sized from the full page height but
// drawn below an 18mm header, so the third row of every full sheet ran past
// the bottom edge of the A4 (and under the footer). Six cards per page is the
// design; the assertion is that all six fit INSIDE the printable area.
//
// jspdf is replaced with a recorder and qrcode with a stub: this is about the
// numbers handed to the drawing API, not about PDF bytes.

const h = vi.hoisted(() => {
  const instances = []
  class FakePdf {
    constructor() {
      this.page = 1
      this.calls = { rects: [], images: [], pages: 0, saved: null, texts: [] }
      instances.push(this)
    }
    addFileToVFS() {}
    addFont() {}
    setFont() {}
    setFontSize() {}
    setTextColor() {}
    setDrawColor() {}
    setLineWidth() {}
    text(str, x, y, opts) { this.calls.texts.push({ page: this.page, str, x, y, opts }) }
    splitTextToSize(text) { return [text] }
    getTextWidth(text) { return String(text).length * 1.8 }
    line() {}
    roundedRect(x, y, w, hh) { this.calls.rects.push({ page: this.page, x, y, w, h: hh }) }
    addImage(_img, _fmt, x, y, w, hh) { this.calls.images.push({ page: this.page, x, y, w, h: hh }) }
    addPage() { this.page += 1; this.calls.pages += 1 }
    save(name) { this.calls.saved = name }
  }
  return { instances, FakePdf }
})

vi.mock('jspdf', () => ({ jsPDF: h.FakePdf }))
vi.mock('qrcode', () => ({ default: { toDataURL: () => Promise.resolve('data:image/png;base64,x') } }))

const { couponSheetPdf } = await import('../services/couponSheet.js')

const coupon = (code, extra = {}) => ({
  code,
  type: 'percent',
  value: 10,
  minOrder: 500,
  maxUses: 2,
  expiresAt: new Date('2027-01-07T00:00:00Z'),
  ...extra
})

// Matches couponSheet.js: A4 210x297, PAD 11, HEADER_H 18, FOOTER_H 9.
const PAGE = { w: 210, h: 297 }
const PAD = 11
const GRID_TOP = PAD + 18
const GRID_BOTTOM = PAGE.h - PAD - 9
const EPS = 0.01

beforeEach(() => {
  h.instances.length = 0
  globalThis.fetch = vi.fn(() => Promise.resolve({
    ok: true,
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(8))
  }))
})

describe('coupon sheet A4 geometry', () => {
  it('keeps every card inside the printable area (header and footer reserved)', async () => {
    await couponSheetPdf(Array.from({ length: 6 }, (_, i) => coupon(`CODE${i}`)), 'ar', 'https://store.test')
    const [pdf] = h.instances
    expect(pdf.calls.rects).toHaveLength(6)
    for (const r of pdf.calls.rects) {
      expect(r.x).toBeGreaterThanOrEqual(PAD - EPS)
      expect(r.y).toBeGreaterThanOrEqual(GRID_TOP - EPS)
      expect(r.x + r.w).toBeLessThanOrEqual(PAGE.w - PAD + EPS)
      expect(r.y + r.h).toBeLessThanOrEqual(GRID_BOTTOM + EPS)
    }
  })

  it('never overlaps two cards', async () => {
    await couponSheetPdf(Array.from({ length: 6 }, (_, i) => coupon(`CODE${i}`)), 'ar', 'https://store.test')
    const rects = h.instances[0].calls.rects
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]
        const b = rects[j]
        const overlapX = a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS
        const overlapY = a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS
        expect(overlapX && overlapY, `${i} overlaps ${j}`).toBe(false)
      }
    }
  })

  it('paginates seven coupons as six + one', async () => {
    await couponSheetPdf(Array.from({ length: 7 }, (_, i) => coupon(`CODE${i}`)), 'ar', 'https://store.test')
    const [pdf] = h.instances
    expect(pdf.calls.pages).toBe(1)
    expect(pdf.calls.rects.filter((r) => r.page === 1)).toHaveLength(6)
    expect(pdf.calls.rects.filter((r) => r.page === 2)).toHaveLength(1)
  })

  it('draws each QR inside its own card', async () => {
    await couponSheetPdf([coupon('ONLY')], 'ar', 'https://store.test')
    const { rects, images } = h.instances[0].calls
    expect(images).toHaveLength(1)
    const card = rects[0]
    const qr = images[0]
    expect(qr.x).toBeGreaterThanOrEqual(card.x - EPS)
    expect(qr.y).toBeGreaterThanOrEqual(card.y - EPS)
    expect(qr.x + qr.w).toBeLessThanOrEqual(card.x + card.w + EPS)
    expect(qr.y + qr.h).toBeLessThanOrEqual(card.y + card.h + EPS)
  })

  it('names the file after the day it was printed', async () => {
    await couponSheetPdf([coupon('ONLY')], 'ar', 'https://store.test')
    expect(h.instances[0].calls.saved).toMatch(/^coupons-\d{4}-\d{2}-\d{2}\.pdf$/)
  })
})
