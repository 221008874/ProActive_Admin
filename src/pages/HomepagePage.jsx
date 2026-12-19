// Homepage authoring (R1.5).
//
// The golden rule: this page edits a DRAFT. Nothing here changes the live
// storefront until "Publish", which the Store validates and commits atomically.
// The draft lives in its own document, so a half-finished banner can sit for
// days without a shopper ever seeing it.
//
// Layout: a status line, five tabs (banners, sections, featured, preview,
// history), and two actions that matter - save draft / publish.

import { useEffect, useMemo, useState } from 'react'
import {
  Button, Checkbox, ErrorState, Field, PageTitle, Select, Skeleton, loc
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useToast } from '../ui/overlays'
import { fetchAllProducts } from '../services/products'
import { fetchCategories } from '../services/categories'
import { uploadImage } from '../services/cloudinary'
import {
  MAX_BANNERS,
  SECTION_TYPES,
  discardHomepageDraft,
  errorMessage,
  fetchHomepageState,
  isHomepageApiConfigured,
  publishHomepage,
  rollbackHomepage,
  saveHomepageDraft,
  sectionTypeLabel,
  validateHomepageDraft
} from '../services/homepage'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

const TABS = ['banners', 'sections', 'featured', 'preview', 'history']

const newBanner = () => ({
  id: `banner-${Date.now()}`,
  active: true,
  theme: 'light',
  eyebrow: { ar: '', en: '' },
  title: { ar: '', en: '' },
  body: { ar: '', en: '' },
  image: { desktop: '', mobile: '', alt: { ar: '', en: '' } },
  cta: { label: { ar: '', en: '' }, href: '' },
  startsAt: null,
  endsAt: null
})

