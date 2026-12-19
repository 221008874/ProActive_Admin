// Reports.
//
// Everything here is derived, never re-scanned: stats_daily is written by the
// Store's nightly rollup cron, and the product counters (soldCount/totalStock)
// are maintained by the order path. The panel only aggregates and formats.
//
// The range filter applies to the daily figures and coupon redemptions. Best
// sellers come from the product counters, which are lifetime totals - labelled
// as such so the two numbers are never read as the same period.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Button, EmptyState, ErrorState, PageTitle, Select, Skeleton, formatEGP, loc
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { fetchStatsDaily } from '../services/reports'
import { fetchAllProducts } from '../services/products'
import { couponTotals, statsToCsv, summarize, withinDays } from '../services/reportLogic'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

const RANGES = [
  { value: '7', en: 'Last 7 days', ar: 'آخر 7 أيام' },
  { value: '30', en: 'Last 30 days', ar: 'آخر 30 يوم' },
  { value: '90', en: 'Last 90 days', ar: 'آخر 90 يوم' },
  { value: '0', en: 'All time', ar: 'كل الفترة' }
]

const formatDay = (key, lang) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(key)) ? new Date(`${key}T00:00:00`) : null
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : String(key ?? '—')
}

function downloadCsv(name, text) {
  // The BOM keeps Excel from reading Arabic labels as mojibake.
  const blob = new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export default function ReportsPage() {
  const { t, lang } = useLanguage()
  const L = label(t, lang)

  const [stats, setStats] = useState([])
  const [products, setProducts] = useState([])
  const [days, setDays] = useState('30')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [daily, list] = await Promise.all([
        fetchStatsDaily(),
        fetchAllProducts().catch(() => [])
      ])
      setStats(daily)
      setProducts(list)
    } catch (e) {
      console.error('Could not load reports:', e)
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, reload])

  const selected = useMemo(() => withinDays(stats, Number(days) || 0), [stats, days])
  const totals = useMemo(() => summarize(selected), [selected])
  const couponRows = useMemo(() => couponTotals(selected), [selected])
  const bestSellers = useMemo(
    () => products
      .filter((p) => Number(p.soldCount ?? 0) > 0)
      .sort((a, b) => Number(b.soldCount ?? 0) - Number(a.soldCount ?? 0))
      .slice(0, 10),
    [products]
  )

  const exportCsv = () => {
    downloadCsv(`stats-${new Date().toISOString().slice(0, 10)}.csv`, statsToCsv(selected))
  }

  return (
    <div className="pa-reports" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <PageTitle
        title={t('reports')}
        subtitle={L('reportsSummary',
          'Daily figures from the store rollup · best sellers are lifetime counters',
          'أرقام يومية من تجميع المتجر · الأكثر مبيعاً عدادات تراكمية')}
        actions={
          <>
            <Select
              id="rep-range"
              className="pa-field"
              admin
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-label={L(null, 'Date range', 'الفترة')}
            >
              {RANGES.map((r) => (
                <option key={r.value} value={r.value}>{lang === 'ar' ? r.ar : r.en}</option>
              ))}
            </Select>
            <Button variant="outline" onClick={exportCsv} disabled={selected.length === 0}>
              {L(null, 'Export CSV', 'تصدير CSV')}
            </Button>
          </>
        }
      />

      {loading && (
        <div className="pa-statgrid" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <div className="pa-statcard" key={i}>
              <Skeleton variant="line" width="50%" height={12} />
              <Skeleton variant="line" width="40%" height={32} />
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="pa-sectioncard" style={{ padding: 48, textAlign: 'center' }}>
          <ErrorState title={t('error')} onRetry={() => setReload((n) => n + 1)} retryLabel={t('retry')} />
        </div>
      )}

      {!loading && !error && (
        <>
          <section className="pa-statgrid" aria-label={t('reports')}>
            <StatCard label={L(null, 'Revenue', 'الإيرادات')} value={formatEGP(totals.revenue, lang)} />
            <StatCard label={t('orders')} value={String(totals.orders)} />
            <StatCard label={L(null, 'Cancelled', 'ملغية')} value={String(totals.cancelled)} tone="low" />
            <StatCard
              label={L(null, 'Average order', 'متوسط الطلب')}
              value={formatEGP(totals.averageOrder, lang)}
            />
          </section>

          {stats.length === 0 && bestSellers.length === 0 ? (
            <EmptyState
              title={L(null, 'No figures yet', 'مفيش أرقام لسه')}
              body={L(null,
                'The nightly rollup writes them after the first day of orders.',
                'التجميع الليلي بيكتبها بعد أول يوم طلبات.')}
            />
          ) : (
            <div className="pa-split pa-split--2-1">
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="pa-railtitle">
                  <h2>{L(null, 'Daily figures', 'الأرقام اليومية')}</h2>
                  <span className="pa-subtitle">
                    {L(null, '{n} day(s)', '{n} يوم').replace('{n}', selected.length)}
                  </span>
                </div>
                <div className="pa-tablebox pa-tablebox--scroll">
                  <div className="pa-table pa-table--reports" role="table" aria-label={L(null, 'Daily figures', 'الأرقام اليومية')}>
                    <div className="pa-tr pa-tr--head" role="row">
                      <span role="columnheader">{L(null, 'Day', 'اليوم')}</span>
                      <span role="columnheader">{t('orders')}</span>
                      <span role="columnheader">{L(null, 'Cancelled', 'ملغية')}</span>
                      <span role="columnheader">{L(null, 'Revenue', 'الإيرادات')}</span>
                      <span role="columnheader">{L(null, 'Items', 'القطع')}</span>
                    </div>
                    {selected.map((row) => (
                      <div key={row.key} className="pa-tr" role="row">
                        <span role="cell">{formatDay(row.key, lang)}</span>
                        <span role="cell">{Number(row.orders ?? 0)}</span>
                        <span role="cell">{Number(row.cancelled ?? 0)}</span>
                        <span role="cell"><bdi>{formatEGP(Number(row.revenue ?? 0), lang)}</bdi></span>
                        <span role="cell">{Number(row.items ?? 0)}</span>
                      </div>
                    ))}
                    {selected.length === 0 && (
                      <div className="pa-tr" role="row">
                        <span role="cell" className="pa-subtitle">
                          {L(null, 'Nothing in this range.', 'مفيش حاجة في الفترة دي.')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {couponRows.length > 0 && (
                  <>
                    <div className="pa-railtitle">
                      <h2>{L(null, 'Coupon redemptions', 'استخدامات الكوبونات')}</h2>
                    </div>
                    <div className="pa-tablebox">
                      <div className="pa-table pa-table--compact" role="table" aria-label={L(null, 'Coupon redemptions', 'استخدامات الكوبونات')}>
                        {couponRows.map((c) => (
                          <div key={c.code} className="pa-tr" role="row">
                            <span role="cell" className="pa-ltr">{c.code}</span>
                            <span role="cell">{c.redemptions}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </section>

              <aside style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="pa-railtitle">
                  <h2>{L(null, 'Best sellers', 'الأكثر مبيعاً')}</h2>
                  <span className="pa-subtitle">{L(null, 'Lifetime', 'تراكمي')}</span>
                </div>
                {bestSellers.length === 0 ? (
                  <p className="pa-subtitle">{L(null, 'No sales counted yet.', 'مفيش مبيعات متسجلة لسه.')}</p>
                ) : (
                  <div className="pa-rowlist">
                    {bestSellers.map((p) => (
                      <div className="pa-rowlist__row" key={p.id}>
                        <div style={{ minWidth: 0 }}>
                          <p className="pa-rowlist__title">{loc(p.title, lang)}</p>
                          <p className="pa-rowlist__meta">
                            {L(null, 'sold', 'اتباع')}: {Number(p.soldCount ?? 0)} · {L(null, 'stock', 'المخزون')}: {Number(p.totalStock ?? 0)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function StatCard({ label, value, tone }) {
  return (
    <div className="pa-statcard">
      <span className="pa-statcard__head">
        <span className="pa-statcard__label">{label}</span>
      </span>
      <span className={`pa-statcard__value${tone === 'low' ? ' pa-statcard__value--low' : ''}`} dir="ltr">
        {value}
      </span>
    </div>
  )
}
