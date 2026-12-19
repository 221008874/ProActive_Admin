// SKU rules: one normal form, a stable canonical fallback, custom values that
// survive saves, and duplicate detection at the scope actually validated.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  normalizeSku, canonicalSku, resolveVariantSku, validateProduct,
  variantsFromGrid, variantIdFor
} from '../services/productLogic'

const productsSource = readFileSync(new URL('../services/products.js', import.meta.url), 'utf8')

const baseProduct = (over = {}) => ({
  title: { ar: 'قميص', en: 'Shirt' },
  slug: 'shirt',
  price: 450,
  compareAtPrice: null,
  colors: [{ id: 'red', name: { en: 'Red' } }],
  sizes: ['M'],
  images: [{ url: 'https://example.test/y.jpg' }],
  ...over
})

const variant = (over = {}) => ({
  colorId: 'red', size: 'M', stock: 1, active: true, ...over
})

describe('normalizeSku', () => {
  it('trims, upper-cases and collapses spaces', () => {
    expect(normalizeSku('  sd-red-m ')).toBe('SD-RED-M')
    expect(normalizeSku('a  b')).toBe('A B')
    expect(normalizeSku(null)).toBe('')
    expect(normalizeSku(undefined)).toBe('')
  })
})

describe('canonicalSku', () => {
  it('keeps the historical {productId}-{colorId}_{size} format', () => {
    expect(canonicalSku('prod1', 'red_M')).toBe('PROD1-RED_M')
  })
})

describe('resolveVariantSku', () => {
  it('generates the canonical SKU only when none is supplied', () => {
    expect(resolveVariantSku({ sku: '', productId: 'p1', variantId: 'red_M' })).toBe('P1-RED_M')
    expect(resolveVariantSku({ sku: null, productId: 'p1', variantId: 'red_M' })).toBe('P1-RED_M')
  })

  it('preserves a custom SKU verbatim (normalised)', () => {
    expect(resolveVariantSku({ sku: ' custom-9 ', productId: 'p1', variantId: 'red_M' })).toBe('CUSTOM-9')
  })

  it('never carries a copied SKU onto a brand-new product', () => {
    expect(resolveVariantSku({
      sku: 'SOURCE-RED_M', productId: 'new1', variantId: 'red_M', isNewProduct: true
    })).toBe('NEW1-RED_M')
  })

  it('is stable across unrelated edits because it depends only on id and variant id', () => {
    const first = resolveVariantSku({ sku: '', productId: 'p1', variantId: 'red_M' })
    const second = resolveVariantSku({ sku: '', productId: 'p1', variantId: 'red_M' })
    expect(first).toBe(second)
  })
})

describe('duplicate validation', () => {
  it('rejects two variants sharing a SKU (same product scope)', () => {
    const { errors } = validateProduct(baseProduct(), [
      variant({ sku: 'SHIRT-M' }),
      variant({ size: 'L', sku: ' shirt-m ' })
    ])
    expect(errors.sku).toBe('Duplicate SKU: SHIRT-M')
  })

  it('accepts distinct and empty SKUs', () => {
    expect(validateProduct(baseProduct(), [
      variant({ sku: 'A-1' }), variant({ size: 'L', sku: 'A-2' }), variant({ size: 'XL', sku: '' })
    ]).errors.sku).toBeUndefined()
  })
})

describe('variantsFromGrid', () => {
  it('carries the SKU from variant metadata and keeps the variant id rule', () => {
    const variants = variantsFromGrid(
      [{ id: 'red', name: { en: 'Red' } }],
      ['M', 'L'],
      { red_M: 2, red_L: 0 },
      { red_M: { sku: 'custom-m' }, red_L: { sku: '' } }
    )
    expect(variants.map((v) => `${v.colorId}_${v.size}`)).toEqual(['red_M', 'red_L'])
    expect(variants[0].sku).toBe('CUSTOM-M')
    expect(variants[1].sku).toBe('')
    // Identity is still the colour/size pair, never the SKU.
    expect(variantIdFor('red', 'M')).toBe('red_M')
  })
})

describe('the save path uses the shared rules', () => {
  it('preserves the editor SKU and resolves the stored one through resolveVariantSku', () => {
    expect(productsSource).toMatch(/sku:\s*normalizeSku\(meta\.sku\)/)
    expect(productsSource).toMatch(/sku:\s*resolveVariantSku\(/)
    // The old inline regeneration is what silently overwrote custom values.
    expect(productsSource).not.toMatch(/sku:\s*v\.sku \|\| `\$\{ref\.id\}-\$\{id\}`/)
  })
})
