// The printable A4 coupon sheet.
//
// Six tiles per sheet (2 columns x 3 rows), each scannable. The QR encodes the
// store's own coupon URL so a printed card is a link back into the storefront.
//
// Geometry: the grid is laid out between the page header and the footer, not
// from the page pad. An earlier version sized the cards from the full page
// height while drawing them below an 18mm header, so the third row ran ~7mm
// past the bottom edge of the A4 (and under the footer).
//
// Arabic: do NOT pre-shape it. jsPDF has its own Arabic shaper (processArabic)
// and its own Unicode bidi engine in the TTF text path, and they only produce
// correct output from LOGICAL-order text. Feed them raw strings; codes,
// numbers and EGP stay LTR and the bidi engine keeps those runs intact.

import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { couponValue } from './couponLogic'

const A4 = { w: 210, h: 297 }

const PAD = 11
const GAP = 6
const COLS = 2
const ROWS = 3
export const PER_PAGE = COLS * ROWS

// Vertical bands: header (brand + subtitle + rule) then the tile grid, then the
// footer line. The grid must end before the footer so a full page never spills.
const HEADER_H = 18
const FOOTER_H = 9
const GRID_TOP = PAD + HEADER_H
const GRID_BOTTOM = A4.h - PAD - FOOTER_H

const CARD_W = (A4.w - PAD * 2 - GAP * (COLS - 1)) / COLS
const CARD_H = (GRID_BOTTOM - GRID_TOP - GAP * (ROWS - 1)) / ROWS

// Tile inner width for text wrapping (mm)
const TILE_PAD = 6
const TILE_INNER_W = CARD_W - TILE_PAD * 2

// Ink / muted, the same greys the rest of the admin uses.
const INK = 18
const MUTED = 91

// Arabic font embedding state
let arabicFontLoaded = false

async function ensureArabicFont(pdf) {
  if (arabicFontLoaded) return true
  try {
    // IBM Plex Sans Arabic Regular and Bold, served from public/fonts.
    const [regularRes, boldRes] = await Promise.all([
      fetch('/fonts/ibm-plex-sans-arabic-regular.ttf'),
      fetch('/fonts/ibm-plex-sans-arabic-bold.ttf')
    ])
    // Diagnose a bad response instead of base64-ing the error page: addFont on
    // non-TTF bytes throws much later and far from the cause.
    for (const [res, style] of [[regularRes, 'regular'], [boldRes, 'bold']]) {
      if (!res.ok) throw new Error(`HTTP ${res.status} for the ${style} font`)
    }
    const [regularBuf, boldBuf] = await Promise.all([
      regularRes.arrayBuffer(),
      boldRes.arrayBuffer()
    ])
    const toB64 = (buf) => btoa(new Uint8Array(buf).reduce((s, b) => s + String.fromCharCode(b), ''))
    pdf.addFileToVFS('PlexAr.ttf', toB64(regularBuf))
    pdf.addFont('PlexAr.ttf', 'PlexAr', 'normal')
    pdf.addFileToVFS('PlexAr-Bold.ttf', toB64(boldBuf))
    pdf.addFont('PlexAr-Bold.ttf', 'PlexAr', 'bold')
    arabicFontLoaded = true
    return true
  } catch (e) {
    // Fallback: font loading failed, Arabic will use the default font (may not
    // render correctly), but the sheet still prints the code and the QR.
    console.warn(`Could not load Arabic font for PDF: ${e?.message ?? e}`)
    return false
  }
}

/**
 * Draw wrapped text centered, returning the Y after the last line.
 */
function drawWrappedCenter(pdf, lines, x, y, lineHeight) {
  for (const line of lines) {
    pdf.text(line, x, y, { align: 'center' })
    y += lineHeight
  }
  return y
}

/** Shrink the size until `text` fits `maxWidth`, so a long code never bleeds
 *  out of the tile. */
function fitFontSize(pdf, text, maxSize, minSize, maxWidth) {
  let size = maxSize
  pdf.setFontSize(size)
  while (size > minSize && pdf.getTextWidth(text) > maxWidth) {
    size -= 0.5
    pdf.setFontSize(size)
  }
  return size
}

export async function couponSheetPdf(coupons = [], lang = 'en', origin = window.location.origin) {
  if (coupons.length === 0) return

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const hasArabic = await ensureArabicFont(pdf)
  const isArabic = lang === 'ar' && hasArabic
  const arabicFont = isArabic ? 'PlexAr' : 'helvetica'

  const pages = Math.ceil(coupons.length / PER_PAGE)

  for (let p = 0; p < pages; p++) {
    if (p > 0) pdf.addPage()

    // ---- Page header ------------------------------------------------------
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(16)
    pdf.setTextColor(INK)
    pdf.text('PROACTIVE', A4.w / 2, PAD + 4, { align: 'center' })

    pdf.setFont(arabicFont, 'normal')
    pdf.setFontSize(10)
    pdf.setTextColor(MUTED)
    const subtitle = lang === 'ar' ? 'أكواد الخصم' : 'COUPON SHEET'
    pdf.text(subtitle, A4.w / 2, PAD + 10, { align: 'center' })

    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(MUTED)
    pdf.text(`${p + 1} / ${pages}`, A4.w - PAD, PAD + 4, { align: 'right' })

    pdf.setDrawColor(INK)
    pdf.setLineWidth(0.5)
    pdf.line(PAD, PAD + 14, A4.w - PAD, PAD + 14)

    // ---- Tiles ------------------------------------------------------------
    const slice = coupons.slice(p * PER_PAGE, (p + 1) * PER_PAGE)
    for (let i = 0; i < slice.length; i++) {
      const coupon = slice[i]
      const col = i % COLS
      const row = Math.floor(i / COLS)
      const x = PAD + col * (CARD_W + GAP)
      const y = GRID_TOP + row * (CARD_H + GAP)

      await drawTile(pdf, coupon, x, y, CARD_W, CARD_H, lang, origin, {
        arabicFont,
        isArabic
      })
    }

    // ---- Footer -----------------------------------------------------------
    pdf.setFont(arabicFont, 'normal')
    pdf.setFontSize(8)
    pdf.setTextColor(MUTED)
    const footerText = lang === 'ar'
      ? 'صالح للاستخدام مرة واحدة · امسح الكود عند الطلب'
      : 'Single use · non-transferable · scan at checkout'
    pdf.text(footerText, A4.w / 2, A4.h - 6, { align: 'center' })
  }

  pdf.save(`coupons-${new Date().toISOString().slice(0, 10)}.pdf`)
}

