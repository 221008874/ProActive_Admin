// Signed Cloudinary uploads.
//
// The old code uploaded with an UNSIGNED preset and a cloud name hardcoded in
// the bundle: anyone who read the JS could write to the store's Cloudinary
// account, and nothing limited format, folder or size. The Store already owns
// POST /api/admin/cloudinary/sign, which requires the admin claim and signs a
// constrained set of parameters (fixed folder, format allow-list, size cap).
// This module asks for that signature and sends exactly the signed fields.
//
// There is deliberately no unsigned fallback: if the Store API is not
// configured the upload fails with a readable error instead of silently using
// the insecure path.

import { storeApi } from './storeApi'

export const UPLOAD_FOLDER = 'proactive/products'

export async function uploadImage(file, { folder = UPLOAD_FOLDER } = {}) {
  if (!file || !String(file.type).startsWith('image/')) {
    throw new Error('Please select an image.')
  }

  if (!storeApi.isConfigured()) {
    throw new Error('Image upload needs the store API. Set VITE_STORE_API_BASE.')
  }

  // The server decides the folder, formats and size cap; the client only asks.
  const signed = await storeApi.postJson('/admin/cloudinary/sign', { folder })

  if (signed?.maxBytes && file.size > Number(signed.maxBytes)) {
    const mb = (Number(signed.maxBytes) / (1024 * 1024)).toFixed(0)
    throw new Error(`Image is too large (max ${mb} MB).`)
  }

  const formData = new FormData()
  formData.append('file', file)
  formData.append('api_key', signed.apiKey)
  formData.append('timestamp', String(signed.timestamp))
  formData.append('folder', signed.folder)
  formData.append('allowed_formats', (signed.allowedFormats ?? []).join(','))
  formData.append('max_bytes', String(signed.maxBytes))
  formData.append('signature', signed.signature)

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${signed.cloudName}/image/upload`,
    { method: 'POST', body: formData }
  )
  const data = await response.json().catch(() => ({}))

  if (!response.ok || data.error) {
    throw new Error(data.error?.message || `Upload failed (${response.status})`)
  }
  return data.secure_url
}
