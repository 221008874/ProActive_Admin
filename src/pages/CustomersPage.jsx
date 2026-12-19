// Customers.
//
// The store has no customer accounts: a customer is the phone number on their
// orders, aggregated here from orders_egp (pure logic in customerLogic.js).
// The only per-customer state the panel can write is the blocklist entry the
// checkout server already checks, keyed by the same phone hash.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Button, EmptyState, ErrorState, Field, PageTitle, Skeleton, StatusPill, formatEGP
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../ui/overlays'
import {
  fetchCustomers, fetchBlockedHashes, phoneHash, setPhoneBlocked
} from '../services/customers'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

const formatDate = (ms, lang) =>
  ms
    ? new Date(ms).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
        day: 'numeric', month: 'short', year: 'numeric'
      })
    : '—'

// Stored numbers are local (01x...); wa.me wants the country code and no
// leading zero.
const whatsappFor = (phone) => {
  const digits = String(phone).replace(/\D/g, '')
  return digits.startsWith('0') ? `https://wa.me/20${digits.slice(1)}` : `https://wa.me/${digits}`
}

export default function CustomersPage() {
  const { t, lang } = useLanguage()
  const { currentUser } = useAuth()
  const toast = useToast()
  const L = label(t, lang)

  const [customers, setCustomers] = useState([])
  const [hashes, setHashes] = useState({})
  const [blocked, setBlocked] = useState(() => new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [list, blockedHashes] = await Promise.all([fetchCustomers(), fetchBlockedHashes()])
      // Hash once per customer so a row's blocked state is a set lookup.
      const pairs = await Promise.all(list.map(async (c) => [c.phone, await phoneHash(c.phone)]))
      setCustomers(list)
      setHashes(Object.fromEntries(pairs))
      setBlocked(blockedHashes)
    } catch (e) {
      console.error('Could not load customers:', e)
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, reload])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return customers
    return customers.filter((c) =>
      c.phone.includes(q) || String(c.name ?? '').toLowerCase().includes(q)
    )
  }, [customers, query])

  const isBlocked = (phone) => blocked.has(hashes[phone])

  const totals = useMemo(() => ({
    spend: customers.reduce((sum, c) => sum + c.spend, 0),
    blocked: customers.filter((c) => blocked.has(hashes[c.phone])).length
  }), [customers, blocked, hashes])

  const toggleBlock = async (customer) => {
    const currently = isBlocked(customer.phone)
    let reason = ''
    if (!currently) {
      const answer = window.prompt(
        L(null, 'Reason for blocking (shown to the customer):', 'سبب الحظر (بيظهر للعميل):'),
        ''
      )
      if (answer === null) return
      reason = answer
    }
    try {
      await setPhoneBlocked(customer.phone, !currently, {
        reason,
        by: currentUser?.email ?? null
      })
      setBlocked((prev) => {
        const next = new Set(prev)
        if (currently) next.delete(hashes[customer.phone])
        else next.add(hashes[customer.phone])
        return next
      })
      toast.show(currently
        ? L(null, 'Customer unblocked', 'العميل اتفك الحظر عنه')
        : L(null, 'Customer blocked', 'العميل اتحظر'))
    } catch (e) {
      console.error('Could not change the block state:', e)
      toast.show(e?.message ?? t('error'))
    }
  }

  return (
    <div className="pa-customers">
      <PageTitle
        title={t('customers')}
        subtitle={L('customersSummary',
          '{n} customer(s) · {blocked} blocked',
          '{n} عميل · {blocked} محظور')
          .replace('{n}', customers.length)
          .replace('{blocked}', totals.blocked)}
        actions={
          <div className="pa-field" style={{ minWidth: 240 }}>
            <Field
              id="cust-search"
              label={t('search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={L(null, 'Phone or name', 'رقم الموبايل أو الاسم')}
            />
          </div>
        }
      />

      {loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Skeleton variant="line" height={60} />
          <Skeleton count={6} />
        </div>
      )}

      {!loading && error && (
        <ErrorState
          title={L('loadFailed', 'Could not load customers', 'تحميل العملاء فشل')}
          onRetry={() => setReload((n) => n + 1)}
          retryLabel={L('retry', 'Try again', 'جرب تاني')}
        />
      )}

      {!loading && !error && shown.length === 0 && (
        <EmptyState
          title={customers.length === 0
            ? L(null, 'No customers yet', 'مفيش عملاء لسه')
            : L(null, 'Nothing matched', 'مفيش نتائج')}
          body={customers.length === 0
            ? L(null, 'A customer appears here after their first order.', 'العميل بيظهر هنا بعد أول طلب.')
            : L(null, 'Try another phone number or name.', 'جرب رقم أو اسم تاني.')}
          actionLabel={query ? L(null, 'Clear search', 'امسح البحث') : undefined}
          onAction={query ? () => setQuery('') : undefined}
        />
      )}

      {!loading && !error && shown.length > 0 && (
        <div className="pa-tablebox">
          <div className="pa-table pa-table--customers" role="table" aria-label={t('customers')}>
            <div className="pa-tr pa-tr--head" role="row">
              <span role="columnheader">{L(null, 'Customer', 'العميل')}</span>
              <span role="columnheader">{L(null, 'Governorate', 'المحافظة')}</span>
              <span role="columnheader">{L(null, 'Orders', 'الطلبات')}</span>
              <span role="columnheader">{L(null, 'Spent', 'المدفوع')}</span>
              <span role="columnheader">{L(null, 'Last order', 'آخر طلب')}</span>
              <span role="columnheader">{L(null, 'Actions', 'إجراءات')}</span>
            </div>

            {shown.map((c) => {
              const blockedNow = isBlocked(c.phone)
              return (
                <div key={c.phone} className="pa-tr" role="row">
                  <span role="cell">
                    <b>{c.name || '—'}</b>
                    <br />
                    <span className="pa-subtitle pa-ltr">{c.phone}</span>
                  </span>
                  <span role="cell">{c.governorate || '—'}</span>
                  <span role="cell">{c.orders}</span>
                  <span role="cell"><bdi>{formatEGP(c.spend, lang)}</bdi></span>
                  <span role="cell">{formatDate(c.lastOrderAt, lang)}</span>
                  <span role="cell" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <StatusPill status={blockedNow ? 'cancelled' : 'delivered'}
                      label={blockedNow ? L(null, 'Blocked', 'محظور') : L(null, 'Active', 'نشط')} />
                    <Button variant="outline" size="sm" onClick={() => toggleBlock(c)}>
                      {blockedNow ? L(null, 'Unblock', 'فك الحظر') : L(null, 'Block', 'احظر')}
                    </Button>
                    <a className="pa-btn pa-btn--outline pa-btn--sm" href={whatsappFor(c.phone)}
                      target="_blank" rel="noopener noreferrer">
                      WhatsApp
                    </a>
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {!loading && !error && customers.length > 0 && (
        <p className="pa-subtitle">
          {L(null, 'Total collected (excluding cancelled and returned orders):', 'إجمالي المدفوع (بدون الطلبات الملغية والمرتجعة):')}{' '}
          <bdi>{formatEGP(totals.spend, lang)}</bdi>
        </p>
      )}
    </div>
  )
}