/* -------------------------------------------------------------------------- */

async function drawTile(pdf, coupon, x, y, w, h, lang, origin, { arabicFont, isArabic }) {
  const centerX = x + w / 2

  // Cuttable card outline.
  pdf.setDrawColor(INK)
  pdf.setLineWidth(0.4)
  pdf.roundedRect(x, y, w, h, 2.5, 2.5, 'S')

  const drawText = (str, size, xPos, yPos, { align = 'center', bold = false, font = arabicFont, color = INK } = {}) => {
    pdf.setFont(font, bold ? 'bold' : 'normal')
    pdf.setFontSize(size)
    pdf.setTextColor(color)
    pdf.text(str, xPos, yPos, { align })
  }

  // Brand lockup, then a hairline: every cut-out card still says who it is from.
  drawText('PROACTIVE', 8, centerX, y + 7, { font: 'helvetica', bold: true })
  pdf.setDrawColor(INK)
  pdf.setLineWidth(0.2)
  pdf.line(x + TILE_PAD, y + 9.5, x + w - TILE_PAD, y + 9.5)

  drawText(isArabic ? 'كود الخصم' : 'COUPON CODE', 7, centerX, y + 15, { color: MUTED })

  // The code itself: always LTR, monospace, shrunk to the tile width.
  pdf.setFont('courier', 'bold')
  fitFontSize(pdf, coupon.code, 18, 10, TILE_INNER_W)
  pdf.setTextColor(INK)
  pdf.text(coupon.code, centerX, y + 23, { align: 'center' })

  // Discount line: "10% خصم" / "10 EGP خصم" in Arabic, "10% off" in English.
  const discountLabel = isArabic ? 'خصم' : 'off'
  const discountText = coupon.type === 'percent'
    ? `${couponValue(coupon)}% ${discountLabel}`
    : `${couponValue(coupon)} EGP ${discountLabel}`
  drawText(discountText, 13, centerX, y + 31, { bold: true })

  // Notes: min order, uses, expiry. Up to three wrapped lines, kept above the
  // QR band so they can never collide with it.
  const notes = []
  if (coupon.minOrder > 0) {
    notes.push(isArabic ? `الحد الأدنى ${coupon.minOrder} ج.م` : `Min ${coupon.minOrder} EGP`)
  }
  if (coupon.maxUses) {
    notes.push(isArabic ? `${coupon.maxUses} استخدام` : `${coupon.maxUses} use${coupon.maxUses > 1 ? 's' : ''}`)
  }
  if (coupon.expiresAt) {
    const d = coupon.expiresAt.toDate ? coupon.expiresAt.toDate() : new Date(coupon.expiresAt)
    // Numeric d/m/y stays one LTR run, which the bidi engine leaves intact
    // inside the Arabic sentence (a localized month name does not).
    const date = `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
    notes.push(isArabic ? `صالح حتى ${date}` : `Until ${date}`)
  }

  // QR band: a dashed tear line separates it from the text, and the code sits
  // on a quiet white margin so a phone camera locks on. The note block below is
  // capped by these numbers, not the other way round.
  const qrSize = Math.min(22, h * 0.29)
  const qrY = y + h - qrSize - 5
  const dashY = qrY - 3.5

  let noteY = y + 38
  const noteLineHeight = 3.8
  let linesLeft = 3
  for (const note of notes.slice(0, 3)) {
    if (linesLeft <= 0 || noteY > dashY - 2) break
    pdf.setFont(arabicFont, 'normal')
    pdf.setFontSize(7.5)
    pdf.setTextColor(MUTED)
    const lines = pdf.splitTextToSize(note, TILE_INNER_W)
    const wrapped = (Array.isArray(lines) ? lines : [lines]).slice(0, linesLeft)
    linesLeft -= wrapped.length
    noteY = drawWrappedCenter(pdf, wrapped, centerX, noteY, noteLineHeight)
  }

  pdf.setDrawColor(MUTED)
  pdf.setLineWidth(0.2)
  for (let dx = x + TILE_PAD; dx < x + w - TILE_PAD; dx += 3) {
    pdf.line(dx, dashY, Math.min(dx + 1.6, x + w - TILE_PAD), dashY)
  }

  const url = `${origin}/coupon/${coupon.code}`
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      width: 400,
      margin: 2,
      // M recovers 15% while keeping the module count low enough to scan at
      // 22mm; H doubles the density for damage this card will not see.
      errorCorrectionLevel: 'M',
      color: { dark: '#121212', light: '#FFFFFF' }
    })
    pdf.addImage(dataUrl, 'PNG', centerX - qrSize / 2, qrY, qrSize, qrSize)
  } catch {
    // A QR that fails to render must not lose the sheet: the code is printed.
  }
}

export default couponSheetPdf