/** millis -> the value a datetime-local input expects (local time). */
const toLocalInput = (ms) => {
  if (ms == null) return ''
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(ms - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

const fromLocalInput = (value) => (value ? Date.parse(value) : null)

const moveIn = (list, index, delta) => {
  const to = index + delta
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

export default function HomepagePage() {
  const { t, lang } = useLanguage()
  const toast = useToast()
  const L = label(t, lang)
  const configured = isHomepageApiConfigured()

  const [state, setState] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('banners')
  const [editingBanner, setEditingBanner] = useState(null)
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [confirmingRollback, setConfirmingRollback] = useState(null)

  useEffect(() => {
    if (!configured) return undefined
    let alive = true
    fetchHomepageState()
      .then((data) => {
        if (!alive) return
        setState(data)
        setDraft(data.draft)
        setError(null)
        setLoading(false)
      })
      .catch((e) => {
        if (!alive) return
        setError(e)
        setLoading(false)
      })
    return () => { alive = false }
  }, [configured, reload])

  // Picker data: loaded once, failures are non-fatal (the editor still works).
  useEffect(() => {
    let alive = true
    fetchAllProducts().then((list) => { if (alive) setProducts(list) }).catch(() => {})
    fetchCategories().then((list) => { if (alive) setCategories(list) }).catch(() => {})
    return () => { alive = false }
  }, [])

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const errors = useMemo(() => (draft ? validateHomepageDraft(draft) : []), [draft])

  const patch = (changes) => setDraft((prev) => ({ ...prev, ...changes }))

  const patchBanner = (index, changes) => setDraft((prev) => ({
    ...prev,
    banners: prev.banners.map((b, i) => (i === index ? { ...b, ...changes } : b))
  }))

  const run = async (fn) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      console.error('Homepage action failed:', e)
      // The publish route returns the blocking validation codes in `details`;
      // showing the first one is more useful than the HTTP error name.
      const detail = e?.data?.details?.[0]?.code
      toast.show(detail
        ? errorMessage(detail, lang)
        : (e?.message ?? L(null, 'Action failed', 'العملية فشلت')))
    } finally {
      setBusy(false)
    }
  }

  const save = () => run(async () => {
    const result = await saveHomepageDraft(draft)
    setDraft(result.draft ?? draft)
    toast.show(L(null, 'Draft saved', 'تم حفظ المسودة'))
  })

  const discard = () => run(async () => {
    await discardHomepageDraft()
    toast.show(L(null, 'Draft discarded', 'تم حذف المسودة'))
    setReload((n) => n + 1)
  })

  const publish = () => {
    setConfirmPublish(false)
    if (errors.length > 0) {
      toast.show(L(null, 'Fix the highlighted fields first.', 'ظبط الحقول المطلوبة الأول.'))
      return
    }
    run(async () => {
      // Always publish what is on screen: saving first means the owner cannot
      // edit, forget to save, and publish a stale draft.
      await saveHomepageDraft(draft)
      const result = await publishHomepage()
      toast.show(L(null, 'Homepage published (version {v})', 'تم نشر الصفحة الرئيسية (نسخة {v})')
        .replace('{v}', result?.version ?? ''))
      setReload((n) => n + 1)
    })
  }

  const rollback = (versionId) => {
    setConfirmingRollback(null)
    run(async () => {
      await rollbackHomepage(versionId)
      toast.show(L(null, 'Homepage restored', 'تم استرجاع الصفحة الرئيسية'))
      setReload((n) => n + 1)
    })
  }

  if (!configured) {
    return (
      <ErrorState
        title={L(null, 'Store API not configured', 'خدمة المتجر غير مضبوطة')}
        body={L(null, 'Set VITE_STORE_API_BASE so the panel can save and publish the homepage.', 'اضبط VITE_STORE_API_BASE عشان تقدر تحفظ وتنشر الصفحة الرئيسية.')}
      />
    )
  }

  if (loading) return <Skeleton variant="line" count={6} />

  if (error) {
    return (
      <ErrorState
        title={L(null, 'Could not load the homepage editor', 'تعذر تحميل محرر الصفحة الرئيسية')}
        body={L(null, 'Check your connection and try again.', 'راجع الاتصال وجرب تاني.')}
        onRetry={() => { setLoading(true); setReload((n) => n + 1) }}
        retryLabel={t('retry')}
        code={error?.message}
      />
    )
  }

  if (!draft) return null

  const activeBanner = draft.banners.find((b) => b.active) ?? null
  const selectedCategoryNames = draft.featuredCategoryIds
    .map((id) => loc(categoryMap.get(id)?.name, lang) || id)

  return (
    <div className="pa-homeadmin">
      <PageTitle
        title={L('homepage', 'Homepage', 'الصفحة الرئيسية')}
        subtitle={L(null, 'Edit a draft, preview it, then publish.', 'عدّل مسودة، شوفها، وبعدين انشر.')}
        actions={(
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button variant="outline" onClick={save} disabled={busy}>{L(null, 'Save draft', 'حفظ المسودة')}</Button>
            <Button variant="outline" onClick={discard} disabled={busy || !state?.draftExists}>{L(null, 'Discard draft', 'حذف المسودة')}</Button>
            <Button onClick={() => setConfirmPublish(true)} disabled={busy}>{L(null, 'Publish', 'نشر')}</Button>
          </div>
        )}
      />

      {/* Draft and live are two different things; say which is which. */}
      <div className="pa-callout" style={{ marginBottom: 12 }}>
        {state?.draftExists
          ? L(null, 'You are editing a draft. The live storefront is unchanged until you publish.', 'بتعدل مسودة. المتجر مش هيتغير غير لما تنشر.')
          : L(null, 'The editor is seeded from the published homepage. Saving creates a draft.', 'المحرر مأخوذ من الصفحة المنشورة. الحفظ بينشئ مسودة.')}
        {state?.published?.config?.version != null && (
          <span className="pa-subtitle"> · {L(null, 'Live version', 'النسخة المنشورة')} <bdi>{state.published.config.version}</bdi></span>
        )}
      </div>

      {errors.length > 0 && (
        <div className="pa-hint pa-hint--warn" role="status" style={{ marginBottom: 12 }}>
          {errors.map((e, i) => (
            <div key={`${e.field}-${e.code}-${i}`}>{errorMessage(e.code, lang)}</div>
          ))}
        </div>
      )}

      {confirmPublish && (
        <section className="pa-block" aria-label={L(null, 'Confirm publish', 'تأكيد النشر')} style={{ marginBottom: 12 }}>
          <b>{L(null, 'Publish these changes to the live storefront?', 'تنشر التغييرات دي على المتجر؟')}</b>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <Button onClick={publish} disabled={busy}>{L(null, 'Yes, publish', 'أيوه، انشر')}</Button>
            <Button variant="outline" onClick={() => setConfirmPublish(false)}>{t('cancel')}</Button>
          </div>
        </section>
      )}

      <div className="pa-statustabs" role="tablist" aria-label={L(null, 'Homepage editor', 'محرر الصفحة الرئيسية')}>
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key}
            className="pa-statustab" onClick={() => setTab(key)}>
            {{
              banners: L(null, 'Banners', 'البانرات'),
              sections: L(null, 'Sections', 'الأقسام'),
              featured: L(null, 'Featured', 'المميز'),
              preview: L(null, 'Preview', 'معاينة'),
              history: L(null, 'History', 'السجل')
            }[key]}
          </button>
        ))}
      </div>

      {/* ------------------------------- banners ------------------------------ */}
      {tab === 'banners' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Button variant="outline" style={{ alignSelf: 'flex-start' }}
            disabled={draft.banners.length >= MAX_BANNERS}
            onClick={() => {
              setDraft((prev) => ({ ...prev, banners: [...prev.banners, newBanner()] }))
              setEditingBanner(draft.banners.length)
            }}>
            {L(null, 'Add banner', 'إضافة بانر')}
          </Button>

          {draft.banners.length === 0 && (
            <p className="pa-subtitle">{L(null, 'No banners: the storefront keeps its editorial hero.', 'مفيش بانرات: المتجر هيفضل بالواجهة التحريرية.')}</p>
          )}

          {draft.banners.map((banner, index) => (
            <section key={banner.id} className="pa-block">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                {banner.image.desktop
                  ? <img src={banner.image.desktop} alt="" style={{ width: 96, height: 56, objectFit: 'cover', borderRadius: 4 }} />
                  : <span className="pa-thumb" style={{ width: 96, height: 56 }} aria-hidden="true" />}
                <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                  <b>{loc(banner.title, lang) || L(null, 'Untitled banner', 'بانر بدون عنوان')}</b>
                  <div className="pa-subtitle">
                    {banner.active ? L(null, 'Active', 'مفعّل') : L(null, 'Hidden', 'مخفي')}
                    {banner.startsAt || banner.endsAt
                      ? ` · ${banner.startsAt ? new Date(banner.startsAt).toLocaleDateString() : '…'} → ${banner.endsAt ? new Date(banner.endsAt).toLocaleDateString() : '…'}`
                      : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button variant="outline" disabled={index === 0}
                    onClick={() => patch({ banners: moveIn(draft.banners, index, -1) })} aria-label={L(null, 'Move up', 'تحريك لأعلى')}>↑</Button>
                  <Button variant="outline" disabled={index === draft.banners.length - 1}
                    onClick={() => patch({ banners: moveIn(draft.banners, index, 1) })} aria-label={L(null, 'Move down', 'تحريك لأسفل')}>↓</Button>
                  <Button variant="outline" onClick={() => setEditingBanner(editingBanner === index ? null : index)}>
                    {t('edit')}
                  </Button>
                  <Button variant="danger"
                    onClick={() => {
                      patch({ banners: draft.banners.filter((_, i) => i !== index) })
                      if (editingBanner === index) setEditingBanner(null)
                    }}>
                    {L(null, 'Delete', 'حذف')}
                  </Button>
                </div>
              </div>

              {editingBanner === index && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                  <div className="pa-editor__row">
                    <Field id={`b${index}-title-en`} label={L(null, 'Title (EN)', 'العنوان (إنجليزي)')}
                      value={banner.title.en} onChange={(e) => patchBanner(index, { title: { ...banner.title, en: e.target.value } })} />
                    <Field id={`b${index}-title-ar`} label={L(null, 'Title (AR)', 'العنوان (عربي)')} dir="rtl"
                      value={banner.title.ar} onChange={(e) => patchBanner(index, { title: { ...banner.title, ar: e.target.value } })} />
                  </div>
                  <div className="pa-editor__row">
                    <Field id={`b${index}-body-en`} label={L(null, 'Subtitle (EN)', 'الوصف (إنجليزي)')}
                      value={banner.body.en} onChange={(e) => patchBanner(index, { body: { ...banner.body, en: e.target.value } })} />
                    <Field id={`b${index}-body-ar`} label={L(null, 'Subtitle (AR)', 'الوصف (عربي)')} dir="rtl"
                      value={banner.body.ar} onChange={(e) => patchBanner(index, { body: { ...banner.body, ar: e.target.value } })} />
                  </div>

                  <div className="pa-editor__row">
                    <Field id={`b${index}-desktop`} label={L(null, 'Desktop image URL', 'رابط صورة الديسكتوب')} className="pa-ltr"
                      value={banner.image.desktop}
                      onChange={(e) => patchBanner(index, { image: { ...banner.image, desktop: e.target.value } })} />
                    <Field id={`b${index}-mobile`} label={L(null, 'Mobile image URL (optional)', 'رابط صورة الموبايل (اختياري)')} className="pa-ltr"
                      value={banner.image.mobile}
                      onChange={(e) => patchBanner(index, { image: { ...banner.image, mobile: e.target.value } })} />
                  </div>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    {['desktop', 'mobile'].map((kind) => (
                      <label key={kind} className="pa-subtitle">
                        {L(null, `Upload ${kind}`, `ارفع صورة ${kind === 'desktop' ? 'الديسكتوب' : 'الموبايل'}`)}
                        <input type="file" accept="image/*" style={{ display: 'block' }}
                          onChange={async (e) => {
                            const file = e.target.files?.[0]
                            if (!file) return
                            try {
                              const url = await uploadImage(file)
                              patchBanner(index, { image: { ...banner.image, [kind]: url } })
                            } catch (err) {
                              toast.show(err?.message ?? L(null, 'Upload failed', 'الرفع فشل'))
                            }
                          }} />
                      </label>
                    ))}
                  </div>

                  <div className="pa-editor__row">
                    <Field id={`b${index}-cta-label-en`} label={L(null, 'CTA label (EN)', 'نص الزر (إنجليزي)')}
                      value={banner.cta.label.en} onChange={(e) => patchBanner(index, { cta: { ...banner.cta, label: { ...banner.cta.label, en: e.target.value } } })} />
                    <Field id={`b${index}-cta-label-ar`} label={L(null, 'CTA label (AR)', 'نص الزر (عربي)')} dir="rtl"
                      value={banner.cta.label.ar} onChange={(e) => patchBanner(index, { cta: { ...banner.cta, label: { ...banner.cta.label, ar: e.target.value } } })} />
                    <Field id={`b${index}-cta-href`} label={L(null, 'CTA link', 'رابط الزر')} className="pa-ltr"
                      placeholder="/shop"
                      value={banner.cta.href} onChange={(e) => patchBanner(index, { cta: { ...banner.cta, href: e.target.value } })} />
                  </div>

                  <div className="pa-editor__row">
                    <Field id={`b${index}-start`} type="datetime-local" label={L(null, 'Starts at (optional)', 'يبدأ في (اختياري)')}
                      value={toLocalInput(banner.startsAt)}
                      onChange={(e) => patchBanner(index, { startsAt: fromLocalInput(e.target.value) })} />
                    <Field id={`b${index}-end`} type="datetime-local" label={L(null, 'Ends at (optional)', 'ينتهي في (اختياري)')}
                      value={toLocalInput(banner.endsAt)}
                      onChange={(e) => patchBanner(index, { endsAt: fromLocalInput(e.target.value) })} />
                    <Select id={`b${index}-theme`} label={L(null, 'Text theme', 'نمط النص')}
                      value={banner.theme} onChange={(e) => patchBanner(index, { theme: e.target.value })}>
                      <option value="light">{L(null, 'Light', 'فاتح')}</option>
                      <option value="dark">{L(null, 'Dark', 'غامق')}</option>
                    </Select>
                  </div>

                  <Checkbox id={`b${index}-active`} label={L(null, 'Visible on the storefront', 'ظاهر في المتجر')}
                    checked={banner.active} onChange={(e) => patchBanner(index, { active: e.target.checked })} />
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {/* ------------------------------- sections ----------------------------- */}
      {tab === 'sections' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Field id="hero-autoplay" type="number" min="2000" max="12000" step="500"
            label={L(null, 'Hero autoplay (ms)', 'تبديل تلقائي للعرض (مللي ثانية)')}
            value={draft.hero.autoplayMs}
            onChange={(e) => patch({ hero: { ...draft.hero, autoplayMs: Number(e.target.value) } })} />

          {draft.sections.map((section, index) => (
            <section key={section.key} className="pa-block">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <b style={{ minWidth: 130 }}>{loc(section.title, lang) || sectionTypeLabel(section.type, lang)}</b>
                <Checkbox id={`sec-${section.key}-on`} label={L(null, 'Enabled', 'مفعّل')}
                  checked={section.enabled}
                  onChange={(e) => patch({
                    sections: draft.sections.map((s, i) => (i === index ? { ...s, enabled: e.target.checked } : s))
                  })} />
                <label className="pa-subtitle" htmlFor={`sec-${section.key}-limit`}>{L(null, 'Limit', 'الحد')}</label>
                <input id={`sec-${section.key}-limit`} className="pa-input" type="number" min="1" max="24"
                  style={{ width: 90, height: 40 }}
                  value={section.limit}
                  onChange={(e) => patch({
                    sections: draft.sections.map((s, i) => (i === index ? { ...s, limit: Number(e.target.value) } : s))
                  })} />
                <span style={{ marginInlineStart: 'auto', display: 'flex', gap: 4 }}>
                  <Button variant="outline" disabled={index === 0}
                    onClick={() => patch({ sections: moveIn(draft.sections, index, -1) })} aria-label={L(null, 'Move up', 'تحريك لأعلى')}>↑</Button>
                  <Button variant="outline" disabled={index === draft.sections.length - 1}
                    onClick={() => patch({ sections: moveIn(draft.sections, index, 1) })} aria-label={L(null, 'Move down', 'تحريك لأسفل')}>↓</Button>
                </span>
              </div>
            </section>
          ))}

          <Select id="add-section" label={L(null, 'Add a section', 'إضافة قسم')} value=""
            onChange={(e) => {
              const type = e.target.value
              if (!type) return
              patch({
                sections: [
                  ...draft.sections,
                  {
                    key: `${type}-${Date.now()}`,
                    type,
                    enabled: true,
                    order: draft.sections.length + 1,
                    limit: 8
                  }
                ]
              })
            }}>
            <option value="">{L(null, 'Choose a type…', 'اختار نوع…')}</option>
            {SECTION_TYPES
              .filter((type) => type !== 'hero' || !draft.sections.some((s) => s.type === 'hero'))
              .map((type) => <option key={type} value={type}>{sectionTypeLabel(type, lang)}</option>)}
          </Select>
        </div>
      )}

      {/* ------------------------------- featured ----------------------------- */}
      {tab === 'featured' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <ProductPicker
            fieldId="featured-products"
            title={L(null, 'Featured products (manual curation wins)', 'منتجات مميزة (الترتيب اليدوي له الأولوية)')}
            ids={draft.featuredProductIds}
            products={products}
            lang={lang}
            L={L}
            onChange={(ids) => patch({ featuredProductIds: ids })}
          />
          <ProductPicker
            fieldId="offer-products"
            title={L(null, 'Offer products', 'منتجات العروض')}
            ids={draft.offerProductIds}
            products={products}
            lang={lang}
            L={L}
            onChange={(ids) => patch({ offerProductIds: ids })}
          />

          <section className="pa-block">
            <div className="pa-group-title">{L(null, 'Featured categories', 'أقسام مميزة')}</div>
            {selectedCategoryNames.length > 0 && (
              <div className="pa-subtitle">{selectedCategoryNames.join(' · ')}</div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {categories.map((category) => {
                const selected = draft.featuredCategoryIds.includes(category.id)
                return (
                  <Checkbox key={category.id} id={`cat-${category.id}`} label={loc(category.name, lang) || category.id}
                    checked={selected}
                    onChange={() => patch({
                      featuredCategoryIds: selected
                        ? draft.featuredCategoryIds.filter((id) => id !== category.id)
                        : [...draft.featuredCategoryIds, category.id]
                    })} />
                )
              })}
            </div>
          </section>
        </div>
      )}

      {/* ------------------------------- preview ------------------------------ */}
      {tab === 'preview' && (
        <div className="pa-block pa-homepreview">
          <div className="pa-group-title">{L(null, 'Hero preview', 'معاينة العرض')}</div>
          {activeBanner ? (
            <div className="pa-homepreview__hero">
              {activeBanner.image.desktop && <img src={activeBanner.image.desktop} alt="" />}
              <div style={{ padding: 12 }}>
                <b style={{ fontSize: 18 }}>{loc(activeBanner.title, lang)}</b>
                <p className="pa-subtitle" style={{ margin: '4px 0' }}>{loc(activeBanner.body, lang)}</p>
                {activeBanner.cta.href && (
                  <span className="pa-chip">
                    {loc(activeBanner.cta.label, lang) || activeBanner.cta.href}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="pa-subtitle">{L(null, 'No active banner: the editorial hero will show.', 'مفيش بانر مفعّل: هتظهر الواجهة التحريرية.')}</p>
          )}

          {draft.sections.filter((s) => s.enabled).map((section) => {
            const ids = section.type === 'featured' ? draft.featuredProductIds
              : section.type === 'offers' ? draft.offerProductIds
                : [];
            const items = ids.map((id) => productMap.get(id)).filter(Boolean)
            const cats = section.type === 'featuredCategories'
              ? draft.featuredCategoryIds.map((id) => loc(categoryMap.get(id)?.name, lang) || id)
              : []
            return (
              <div key={section.key} style={{ marginTop: 16 }}>
                <div className="pa-group-title">{loc(section.title, lang) || sectionTypeLabel(section.type, lang)}</div>
                {items.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {items.map((p) => (
                      <img key={p.id} src={p.images?.[0]?.url} alt={loc(p.title, lang)} title={loc(p.title, lang)}
                        style={{ width: 64, height: 80, objectFit: 'cover', borderRadius: 4 }} />
                    ))}
                  </div>
                )}
                {cats.length > 0 && <div className="pa-subtitle">{cats.join(' · ')}</div>}
                {items.length === 0 && cats.length === 0 && (
                  <p className="pa-subtitle">{L(null, 'Filled automatically from sales and new arrivals.', 'بتتعبأ تلقائياً من المبيعات والوصل حديثاً.')}</p>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* ------------------------------- history ------------------------------ */}
      {tab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(state?.history ?? []).length === 0 && (
            <p className="pa-subtitle">{L(null, 'No published versions yet.', 'مفيش نسخ منشورة بعد.')}</p>
          )}
          {(state?.history ?? []).map((entry) => (
            <section key={entry.id} className="pa-block" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 180px' }}>
                <b>{L(null, 'Version', 'نسخة')} <bdi>{entry.version ?? '?'}</bdi></b>
                <div className="pa-subtitle">
                  {entry.at ? new Date(entry.at).toLocaleString() : ''}{entry.by ? ` · ${entry.by}` : ''}
                </div>
              </div>
              {confirmingRollback === entry.id ? (
                <>
                  <Button variant="danger" onClick={() => rollback(entry.id)} disabled={busy}>
                    {L(null, 'Yes, restore', 'أيوه، استرجع')}
                  </Button>
                  <Button variant="outline" onClick={() => setConfirmingRollback(null)}>{t('cancel')}</Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => setConfirmingRollback(entry.id)} disabled={busy}>
                  {L(null, 'Restore', 'استرجاع')}
                </Button>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

function ProductPicker({ fieldId, title, ids, products, onChange, lang, L }) {
  const [query, setQuery] = useState('')

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products
      .filter((p) => !q || JSON.stringify([p.title, p.id, p.sku]).toLowerCase().includes(q))
      .slice(0, 30)
  }, [products, query])

  return (
    <section className="pa-block">
      <div className="pa-group-title">{title}</div>

      {ids.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
          {ids.map((id, index) => (
            <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <bdi>{loc(byId.get(id)?.title, lang) || id}</bdi>
              </span>
              <span style={{ marginInlineStart: 'auto', display: 'flex', gap: 4 }}>
                <Button variant="outline" disabled={index === 0}
                  onClick={() => onChange(moveIn(ids, index, -1))} aria-label={L(null, 'Move up', 'تحريك لأعلى')}>↑</Button>
                <Button variant="outline" disabled={index === ids.length - 1}
                  onClick={() => onChange(moveIn(ids, index, 1))} aria-label={L(null, 'Move down', 'تحريك لأسفل')}>↓</Button>
                <Button variant="danger" onClick={() => onChange(ids.filter((x) => x !== id))}>×</Button>
              </span>
            </div>
          ))}
        </div>
      )}

      <Field id={`picker-${fieldId}`} label={L(null, 'Search products', 'ابحث في المنتجات')}
        value={query} onChange={(e) => setQuery(e.target.value)} />

      <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {matches.map((p) => {
          const checked = ids.includes(p.id)
          return (
            <Checkbox key={p.id} id={`pick-${p.id}`} label={loc(p.title, lang) || p.id}
              checked={checked}
              onChange={() => onChange(checked ? ids.filter((x) => x !== p.id) : [...ids, p.id])} />
          )
        })}
        {matches.length === 0 && <span className="pa-subtitle">{L(null, 'No products found.', 'مفيش منتجات مطابقة.')}</span>}
      </div>
    </section>
  )
}
