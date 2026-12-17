// src/components/BillsPanel.jsx
//
// The bills tab: every order's generated tax invoice, listed from the
// orders_egp/*/order_documents index. The bytes live in a private GitHub
// repository behind the store's admin-authenticated download endpoint, so
// viewing is a storeApi call (bearer token) and a base64 -> Blob handoff,
// never a public URL: a bill carries the customer's name, phone and address.
//
// Rows whose archival failed (status: "failed" - the checkout still
// succeeded) offer a regenerate action that re-runs the store pipeline.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { collectionGroup, getDocs, limit, orderBy, query } from 'firebase/firestore'
import { db } from '../services/firebase'
import { storeApi } from '../services/storeApi'
import { useLanguage } from '../context/LanguageContext'
import { StatusPill, IconSearch } from '../ui'

const PAGE_SIZE = 50

const ERROR_MESSAGE_KEY = {
  BILLS_DOWNLOAD_FAILED: 'billsDownloadFailed',
  BILLS_RETRY_FAILED: 'billsRetryFailed',
  STORE_API_NOT_CONFIGURED: 'billsStoreMissing'
}

function whenMs(value) {
  if (!value) return null
  if (typeof value === 'number') return value
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (typeof value.toDate === 'function') return value.toDate().getTime()
  if (typeof value.seconds === 'number') return value.seconds * 1000
  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : null
}

function formatWhen(value) {
  const ms = whenMs(value)
  if (!ms) return '—'
  return new Date(ms).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  return `${(n / 1024).toFixed(1)} KB`
}

// Base64 (what the store endpoint returns) -> Blob -> object URL.
function base64ToBlob(content, mimeType) {
  const binary = atob(content)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' })
}

