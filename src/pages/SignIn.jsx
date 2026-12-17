// src/pages/SignIn.jsx
//
// The only unauthenticated screen. Localised: the store owner's browser may be
// in Arabic, and a login form they cannot read is a support call.

import { useState } from 'react'
import { signInWithEmailAndPassword } from 'firebase/auth'
import { auth } from '../services/firebase'
import { useNavigate } from 'react-router-dom'
import { useLanguage } from '../context/LanguageContext'
import { Button, Field } from '../ui'

const AUTH_ERROR_KEY = {
  'auth/user-not-found': 'accountNotFound',
  'auth/wrong-password': 'wrongPassword',
  'auth/invalid-email': 'invalidEmail'
}

export default function SignIn() {
  const { t, lang, toggleLanguage } = useLanguage()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      await signInWithEmailAndPassword(auth, email, password)
      navigate('/dashboard')
    } catch (err) {
      console.error(err)
      setError(t(AUTH_ERROR_KEY[err.code] ?? 'invalidCredentials'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="pa-auth">
      <div className="pa-auth__bar">
        <span aria-hidden="true" />
        <button type="button" className="pa-btn pa-btn--outline pa-btn--compact" onClick={toggleLanguage}>
          {lang === 'ar' ? 'English' : 'العربية'}
        </button>
      </div>

      <div className="pa-auth__col">
        <div className="pa-auth__brand">
          <div className="pa-logo">PROACTIVE</div>
          <small>{t('admin')}</small>
        </div>

        <section className="pa-auth__card">
          <header style={{ marginBottom: 24 }}>
            <h1 style={{ fontSize: 28, lineHeight: '32px' }}>{t('signInTitle')}</h1>
            <p className="pa-subtitle" style={{ marginTop: 4 }}>{t('signInSubtitle')}</p>
          </header>

          {error && (
            <div className="pa-callout pa-callout--error" role="alert" style={{ marginBottom: 24 }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Field
              id="si-email"
              label={t('email')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@proactivefashion.eg"
              autoComplete="email"
              required
            />
            <Field
              id="si-password"
              label={t('password')}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />
            <Button type="submit" size="lg" block disabled={loading}>
              {loading ? t('signingIn') : t('signIn')}
            </Button>
          </form>
        </section>
      </div>
    </main>
  )
}
