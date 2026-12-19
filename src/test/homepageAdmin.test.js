// Homepage editor helpers: the local validation that mirrors the Store's
// server rule, and the copy shown for each code.

import { describe, it, expect, vi } from 'vitest'

vi.mock('../services/storeApi', () => ({
  storeApi: { isConfigured: () => true, getJson: vi.fn(), postJson: vi.fn() }
}))

import {
  isSafeHref, validateHomepageDraft, errorMessage, sectionTypeLabel
} from '../services/homepage'

const banner = (over = {}) => ({
  id: 'b1', active: true,
  image: { desktop: 'wide.jpg' },
  cta: { href: '/shop' },
  ...over
})

describe('isSafeHref', () => {
  it('accepts same-site paths and absolute http(s)', () => {
    expect(isSafeHref('/shop')).toBe(true)
    expect(isSafeHref('https://example.com')).toBe(true)
    expect(isSafeHref('//evil.example')).toBe(false)
    expect(isSafeHref('javascript:alert(1)')).toBe(false)
    expect(isSafeHref('')).toBe(false)
  })
})

describe('validateHomepageDraft', () => {
  it('accepts a clean draft', () => {
    expect(validateHomepageDraft({
      sections: [{ key: 'hero', type: 'hero' }],
      banners: [banner()]
    })).toEqual([])
  })

  it('flags an active banner without an image and an unsafe link', () => {
    const codes = validateHomepageDraft({
      sections: [{ key: 'hero', type: 'hero' }],
      banners: [banner({ image: { desktop: '' }, cta: { href: 'javascript:x' } })]
    }).map((e) => e.code)
    expect(codes).toContain('banners.image')
    expect(codes).toContain('banners.href')
  })

  it('allows an inactive banner without an image', () => {
    expect(validateHomepageDraft({
      sections: [{ key: 'hero', type: 'hero' }],
      banners: [banner({ active: false, image: { desktop: '' } })]
    })).toEqual([])
  })

  it('flags an empty section list, two heroes and a bad schedule', () => {
    const codes = validateHomepageDraft({
      sections: [{ key: 'a', type: 'hero' }, { key: 'b', type: 'hero' }],
      banners: [banner({ startsAt: 20, endsAt: 10 })]
    }).map((e) => e.code)
    expect(codes).toContain('sections.oneHero')
    expect(codes).toContain('banners.schedule')

    expect(validateHomepageDraft({ sections: [] }).map((e) => e.code)).toContain('sections.empty')
  })
})

describe('copy', () => {
  it('translates every code it can emit', () => {
    for (const code of ['sections.empty', 'sections.oneHero', 'banners.image', 'banners.href', 'banners.schedule']) {
      expect(errorMessage(code, 'ar'), code).not.toBe(code)
      expect(errorMessage(code, 'en'), code).not.toBe(code)
    }
    expect(errorMessage('unknown-code', 'en')).toBe('unknown-code')
  })

  it('labels every section type in both languages', () => {
    for (const type of ['hero', 'featured', 'bestSellers', 'recommendations']) {
      expect(sectionTypeLabel(type, 'ar'), type).not.toBe(type)
      expect(sectionTypeLabel(type, 'en'), type).not.toBe(type)
    }
    expect(sectionTypeLabel('unknown', 'en')).toBe('unknown')
  })
})