async function fetchBill(document) {
  const path = encodeURIComponent(document.repositoryPath)
  const data = await storeApi.getJson(`/admin/documents/download?path=${path}`)
  return base64ToBlob(data.content, data.mimeType || document.mimeType)
}

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName || 'bill.pdf'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function BillsPanel() {
  const { t } = useLanguage()
  const [bills, setBills] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [selectedKey, setSelectedKey] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // One collection-group query over every order's document index; the
      // parent path (ref.parent.parent.id) is the order the bill belongs to.
      const q = query(collectionGroup(db, 'order_documents'), orderBy('uploadedAt', 'desc'), limit(PAGE_SIZE))
      const snapshot = await getDocs(q)
      setBills(
        snapshot.docs.map((d) => ({
          id: d.id,
          docType: d.id,
          orderId: d.ref?.parent?.parent?.id ?? null,
          ...d.data()
        }))
      )
    } catch (err) {
      console.error('Error loading bills:', err)
      setError('error')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return bills
    return bills.filter(
      (b) =>
        String(b.orderNumber ?? '').toLowerCase().includes(q) ||
        String(b.customerName ?? '').toLowerCase().includes(q) ||
        String(b.orderId ?? '').toLowerCase().includes(q)
    )
  }, [bills, search])

  const view = async (doc) => {
    if (!storeApi.isConfigured()) {
      setError('STORE_API_NOT_CONFIGURED')
      return
    }
    setBusyId(doc.id)
    setError(null)
    try {
      const blob = await fetchBill(doc)
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener')
      // The new tab needs the URL alive while it loads; revoke long after.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      console.error('Error viewing bill:', err)
      setError('BILLS_DOWNLOAD_FAILED')
    } finally {
      setBusyId(null)
    }
  }

  const download = async (doc) => {
    if (!storeApi.isConfigured()) {
      setError('STORE_API_NOT_CONFIGURED')
      return
    }
    setBusyId(doc.id)
    setError(null)
    try {
      const blob = await fetchBill(doc)
      saveBlob(blob, `ProActive_Invoice_${doc.orderNumber ?? doc.orderId ?? 'bill'}.pdf`)
    } catch (err) {
      console.error('Error downloading bill:', err)
      setError('BILLS_DOWNLOAD_FAILED')
    } finally {
      setBusyId(null)
    }
  }

  const retry = async (doc) => {
    setBusyId(doc.id)
    setError(null)
    try {
      await storeApi.postJson('/admin/order/document/retry', {
        orderId: doc.orderId,
        docType: doc.docType || 'invoice'
      })
      await load()
    } catch (err) {
      console.error('Error regenerating bill:', err)
      setError('BILLS_RETRY_FAILED')
    } finally {
      setBusyId(null)
    }
  }

  // The first bill is previewed until the owner picks another row, so the
  // right-hand panel is never an empty box on a healthy list.
  const selectedKeyResolved = selectedKey ?? (visible[0] ? `${visible[0].orderId}-${visible[0].id}` : null)
  const selected = visible.find((d) => `${d.orderId}-${d.id}` === selectedKeyResolved) ?? null
  const selectedFailed = selected ? selected.status !== 'ready' : false

  return (
    <div className="pa-split pa-split--7-5">
      <section className="pa-sectioncard">
        <div className="pa-sectioncard__head">
          <div>
            <h2 style={{ fontSize: 20, lineHeight: '26px' }}>
              {t('billsTitle')} <span className="pa-count">{visible.length}</span>
            </h2>
            <p className="pa-subtitle">{t('billsSubtitle')}</p>
          </div>
          <div className="pa-searchbox" style={{ minWidth: 200 }}>
            <IconSearch width={18} height={18} />
            <input
              className="pa-input pa-input--admin"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
            />
          </div>
        </div>

        {error && (
          <div className="pa-callout pa-callout--error" style={{ margin: 16 }} role="alert">
            <b>{t(ERROR_MESSAGE_KEY[error] ?? 'error')}</b>
          </div>
        )}

        <div className="pa-tablebox" style={{ border: 0, borderRadius: 0 }}>
          {loading ? (
            <div className="pa-subtitle" style={{ padding: 24 }}>
              {t('billsLoading')}
            </div>
          ) : visible.length === 0 ? (
            <div className="pa-callout" style={{ margin: 16 }}>
              <b>{t('billsNone')}</b>
            </div>
          ) : (
            <table className="pa-table pa-table--bills">
              <thead>
                <tr className="pa-tr pa-tr--head">
                  <th>{t('billsColOrder')}</th>
                  <th>{t('billsColCustomer')}</th>
                  <th>{t('billsColDate')}</th>
                  <th>{t('billsColStatus')}</th>
                  <th>{t('billsColActions')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((doc) => {
                  const failed = doc.status !== 'ready'
                  const busy = busyId === doc.id
                  const key = `${doc.orderId}-${doc.id}`
                  const selected = selectedKeyResolved === key
                  return (
                    <tr
                      key={key}
                      className="pa-tr"
                      aria-selected={selected}
                      onClick={() => setSelectedKey(key)}
                      style={selected ? { background: 'var(--pa-stone)', cursor: 'pointer' } : { cursor: 'pointer' }}
                    >
                      <td style={{ direction: 'ltr', unicodeBidi: 'embed', fontWeight: 700 }}>
                        {doc.orderNumber ?? '—'}
                        <div className="pa-subtitle">{formatBytes(doc.bytes)}</div>
                      </td>
                      <td>{doc.customerName ?? '—'}</td>
                      <td className="pa-subtitle">{formatWhen(doc.uploadedAt)}</td>
                      <td>
                        <StatusPill
                          status={failed ? 'cancelled' : 'delivered'}
                          label={failed ? t('billsStatusFailed') : t('billsStatusReady')}
                        />
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {!failed && (
                            <>
                              <button
                                type="button"
                                className="pa-btn pa-btn--admin pa-btn--sm"
                                disabled={busy}
                                onClick={() => view(doc)}
                              >
                                {t('billsView')}
                              </button>
                              <button
                                type="button"
                                className="pa-btn pa-btn--outline pa-btn--sm"
                                disabled={busy}
                                onClick={() => download(doc)}
                              >
                                {t('billsDownload')}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="pa-btn pa-btn--outline pa-btn--sm"
                            disabled={busy}
                            onClick={() => retry(doc)}
                            title={failed ? t('billsFailedRow') : undefined}
                          >
                            {t('billsRetry')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* The bytes are the archived PDF, so the panel previews what the index
          knows about the document (order, customer, date, size, archive state)
          and hands the PDF itself to View / Download. */}
      <aside className="pa-sectioncard pa-sectioncard--stone">
        <div className="pa-sectioncard__head" style={{ alignItems: 'flex-start' }}>
          <div>
            <h2 style={{ fontSize: 20, lineHeight: '26px' }}>{t('billsTitle')}</h2>
            <p className="pa-subtitle">{t('billsColStatus')}</p>
          </div>
          {selected && !selectedFailed && (
            <button type="button" className="pa-btn pa-btn--sm" onClick={() => download(selected)}>
              {t('billsDownload')}
            </button>
          )}
        </div>
        <div className="pa-sectioncard__body">
          {!selected ? (
            <p className="pa-subtitle">{t('billsNone')}</p>
          ) : (
            <div className="pa-invoice">
              <div className="pa-invoice__head">
                <div>
                  <p className="pa-display" style={{ fontWeight: 700, letterSpacing: '.02em' }}>PROACTIVE FASHION</p>
                  <p className="pa-subtitle">Egypt (EGP)</p>
                </div>
                <div style={{ textAlign: 'end' }}>
                  <p style={{ fontWeight: 700, fontSize: 14 }}>{t('billsTitle')}</p>
                  <p className="pa-subtitle pa-ltr">{selected.orderNumber ?? selected.orderId ?? '—'}</p>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span className="pa-subtitle">{selected.customerName ?? '—'}</span>
                <span className="pa-subtitle">{formatWhen(selected.uploadedAt)}</span>
              </div>
              <div className="pa-summary" style={{ padding: 0 }}>
                <div className="pa-summary__row">
                  <span>{t('billsColSize')}</span>
                  <span>{formatBytes(selected.bytes)}</span>
                </div>
                <div className="pa-summary__row">
                  <span>{t('billsColStatus')}</span>
                  <span>{selectedFailed ? t('billsStatusFailed') : t('billsStatusReady')}</span>
                </div>
              </div>
              <p className="pa-subtitle">{t('billsSubtitle')}</p>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
