// Ops & logs.
//
// Everything on this page is written by the Store's server with the Admin SDK:
// the notification outbox, rate-limit counters, duplicate-order pointers, audit
// logs and stock movements. The panel reads them so the owner can answer
// "did it send?", "why is this customer limited?" and "who changed the stock?"
// without opening the Firebase console.
//
// Reads are independent: one collection failing (a missing index, say) must
// not blank the whole page, so they settle separately and the failed ones are
// named.

import { useCallback, useEffect, useState } from 'react'
import { Button, ErrorState, PageTitle, Skeleton, StatusPill } from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useToast } from '../ui/overlays'
import {
  clearRateLimit, fetchAdminLogs, fetchOutbox, fetchRateLimits,
  fetchRecentCustomers, fetchSnapshotStatus, fetchStockMovements
} from '../services/ops'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

const OUTBOX_TONE = { pending: 'pending', sent: 'delivered', failed: 'cancelled' }

export default function OpsPage() {
  const { t, lang } = useLanguage()
  const toast = useToast()
  const L = label(t, lang)

  const [data, setData] = useState({
    outbox: [], rateLimits: [], recent: [], logs: [], movements: [],
    snapshot: { flag: {}, meta: {} }
  })
  const [failed, setFailed] = useState([])
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  const when = (value) => {
    const ms = typeof value === 'number'
      ? value
      : value?.toMillis?.() ?? (value?.seconds != null ? Number(value.seconds) * 1000 : 0)
    if (!ms) return '—'
    return new Date(ms).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    })
  }

  const load = useCallback(async () => {
    setLoading(true)
    const loaders = [
      ['outbox', fetchOutbox],
      ['rateLimits', fetchRateLimits],
      ['recent', fetchRecentCustomers],
      ['logs', fetchAdminLogs],
      ['movements', fetchStockMovements],
      ['snapshot', fetchSnapshotStatus]
    ]
    const settled = await Promise.allSettled(loaders.map(([, fn]) => fn()))
    const next = {}
    const broken = []
    settled.forEach((result, i) => {
      const [key] = loaders[i]
      if (result.status === 'fulfilled') next[key] = result.value
      else {
        broken.push(key)
        console.error(`Could not load ${key}:`, result.reason)
      }
    })
    setData((prev) => ({ ...prev, ...next }))
    setFailed(broken)
    setLoading(false)
  }, [])

  // Same load-on-mount pattern as every other section page. The rule flags this
  // file because load() sets the loading flag before its first await; the fetch
  // is what makes the state update meaningful, so it is not a cascading render.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load, reload])

  const clearLimit = async (id) => {
    if (!window.confirm(L(null, `Clear the rate limit for ${id}?`, `تمسح حد المعدل لـ ${id}؟`))) return
    try {
      await clearRateLimit(id)
      toast.show(L(null, 'Rate limit cleared', 'حد المعدل اتمسح'))
      setReload((n) => n + 1)
    } catch (e) {
      console.error('Could not clear the rate limit:', e)
      toast.show(e?.message ?? t('error'))
    }
  }

  const { snapshot } = data
  const meta = snapshot?.meta ?? {}
  const flag = snapshot?.flag ?? {}

  return (
    <div className="pa-ops" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      <PageTitle
        title={t('ops')}
        subtitle={L('opsSummary',
          'Server queues, audit trail and the published catalogue state',
          'طوابير السيرفر وسجل التغييرات وحالة الكتالوج المنشور')}
        actions={
          <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
            {L(null, 'Refresh', 'تحديث')}
          </Button>
        }
      />

      {failed.length > 0 && (
        <div className="pa-callout pa-callout--error" role="alert">
          {L(null, 'Could not load:', 'مش قادر يحمل:')} {failed.join(', ')}
          {' · '}
          <button type="button" className="pa-link" onClick={() => setReload((n) => n + 1)}>
            {t('retry')}
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Skeleton variant="line" height={80} />
          <Skeleton count={6} />
        </div>
      ) : (
        <>
          <section className="pa-statgrid" aria-label={L(null, 'Catalogue snapshot', 'نسخة الكتالوج')}>
            <Stat label={L(null, 'Snapshot version', 'نسخة الكتالوج')} value={String(meta.version ?? '—')} />
            <Stat label={L(null, 'Products published', 'منتجات منشورة')} value={String(meta.productCount ?? '—')} />
            <Stat label={L(null, 'Built at', 'آخر بناء')} value={when(meta.builtAt)} />
            <Stat
              label={L(null, 'Needs publish', 'محتاج نشر')}
              value={flag.dirty ? L(null, 'Yes', 'أيوة') : L(null, 'No', 'لأ')}
              tone={flag.dirty ? 'low' : undefined}
            />
          </section>

          <Section
            title={L(null, 'Notification queue', 'طابور الإشعارات')}
            note={L(null, 'New-order notifications waiting for the outbox flusher', 'إشعارات الطلبات الجديدة اللي مستنية الإرسال')}
          >
            {data.outbox.length === 0 ? <Empty /> : (
              <div className="pa-tablebox pa-tablebox--scroll">
                <div className="pa-table pa-table--outbox" role="table" aria-label={L(null, 'Notification queue', 'طابور الإشعارات')}>
                  <Head cols={[
                    L(null, 'Type', 'النوع'),
                    L(null, 'Status', 'الحالة'),
                    L(null, 'Attempts', 'محاولات'),
                    L(null, 'Queued at', 'وقت الإضافة')
                  ]} />
                  {data.outbox.map((row) => (
                    <div key={row.id} className="pa-tr" role="row">
                      <span role="cell">{row.type ?? '—'}</span>
                      <span role="cell">
                        <StatusPill status={OUTBOX_TONE[row.status] ?? 'neutral'} label={row.status ?? '—'} />
                      </span>
                      <span role="cell">{Number(row.attempts ?? 0)}</span>
                      <span role="cell">{when(row.at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section
            title={L(null, 'Rate limits', 'حدود المعدل')}
            note={L(null, 'Keyed by hashed IP or phone; clearing one lifts a false positive', 'مفتوحة بهاش الـ IP أو الموبايل؛ امسح واحد لو اتحط بالغلط')}
          >
            {data.rateLimits.length === 0 ? <Empty /> : (
              <div className="pa-tablebox pa-tablebox--scroll">
                <div className="pa-table pa-table--ratelimits" role="table" aria-label={L(null, 'Rate limits', 'حدود المعدل')}>
                  <Head cols={[
                    L(null, 'Key', 'المفتاح'),
                    L(null, 'Hour', 'الساعة'),
                    L(null, 'Day', 'اليوم'),
                    L(null, 'Resets', 'بيتصفر'),
                    ''
                  ]} />
                  {data.rateLimits.map((row) => (
                    <div key={row.id} className="pa-tr" role="row">
                      <span role="cell" className="pa-ltr pa-subtitle">{row.id}</span>
                      <span role="cell">{Number(row.hour?.count ?? 0)}</span>
                      <span role="cell">{Number(row.day?.count ?? 0)}</span>
                      <span role="cell">{when(row.day?.reset ?? row.hour?.reset)}</span>
                      <span role="cell">
                        <Button variant="outline" size="sm" onClick={() => clearLimit(row.id)}>
                          {L(null, 'Clear', 'امسح')}
                        </Button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section
            title={L(null, 'Duplicate-order pointers', 'مؤشرات تكرار الطلبات')}
            note={L(null, 'Hashed phones only - the number is never stored here', 'هاش الموبايل بس — الرقم نفسه مش متخزن هنا')}
          >
            {data.recent.length === 0 ? <Empty /> : (
              <div className="pa-tablebox pa-tablebox--scroll">
                <div className="pa-table pa-table--logs" role="table" aria-label={L(null, 'Duplicate-order pointers', 'مؤشرات تكرار الطلبات')}>
                  <Head cols={[L(null, 'Phone hash', 'هاش الموبايل'), L(null, 'Last order', 'آخر طلب'), L(null, 'Order', 'الطلب'), L(null, 'Expires', 'ينتهي')]} />
                  {data.recent.map((row) => (
                    <div key={row.id} className="pa-tr" role="row">
                      <span role="cell" className="pa-ltr pa-subtitle">{String(row.id).slice(0, 16)}…</span>
                      <span role="cell">{when(row.at)}</span>
                      <span role="cell" className="pa-ltr">{row.result?.orderNumber ?? '—'}</span>
                      <span role="cell">{when(row.expireAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section
            title={L(null, 'Audit log', 'سجل التغييرات')}
            note={L(null, 'Order, stock and document changes made on the server', 'تغييرات الطلبات والمخزون والمستندات على السيرفر')}
          >
            {data.logs.length === 0 ? <Empty /> : (
              <div className="pa-tablebox pa-tablebox--scroll">
                <div className="pa-table pa-table--logs" role="table" aria-label={L(null, 'Audit log', 'سجل التغييرات')}>
                  <Head cols={[L(null, 'Action', 'الإجراء'), L(null, 'Target', 'الهدف'), L(null, 'By', 'بواسطة'), L(null, 'At', 'الوقت')]} />
                  {data.logs.map((row) => (
                    <div key={row.id} className="pa-tr" role="row">
                      <span role="cell">{row.action ?? '—'}</span>
                      <span role="cell" className="pa-ltr pa-subtitle">{row.target ?? '—'}</span>
                      <span role="cell" className="pa-subtitle">{row.whoEmail ?? row.who ?? '—'}</span>
                      <span role="cell">{when(row.at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section
            title={L(null, 'Stock movements', 'حركات المخزون')}
            note={L(null, 'Why a stock number changed: sale, cancel, return, manual, import', 'ليه رقم المخزون اتغير: بيع، إلغاء، استرجاع، يدوي، استيراد')}
          >
            {data.movements.length === 0 ? <Empty /> : (
              <div className="pa-tablebox pa-tablebox--scroll">
                <div className="pa-table pa-table--movements" role="table" aria-label={L(null, 'Stock movements', 'حركات المخزون')}>
                  <Head cols={[L(null, 'Product / variant', 'المنتج / المقاس'), L(null, 'Change', 'التغيير'), L(null, 'Reason', 'السبب'), L(null, 'At', 'الوقت')]} />
                  {data.movements.map((row) => (
                    <div key={row.id} className="pa-tr" role="row">
                      <span role="cell" className="pa-ltr pa-subtitle">{row.productId ?? '—'}{row.variantId ? ` / ${row.variantId}` : ''}</span>
                      <span role="cell" dir="ltr">{Number(row.delta ?? 0) > 0 ? `+${row.delta}` : row.delta}</span>
                      <span role="cell">{row.reason ?? '—'}</span>
                      <span role="cell">{when(row.at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Section>
        </>
      )}
    </div>
  )
}

function Section({ title, note, children }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="pa-railtitle">
        <h2>{title}</h2>
        {note && <span className="pa-subtitle">{note}</span>}
      </div>
      {children}
    </section>
  )
}

function Head({ cols }) {
  return (
    <div className="pa-tr pa-tr--head" role="row">
      {cols.map((c, i) => (
        <span key={i} role="columnheader">{c}</span>
      ))}
    </div>
  )
}

function Empty() {
  return <p className="pa-subtitle">—</p>
}

function Stat({ label, value, tone }) {
  return (
    <div className="pa-statcard">
      <span className="pa-statcard__head">
        <span className="pa-statcard__label">{label}</span>
      </span>
      <span className={`pa-statcard__value${tone === 'low' ? ' pa-statcard__value--low' : ''}`}>
        {value}
      </span>
    </div>
  )
}
