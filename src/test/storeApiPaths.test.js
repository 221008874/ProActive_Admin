import { describe, it, expect } from 'vitest'
import { normalizeApiBase, apiUrl } from '../services/apiPath.js'

// The base used to be written two ways while call sites were split: the
// catalogue rebuild asked for /api/admin/..., the bills panel for /admin/...,
// so with any single env value exactly one of the two 404'd.

describe('store API URL normalisation', () => {
  it('accepts the base with or without the /api suffix', () => {
    expect(normalizeApiBase('https://store.example')).toBe('https://store.example')
    expect(normalizeApiBase('https://store.example/')).toBe('https://store.example')
    expect(normalizeApiBase('https://store.example/api')).toBe('https://store.example')
    expect(normalizeApiBase('https://store.example/api/')).toBe('https://store.example')
    expect(normalizeApiBase('')).toBe('')
    expect(normalizeApiBase(undefined)).toBe('')
  })

  it('resolves both call-site conventions to one /api prefix', () => {
    for (const base of ['https://store.example', 'https://store.example/api']) {
      expect(apiUrl(base, '/api/admin/catalog/rebuild'))
        .toBe('https://store.example/api/admin/catalog/rebuild')
      expect(apiUrl(base, '/admin/documents/download?path=x'))
        .toBe('https://store.example/api/admin/documents/download?path=x')
    }
  })

  it('adds the leading slash and never doubles /api', () => {
    expect(apiUrl('https://store.example', 'health')).toBe('https://store.example/api/health')
    expect(apiUrl('https://store.example/api/', '/api/health')).toBe('https://store.example/api/health')
  })

  it('returns an empty URL when the base is not configured', () => {
    expect(apiUrl('', '/admin/catalog/rebuild')).toBe('')
  })
})
