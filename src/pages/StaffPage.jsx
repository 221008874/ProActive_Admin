// Team & roles.
//
// The `admin` custom claim is the only role in this project and it can only be
// set with the Admin SDK, so this page talks to the Store's /api/admin/users
// route rather than writing Firestore. A change reaches the person's session on
// their next sign-in (the claim is baked into the ID token), which the page
// says out loud.

import { useCallback, useEffect, useState } from 'react'
import {
  Button, EmptyState, ErrorState, PageTitle, Skeleton, StatusPill
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../ui/overlays'
import { storeApi } from '../services/storeApi'
import { fetchStaff, setAdminClaim } from '../services/staff'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

const when = (value, lang) => {
  if (!value) return '—'
  return new Date(value).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric'
  })
}

export default function StaffPage() {
  const { t, lang } = useLanguage()
  const { currentUser } = useAuth()
  const toast = useToast()
  const L = label(t, lang)

  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busyUid, setBusyUid] = useState(null)
  const [reload, setReload] = useState(0)

  const configured = storeApi.isConfigured()

  const load = useCallback(async () => {
    if (!configured) { setLoading(false); return }
    setLoading(true)
    setError(null)
    try {
      setUsers(await fetchStaff())
    } catch (e) {
      console.error('Could not load staff:', e)
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [configured])

  useEffect(() => { load() }, [load, reload])

  const change = async (user, grant) => {
    const who = user.email ?? user.uid
    const question = grant
      ? L(null, `Give ${who} admin access?`, `تدّي ${who} صلاحية أدمن؟`)
      : L(null, `Remove admin access from ${who}?`, `تشيل صلاحية الأدمن من ${who}؟`)
    if (!window.confirm(question)) return

    setBusyUid(user.uid)
    try {
      await setAdminClaim(user.uid, grant)
      toast.show(grant
        ? L(null, 'Admin access granted. They must sign in again.', 'الصلاحية اتدت. لازم يعمل تسجيل دخول تاني.')
        : L(null, 'Admin access removed.', 'الصلاحية اتشالت.'))
      setReload((n) => n + 1)
    } catch (e) {
      console.error('Could not change the admin claim:', e)
      toast.show(e?.message ?? t('error'))
    } finally {
      setBusyUid(null)
    }
  }

  return (
    <div className="pa-staff" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <PageTitle
        title={t('staff')}
        subtitle={L('staffSummary',
          'Who can open this panel. Access is the admin claim on the Firebase account.',
          'مين يقدر يفتح اللوحة دي. الصلاحية هي claim الأدمن على حساب Firebase.')}
      />

      {!configured && (
        <div className="pa-sectioncard pa-sectioncard--stone">
          <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ fontSize: 20, lineHeight: '26px' }}>
              {L(null, 'Store API not configured', 'رابط متجر الـ API مش مضبوط')}
            </h2>
            <p className="pa-subtitle">
              {L(null,
                'Set VITE_STORE_API_BASE to the deployed store URL. Changing roles needs the server\u2019s Admin SDK.',
                'اضبط VITE_STORE_API_BASE على رابط المتجر المنشور. تغيير الصلاحيات محتاج Admin SDK على السيرفر.')}
            </p>
          </div>
        </div>
      )}

      {configured && loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Skeleton variant="line" height={60} />
          <Skeleton count={5} />
        </div>
      )}

      {configured && !loading && error && (
        <ErrorState
          title={L('loadFailed', 'Could not load the team', 'تحميل الفريق فشل')}
          body={L('checkConnection', 'Check your connection and try again.', 'راجع الاتصال وجرب تاني.')}
          onRetry={() => setReload((n) => n + 1)}
          retryLabel={L('retry', 'Try again', 'جرب تاني')}
        />
      )}

      {configured && !loading && !error && users.length === 0 && (
        <EmptyState
          title={L(null, 'No accounts yet', 'مفيش حسابات لسه')}
          body={L(null, 'Create the account in Firebase Auth, then grant it access here.',
            'اعمل الحساب في Firebase Auth وبعدين ادي له الصلاحية هنا.')}
        />
      )}

      {configured && !loading && !error && users.length > 0 && (
        <>
          <div className="pa-tablebox">
            <div className="pa-table pa-table--staff" role="table" aria-label={t('staff')}>
              <div className="pa-tr pa-tr--head" role="row">
                <span role="columnheader">{L(null, 'Account', 'الحساب')}</span>
                <span role="columnheader">{L(null, 'Role', 'الصلاحية')}</span>
                <span role="columnheader">{L(null, 'Last sign-in', 'آخر دخول')}</span>
                <span role="columnheader">{L(null, 'Action', 'إجراء')}</span>
              </div>
              {users.map((user) => {
                const isSelf = user.uid === currentUser?.uid
                return (
                  <div key={user.uid} className="pa-tr" role="row">
                    <span role="cell">
                      <b>{user.email ?? user.uid}</b>
                      <br />
                      <span className="pa-subtitle pa-ltr">{user.uid}</span>
                    </span>
                    <span role="cell">
                      <StatusPill
                        status={user.admin ? 'delivered' : 'neutral'}
                        label={user.admin ? L(null, 'Admin', 'أدمن') : L(null, 'No access', 'بدون صلاحية')}
                      />
                    </span>
                    <span role="cell">{when(user.lastSignInAt, lang)}</span>
                    <span role="cell">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyUid === user.uid || (user.admin && isSelf)}
                        onClick={() => change(user, !user.admin)}
                      >
                        {busyUid === user.uid
                          ? L(null, 'Saving…', 'جاري الحفظ…')
                          : user.admin
                            ? L(null, 'Revoke', 'شيل الصلاحية')
                            : L(null, 'Grant admin', 'ادّي صلاحية')}
                      </Button>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
          <p className="pa-subtitle">
            {L(null,
              'A role change applies the next time that person signs in. You cannot revoke your own access.',
              'تغيير الصلاحية بيسري مع تسجيل الدخول الجاي. مش تقدر تشيل صلاحيتك انت.')}
          </p>
        </>
      )}
    </div>
  )
}
