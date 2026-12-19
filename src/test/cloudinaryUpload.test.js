// Signed upload contract.
//
// The security property under test is that the panel never uploads with an
// unsigned preset: it asks the Store for a signature and sends exactly the
// fields that were signed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/storeApi', () => ({
  storeApi: {
    isConfigured: vi.fn(() => true),
    postJson: vi.fn()
  }
}))

import { storeApi } from '../services/storeApi'
import { uploadImage } from '../services/cloudinary'

const SIGNED = {
  apiKey: 'key-123',
  cloudName: 'demo-cloud',
  folder: 'proactive/products',
  timestamp: 1700000000,
  signature: 'abc123',
  allowedFormats: ['jpg', 'png'],
  maxBytes: 10 * 1024 * 1024
}

const imageFile = (over = {}) =>
  new File([new Uint8Array(8)], 'photo.png', { type: 'image/png', ...over })

let fetchMock

beforeEach(() => {
  storeApi.isConfigured.mockReturnValue(true)
  storeApi.postJson.mockResolvedValue(SIGNED)
  fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/v1/photo.png' })
  }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('uploadImage', () => {
  it('asks the server to sign the upload and sends exactly the signed fields', async () => {
    const url = await uploadImage(imageFile())

    expect(storeApi.postJson).toHaveBeenCalledWith('/admin/cloudinary/sign', {
      folder: 'proactive/products'
    })

    const [target, options] = fetchMock.mock.calls[0]
    expect(target).toBe('https://api.cloudinary.com/v1_1/demo-cloud/image/upload')
    expect(options.method).toBe('POST')

    const body = options.body
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('api_key')).toBe('key-123')
    expect(body.get('timestamp')).toBe('1700000000')
    expect(body.get('folder')).toBe('proactive/products')
    expect(body.get('signature')).toBe('abc123')
    expect(body.get('allowed_formats')).toBe('jpg,png')
    expect(body.get('max_bytes')).toBe(String(SIGNED.maxBytes))
    // The insecure path must be gone, not merely unused.
    expect(body.get('upload_preset')).toBeNull()

    expect(url).toContain('res.cloudinary.com')
  })

  it('refuses a non-image before calling the network', async () => {
    await expect(uploadImage(new File(['x'], 'a.txt', { type: 'text/plain' })))
      .rejects.toThrow(/select an image/i)
    expect(storeApi.postJson).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fails clearly when the store API is not configured', async () => {
    storeApi.isConfigured.mockReturnValue(false)
    await expect(uploadImage(imageFile())).rejects.toThrow(/store API/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a file above the signed size cap', async () => {
    storeApi.postJson.mockResolvedValue({ ...SIGNED, maxBytes: 4 })
    await expect(uploadImage(imageFile())).rejects.toThrow(/too large/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('surfaces the Cloudinary error message', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'Invalid signature' } })
    })
    await expect(uploadImage(imageFile())).rejects.toThrow('Invalid signature')
  })
})
