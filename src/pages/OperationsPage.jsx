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
  Button, Checkbox, ErrorState, Field, IconPlus, IconTrash, PageTitle, Skeleton
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useToast } from '../ui/overlays'
import { rebuildCatalog } from '../services/catalog'
import { loc } from '../ui'
import {
  fetchGovernorates, saveGovernorate, ensureGovernorates,
  fetchSettings, saveSettings, fetchTaxonomy, saveTaxonomy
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
  const [ordersOpen, setOrdersOpen] = useState(true)
  const [minimumOrder, setMinimumOrder] = useState('')
  const [announcementAr, setAnnouncementAr] = useState('')
  const [announcementEn, setAnnouncementEn] = useState('')
  const [highValue, setHighValue] = useState('')
  const [rateIpHour, setRateIpHour] = useState('')
  const [rateIpDay, setRateIpDay] = useState('')
  const [ratePhoneDay, setRatePhoneDay] = useState('')

  // Taxonomy: the size/colour vocabulary the shop filters offer.
  const [taxSizes, setTaxSizes] = useState('')
  const [taxColors, setTaxColors] = useState([])
  const [savingTaxonomy, setSavingTaxonomy] = useState(false)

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
      const [list, general, taxonomy] = await Promise.all([fetchGovernorates(), fetchSettings(), fetchTaxonomy()])
      setGovs(list)
      setSettings(general)
      // Initialize form fields from loaded settings
      setFreeShippingThreshold(general.freeShippingThreshold ?? 800)
      setWhatsapp(general.whatsapp ?? '')
      // The kill switch the server refuses orders on (false = closed).
      setOrdersOpen(general.ordersOpen !== false)
      setMinimumOrder(general.minimumOrderAmount ?? 0)
      const ann = general.announcement
      setAnnouncementAr(typeof ann === 'object' ? ann?.ar ?? '' : (typeof ann === 'string' ? ann : ''))
      setAnnouncementEn(typeof ann === 'object' ? ann?.en ?? '' : '')
      setHighValue(general.highValueThreshold ?? 0)
      setRateIpHour(general.rateLimits?.perIpHour ?? '')
      setRateIpDay(general.rateLimits?.perIpDay ?? '')
      setRatePhoneDay(general.rateLimits?.perPhoneDay ?? '')
      setTaxSizes((taxonomy.sizes ?? []).join(', '))
      setTaxColors((taxonomy.colors ?? []).map((c) => ({
        id: c.id ?? '', ar: c.name?.ar ?? '', en: c.name?.en ?? '', hex: c.hex ?? '#121212'
      })))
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
      const patch = {
        freeShippingThreshold: Number(freeShippingThreshold),
        whatsapp,
        ordersOpen,
        minimumOrderAmount: Number(minimumOrder) || 0,
        announcement: { ar: announcementAr.trim(), en: announcementEn.trim() }
      }
      // Only write a limit the owner actually set: a 0 would override the
      // server's default and rate-limit every shopper (count >= 0).
      const rateLimits = {}
      if (Number(rateIpHour) > 0) rateLimits.perIpHour = Number(rateIpHour)
      if (Number(rateIpDay) > 0) rateLimits.perIpDay = Number(rateIpDay)
      if (Number(ratePhoneDay) > 0) rateLimits.perPhoneDay = Number(ratePhoneDay)
      if (Object.keys(rateLimits).length) patch.rateLimits = rateLimits
      if (Number(highValue) > 0) patch.highValueThreshold = Number(highValue)

      await saveGeneral(patch)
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

  const saveTaxonomySettings = async () => {
    setSavingTaxonomy(true)
    try {
      await saveTaxonomy({
        sizes: taxSizes.split(',').map((s) => s.trim()).filter(Boolean),
        colors: taxColors
          .map((c) => ({
            id: String(c.id).trim(),
            name: { ar: String(c.ar ?? '').trim(), en: String(c.en ?? '').trim() },
            hex: String(c.hex ?? '').trim() || '#121212'
          }))
          .filter((c) => c.id)
      })
      toast.show(t('saved'))
    } catch (e) {
      console.error('Could not save taxonomy:', e)
      toast.show(e?.message ?? t('error'))
    } finally {
      setSavingTaxonomy(false)
    }
  }

  const setColor = (index, key, value) =>
    setTaxColors((prev) => prev.map((c, i) => (i === index ? { ...c, [key]: value } : c)))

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
                <div className="pa-editor__row">
                  <Field
                    id="fs-min-order"
                    label={L(null, 'Minimum order (EGP)', 'الحد الأدنى للطلب (ج.م)')}
                    type="number" min="0" step="1"
                    value={minimumOrder}
                    onChange={(e) => setMinimumOrder(e.target.value)}
                    suffix="ج.م"
                    hint={L(null, 'Used when a governorate has no minimum of its own.', 'بيستخدم لو المحافظة ملهاش حد أدنى خاص.')}
                  />
                  <Field
                    id="fs-high-value"
                    label={L(null, 'High-value flag (EGP)', 'حد الطلب الكبير (ج.م)')}
                    type="number" min="0" step="1"
                    value={highValue}
                    onChange={(e) => setHighValue(e.target.value)}
                    suffix="ج.م"
                    hint={L(null, 'Orders at or above this are flagged for review.', 'الطلبات من الرقم ده وطالع بتتحط للمراجعة.')}
                  />
                </div>
                <div className="pa-editor__row">
                  <Field id="ann-ar" label={L(null, 'Announcement (AR)', 'الإعلان (عربي)')}
                    value={announcementAr} dir="rtl"
                    onChange={(e) => setAnnouncementAr(e.target.value)} />
                  <Field id="ann-en" label={L(null, 'Announcement (EN)', 'الإعلان (إنجليزي)')}
                    value={announcementEn}
                    onChange={(e) => setAnnouncementEn(e.target.value)} />
                </div>
                <div className="pa-editor__row">
                  <Field id="rate-ip-hour" label={L(null, 'Orders / IP / hour', 'طلبات / IP / ساعة')}
                    type="number" min="0" step="1" value={rateIpHour}
                    onChange={(e) => setRateIpHour(e.target.value)} />
                  <Field id="rate-ip-day" label={L(null, 'Orders / IP / day', 'طلبات / IP / يوم')}
                    type="number" min="0" step="1" value={rateIpDay}
                    onChange={(e) => setRateIpDay(e.target.value)} />
                  <Field id="rate-phone-day" label={L(null, 'Orders / phone / day', 'طلبات / رقم / يوم')}
                    type="number" min="0" step="1" value={ratePhoneDay}
                    onChange={(e) => setRatePhoneDay(e.target.value)} />
                </div>
                <Checkbox
                  id="orders-open"
                  label={L(null, 'Orders open (uncheck to stop new orders)', 'استقبال الطلبات (شيل العلامة لوقف الطلبات)')}
                  checked={ordersOpen}
                  onChange={setOrdersOpen}
                />
                {!ordersOpen && (
                  <div className="pa-hint pa-hint--warn">
                    {L(null, 'Checkout is closed for shoppers while this is unchecked.', 'الشراء متوقف للعملاء طول ما العلامة مش موجودة.')}
                  </div>
                )}
                <p className="pa-subtitle">
                  {L('settingsLabels', 'Free shipping threshold, WhatsApp number, checkout limits and the store announcement.',
                    'حد الشحن المجاني، رقم الواتساب، حدود الطلب وإعلان المتجر.')}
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

          {/* The size/colour vocabulary: the shop's filter options and the
              product editor's colour list both come from this document. */}
          <section className="pa-sectioncard">
            <div className="pa-sectioncard__head">
              <div>
                <h2 style={{ fontSize: 20, lineHeight: '26px' }}>{L(null, 'Sizes & colours', 'المقاسات والألوان')}</h2>
                <p className="pa-subtitle">
                  {L(null, 'The vocabulary the shop filters and the product editor offer.',
                    'القاموس اللي فلاتر المتجر ومحرر المنتج بيستخدموه.')}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={saveTaxonomySettings} disabled={savingTaxonomy}>
                {savingTaxonomy ? L(null, 'Saving…', 'جاري الحفظ…') : L(null, 'Save', 'حفظ')}
              </Button>
            </div>
            <div className="pa-sectioncard__body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field
                id="tax-sizes"
                label={L(null, 'Sizes (comma separated)', 'المقاسات (مفصولة بفاصلة)')}
                value={taxSizes}
                onChange={(e) => setTaxSizes(e.target.value)}
                hint="XS, S, M, L, XL, XXL, 3XL"
              />
              <div className="pa-group-title">{L(null, 'Colours', 'الألوان')}</div>
              {taxColors.map((c, i) => (
                <div key={i} className="pa-editor__row" style={{ alignItems: 'end' }}>
                  <Field id={`tax-color-${i}-id`} label="ID" value={c.id} dir="ltr"
                    onChange={(e) => setColor(i, 'id', e.target.value)} />
                  <Field id={`tax-color-${i}-ar`} label="AR" value={c.ar} dir="rtl"
                    onChange={(e) => setColor(i, 'ar', e.target.value)} />
                  <Field id={`tax-color-${i}-en`} label="EN" value={c.en}
                    onChange={(e) => setColor(i, 'en', e.target.value)} />
                  <Field id={`tax-color-${i}-hex`} label="HEX" value={c.hex} dir="ltr"
                    onChange={(e) => setColor(i, 'hex', e.target.value)} />
                  <Button variant="outline" aria-label={L(null, 'Remove colour', 'احذف اللون')}
                    onClick={() => setTaxColors((prev) => prev.filter((_, j) => j !== i))}>
                    <IconTrash width={18} height={18} />
                  </Button>
                </div>
              ))}
              <div>
                <Button variant="outline" size="sm"
                  onClick={() => setTaxColors((prev) => [...prev, { id: '', ar: '', en: '', hex: '#121212' }])}>
                  <IconPlus width={16} height={16} /> {L(null, 'Add colour', 'ضيف لون')}
                </Button>
              </div>
            </div>
          </section>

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