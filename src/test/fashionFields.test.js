// Fashion experience fields (R1.3): the fixed vocabularies the owner can set,
// the sanitising that keeps unknown tokens out of Firestore, and the size-guide
// document shape the storefront renders.

import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('../services/firebase', () => ({ db: {}, auth: { currentUser: null } }))

import {
  FITS, ATTRIBUTE_GROUPS, sanitizeFit, sanitizeAttributes, fitLabel, attributeValueLabel
} from '../services/productLogic'
import {
  MEASUREMENTS, emptySizeGuide, measurementLabel, normalizeSizeGuide
} from '../services/sizeGuides'

const productsSource = readFileSync(new URL('../services/products.js', import.meta.url), 'utf8')

describe('fit and attributes', () => {
  it('accepts only the fixed vocabulary', () => {
    expect(FITS).toEqual(['slim', 'regular', 'relaxed', 'oversized'])
    expect(sanitizeFit('slim')).toBe('slim')
    expect(sanitizeFit('extra-slim')).toBeNull()
    expect(sanitizeFit('')).toBeNull()

    expect(sanitizeAttributes({ fabric: 'linen', pattern: 'floral', occasion: 'wedding' }))
      .toEqual({ fabric: 'linen', pattern: 'floral', occasion: 'wedding' })
    expect(sanitizeAttributes({ fabric: 'gold', hacker: 'x' }))
      .toEqual({ fabric: null, pattern: null, occasion: null })
  })

  it('keeps the known groups in one place', () => {
    expect(Object.keys(ATTRIBUTE_GROUPS).sort()).toEqual(['fabric', 'occasion', 'pattern'])
  })

  it('has a localized label for every option while storing the token', () => {
    for (const fit of FITS) {
      expect(fitLabel(fit, 'ar'), fit).not.toBe(fit)
      expect(fitLabel(fit, 'en'), fit).not.toBe(fit)
    }
    for (const [group, values] of Object.entries(ATTRIBUTE_GROUPS)) {
      for (const value of values) {
        expect(attributeValueLabel(group, value, 'ar'), `${group}:${value}`).not.toBe(value)
      }
    }
    // Unknown values still render something readable.
    expect(attributeValueLabel('fabric', 'gold', 'en')).toBe('gold')
    expect(fitLabel('weird', 'en')).toBe('weird')
  })

  it('the save path persists them (source shape)', () => {
    expect(productsSource).toMatch(/fit:\s*sanitizeFit\(rest\.fit\)/)
    expect(productsSource).toMatch(/attributes:\s*sanitizeAttributes\(rest\.attributes\)/)
  })
})

describe('size guides', () => {
  it('normalises a draft to the stored shape', () => {
    const guide = normalizeSizeGuide({
      title: { ar: ' مقاسات ', en: ' Sizes ' },
      unit: 'inch',
      columns: ['chest', 'bogus', 'chest', 'waist'],
      rows: [
        { size: ' M ', values: { chest: 90, waist: '70', hips: 'not a column' } },
        { size: '   ', values: { chest: '1' } }
      ]
    })

    expect(guide).toEqual({
      title: { ar: 'مقاسات', en: 'Sizes' },
      unit: 'inch',
      columns: ['chest', 'waist'],
      rows: [{ size: 'M', values: { chest: '90', waist: '70' } }]
    })
  })

  it('defaults to cm and tolerates a blank draft', () => {
    expect(normalizeSizeGuide({}).unit).toBe('cm')
    expect(normalizeSizeGuide({}).rows).toEqual([])
    expect(normalizeSizeGuide({ unit: 'furlong' }).unit).toBe('cm')
  })

  it('starts a new guide with a usable default', () => {
    const draft = emptySizeGuide()
    expect(draft.id).toBeNull()
    expect(draft.columns).toContain('chest')
    expect(draft.rows.length).toBeGreaterThan(0)
  })

  it('labels the measurement columns in both languages', () => {
    expect(MEASUREMENTS.map((m) => m.key)).toContain('waist')
    expect(measurementLabel('waist', 'ar')).toBe('الوسط')
    expect(measurementLabel('waist', 'en')).toBe('Waist')
    expect(measurementLabel('nope', 'en')).toBe('nope')
  })
})
