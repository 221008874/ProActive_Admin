// Operations — the two settings that change what a shopper pays.
//
// Free shipping threshold and the WhatsApp number in one card; the 27
// governorates below, each with its shipping cost, its own minimum order and
// an on/off switch.
//
// Everything saves on blur, not on a form submit: the owner edits one cell,
// tabs to the next, and the value is already stored. A "Saved" tick confirms
// it and then fades, so a save that fails is noticed.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Button, ErrorState, Field, PageTitle, Skeleton
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useToast } from '../ui/overlays'
import { rebuildCatalog } from '../services/catalog'
import { loc } from '../ui'
import {
  fetchGovernorates, saveGovernorate, ensureGovernorates,
  fetchSettings, saveSettings
} from '../services/settings'
import { EGYPT_GOVERNORATES } from '../config/egypt'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

export default function OperationsPage() {
  const { t, lang } = useLanguage()
  const toast = useToast()
  const L = label(t, lang)
  // Passed to each cell so the confirmation follows the language toggle.
  const savedLabel = t('saved')

  const [govs, setGovs] = useState([])
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [publishing, setPublishing] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)

  // Store settings form state
  const [freeShippingThreshold, setFreeShippingThreshold] = useState('')
  const [whatsapp, setWhatsapp] = useState('')

  const publishCatalog = async () => {
    setPublishing(true)
    try {
      const result = await rebuildCatalog()
      toast.show(L('published', `Catalogue published (v${result.version}, ${result.productCount} products)`,
        `الكتالوج اتنشر (نسخة ${result.version}، ${result.productCount} منتج)`))
    } catch (e) {
      console.error('Could not rebuild the catalogue:', e)
      toast.show(e?.code === 'STORE_API_NOT_CONFIGURED'
        ? L('apiNotConfigured', 'The store API URL is not configured.', 'رابط متجر الـ API مش مضبوط.')
        : e?.message ?? t('error'))
    } finally {
      setPublishing(false)
    }
  }


  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // A project that never seeded its governorates gets them now, rather
      // than an empty table the owner has to fill in one row at a time.
      await ensureGovernorates(EGYPT_GOVERNORATES).catch((e) => console.warn('seed skipped:', e))
      const [list, general] = await Promise.all([fetchGovernorates(), fetchSettings()])
      setGovs(list)
      setSettings(general)
      // Initialize form fields from loaded settings
      setFreeShippingThreshold(general.freeShippingThreshold ?? 800)
      setWhatsapp(general.whatsapp ?? '')
    } catch (e) {
      console.error('Could not load operations settings:', e)
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, reload])

  const saveGeneral = async (patch) => {
    try {
      const next = await saveSettings(patch)
      setSettings(next)
      toast.show(t('saved'))
    } catch (e) {
      console.error('Could not save settings:', e)
      toast.show(e?.message ?? t('error'))
      throw e
    }
  }

  const saveStoreSettings = async () => {
    setSavingSettings(true)
    try {
      await saveGeneral({
        freeShippingThreshold: Number(freeShippingThreshold),
        whatsapp: whatsapp
      })
      toast.show(t('saved'))
    } catch (e) {
      console.error('Could not save store settings:', e)
    } finally {
      setSavingSettings(false)
    }
  }

  const saveGov = async (id, patch) => {
    try {
      const next = await saveGovernorate(id, patch)
      setGovs((prev) => prev.map((g) => (g.id === id ? { ...g, ...next } : g)))
    } catch (e) {
      console.error('Could not save governorate:', e)
      toast.show(e?.message ?? t('error'))
      throw e
    }
  }

  const activeCount = useMemo(() => govs.filter((g) => g.active !== false).length, [govs])

  return (
    <div className="pa-operations">
      <PageTitle
        title={t('operations')}
        subtitle={L('governorateSummary', '{n} of {total} active', '{n} من {total} مُفعّلة')
          .replace('{n}', activeCount)
          .replace('{total}', govs.length || 27)}
      />

      {loading && <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Skeleton variant="line" height={80} />
        <Skeleton count={6} />
      </div>}

      {!loading && error && (
        <ErrorState title={t('error')} onRetry={() => setReload((n) => n + 1)} retryLabel={t('retry')} />
      )}

      {!loading && !error && settings && (
        <>
          <div className="pa-split pa-split--2-1">
            <section className="pa-sectioncard">
              <div className="pa-sectioncard__head">
                <h2 style={{ fontSize: 20, lineHeight: '26px' }}>{t('storeSettings')}</h2>
              </div>
              <div className="pa-sectioncard__body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="pa-editor__row">
                  <Field
                    id="fs-threshold"
                    label={t('freeShippingFrom')}
                    type="number"
                    min="0"
                    step="1"
                    value={freeShippingThreshold}
                    onChange={(e) => setFreeShippingThreshold(e.target.value)}
                    suffix="ج.م"
                  />
                  <Field
                    id="whatsapp-number"
                    label={t('whatsappNumber')}
                    type="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    inputMode="tel"
                    dir="ltr"
                  />
                </div>
                <p className="pa-subtitle">
                  {L('settingsLabels', 'Free shipping threshold, and the WhatsApp number shown to customers.',
                    'حد الشحن المجاني، ورقم الواتساب اللي بيظهر للعملاء.')}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button onClick={saveStoreSettings} disabled={savingSettings}>
                    {savingSettings ? L('saving', 'Saving…', 'جاري الحفظ…') : t('saveSettings')}
                  </Button>
                </div>
              </div>
            </section>

            {/* Publishing is on demand, not only on the 04:00 schedule: after
                editing a product the shop keeps serving the old snapshot until
                something rebuilds it, and a wrong price reaching a customer is
                not something to discover the next morning. */}
            <section className="pa-sectioncard pa-sectioncard--stone">
              <div style={{
                padding: 24, height: '100%', display: 'flex', flexDirection: 'column',
                justifyContent: 'space-between', gap: 16
              }}>
                <div>
                  <h2 style={{ fontSize: 20, lineHeight: '26px' }}>{t('catalogue')}</h2>
                  <p className="pa-subtitle" style={{ marginTop: 4 }}>
                    {L('catalogueExplain',
                      'The shop reads a pre-built catalogue. Rebuild it after adding or editing a product so the storefront shows the change immediately.',
                      'المتجر بيقرأ نسخة جاهزة من الكتالوج. اعمل تحديث بعد إضافة أو تعديل منتج عشان المتجر يظهر التغيير فوراً.')}
                  </p>
                </div>
                <Button onClick={publishCatalog} disabled={publishing} block>
                  {publishing ? t('publishing') : t('publishChanges')}
                </Button>
              </div>
            </section>
          </div>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="pa-railtitle">
              <h2>{t('governorates')}</h2>
              <span className="pa-subtitle">{L('editsSaveOnBlur', 'Edits save on blur', 'التعديلات تُحفظ عند مغادرة الحقل')}</span>
            </div>
            <div className="pa-tablebox pa-tablebox--scroll">
              <div className="pa-table pa-table--govs" role="table" aria-label={t('governorates')}>
                <div className="pa-tr pa-tr--head" role="row">
                  <span role="columnheader">{t('governorateName')}</span>
                  <span role="columnheader">{t('shippingCost')}</span>
                  <span role="columnheader">{t('minOrder')}</span>
                  <span role="columnheader">{t('active')}</span>
                </div>
                {govs.map((g) => (
                  <div key={g.id} className="pa-tr" role="row">
                    <span role="cell">
                      {loc(g.name, lang)}
                      <br />
                      <span className="pa-subtitle pa-ltr">{g.id}</span>
                    </span>
                    <span role="cell">
                      <SettingCell
                        value={g.cost}
                        onSave={(v) => saveGov(g.id, { cost: v })}
                        ariaLabel={`${t('shippingCost')} ${loc(g.name, lang)}`}
                        savedLabel={savedLabel}
                      />
                    </span>
                    <span role="cell">
                      <SettingCell
                        value={g.minOrder ?? 0}
                        onSave={(v) => saveGov(g.id, { minOrder: v })}
                        ariaLabel={`${t('minOrder')} ${loc(g.name, lang)}`}
                        savedLabel={savedLabel}
                      />
                    </span>
                    <span role="cell">
                      <Toggle
                        on={g.active !== false}
                        onChange={(on) => saveGov(g.id, { active: on })}
                        label={`${t('active')} ${loc(g.name, lang)}`}
                      />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

/**
 * A number cell in a table that saves on blur.
 *
 * The owner edits shipping cost and minimum order dozens of times in a row, so
 * there is no Save button per row: focus out (or Enter) commits, and the cell
 * says "Saved" once the write lands. A number input, not a text one, so the
 * browser rejects the letters that would otherwise be coerced to NaN and
 * written to Firestore as a string.
 */
function SettingCell({ value, onSave, ariaLabel, savedLabel }) {
  const [draft, setDraft] = useState(String(value ?? 0));
  const [saved, setSaved] = useState(false);
  // Re-sync when the row's stored value changes underneath us (a concurrent
  // edit, or the reload after our own save), but not while the owner is typing.
  useEffect(() => {
    if (Number(draft) !== Number(value)) setDraft(String(value ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const commit = async () => {
    const next = Math.max(0, Number(draft) || 0);
    setDraft(String(next));
    if (next === Number(value ?? 0)) return;
    await onSave(next);
    setSaved(true);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <input
        type="number"
        min="0"
        step="1"
        className="pa-input pa-input--admin"
        style={{ width: 84 }}
        value={draft}
        aria-label={ariaLabel}
        onChange={(e) => { setDraft(e.target.value); setSaved(false) }}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      {saved && <span className="pa-subtitle" role="status">{savedLabel}</span>}
    </span>
  );
}

/** A switch that reads as a switch but is a real checkbox underneath. */
function Toggle({ on, onChange, label }) {
  return (
    <label className="pa-switch">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="pa-switch__track" aria-hidden="true"><span className="pa-switch__thumb" /></span>
    </label>
  )
}