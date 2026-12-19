// Size guides: the measurement tables the product page shows.
//
// One list, one inline editor. A guide's document id is what products store in
// `sizeGuideId`, so it is created once (from the English title) and never
// renamed here - editing a guide updates its content only.

import { useEffect, useState } from 'react'
import {
  Button, Checkbox, EmptyState, ErrorState, Field, PageTitle, Select, Skeleton
} from '../ui'
import { useLanguage } from '../context/LanguageContext'
import { useToast } from '../ui/overlays'
import {
  MEASUREMENTS,
  deleteSizeGuide,
  emptySizeGuide,
  fetchSizeGuides,
  measurementLabel,
  saveSizeGuide
} from '../services/sizeGuides'

const label = (t, lang) => (key, en, ar) => {
  if (key) {
    const v = t(key)
    if (v && v !== key) return v
  }
  return lang === 'ar' ? ar : en
}

export default function SizeGuidesPage() {
  const { t, lang } = useLanguage()
  const toast = useToast()
  const L = label(t, lang)

  const [guides, setGuides] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(null)

  useEffect(() => {
    let alive = true
    fetchSizeGuides()
      .then((list) => { if (alive) { setGuides(list); setError(null); setLoading(false) } })
      .catch((e) => { if (alive) { setError(e); setLoading(false) } })
    return () => { alive = false }
  }, [reload])

  const startCreate = () => setDraft(emptySizeGuide())
  const startEdit = (guide) => setDraft({
    id: guide.id,
    title: { ar: guide.title?.ar ?? '', en: guide.title?.en ?? '' },
    unit: guide.unit ?? 'cm',
    columns: Array.isArray(guide.columns) ? [...guide.columns] : [],
    rows: (guide.rows ?? []).map((r) => ({ size: r.size ?? '', values: { ...(r.values ?? {}) } }))
  })

  const patch = (changes) => setDraft((prev) => ({ ...prev, ...changes }))
  const patchRow = (index, changes) => setDraft((prev) => ({
    ...prev,
    rows: prev.rows.map((row, i) => (i === index ? { ...row, ...changes } : row))
  }))
  const toggleColumn = (key) => setDraft((prev) => ({
    ...prev,
    columns: prev.columns.includes(key)
      ? prev.columns.filter((k) => k !== key)
      : [...prev.columns, key]
  }))

  const save = async () => {
    if (!draft) return
    if (!draft.title.en.trim() && !draft.title.ar.trim()) {
      toast.show(L(null, 'Add a guide title first.', 'اكتب اسم الدليل الأول.'))
      return
    }
    if (draft.columns.length === 0) {
      toast.show(L(null, 'Choose at least one measurement.', 'اختار قياس واحد على الأقل.'))
      return
    }
    setSaving(true)
    try {
      await saveSizeGuide(draft.id, draft)
      toast.show(L(null, 'Size guide saved', 'تم حفظ دليل المقاسات'))
      setDraft(null)
      setLoading(true)
      setReload((n) => n + 1)
    } catch (e) {
      console.error('Could not save size guide:', e)
      toast.show(e?.message ?? L(null, 'Save failed', 'الحفظ فشل'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id) => {
    setConfirming(null)
    try {
      await deleteSizeGuide(id)
      toast.show(L(null, 'Size guide deleted', 'تم حذف دليل المقاسات'))
      setLoading(true)
      setReload((n) => n + 1)
    } catch (e) {
      console.error('Could not delete size guide:', e)
      toast.show(e?.message ?? L(null, 'Delete failed', 'الحذف فشل'))
    }
  }

  return (
    <div>
      <PageTitle
        title={L('sizeGuides', 'Size guides', 'أدلة المقاسات')}
        subtitle={L(null, 'Measurement tables a product can point at.', 'جداول المقاسات اللي المنتج يقدر يشير لها.')}
        actions={<Button onClick={startCreate}>{L(null, 'New guide', 'دليل جديد')}</Button>}
      />

      {loading && <Skeleton variant="line" count={4} />}

      {!loading && error && (
        <ErrorState
          title={L(null, 'Could not load size guides', 'تعذر تحميل أدلة المقاسات')}
          body={L(null, 'Check your connection and try again.', 'راجع الاتصال وجرب تاني.')}
          onRetry={() => { setLoading(true); setReload((n) => n + 1) }}
          retryLabel={t('retry')}
        />
      )}

      {!loading && !error && guides.length === 0 && (
        <EmptyState
          title={L(null, 'No size guides yet', 'مفيش أدلة مقاسات لسه')}
          body={L(null, 'Create one, then pick it from a product.', 'اعمل واحد واختاره من المنتج.')}
          actionLabel={L(null, 'New guide', 'دليل جديد')}
          onAction={startCreate}
        />
      )}

      {!loading && !error && guides.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {guides.map((guide) => (
            <div key={guide.id} className="pa-block" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <b>{guide.title?.[lang] || guide.title?.en || guide.id}</b>
                <div className="pa-subtitle">
                  <span className="pa-ltr">{guide.id}</span> · {guide.unit ?? 'cm'} · {(guide.rows ?? []).length} {L(null, 'sizes', 'مقاس')}
                </div>
              </div>
              <Button variant="outline" onClick={() => startEdit(guide)}>{t('edit')}</Button>
              {confirming === guide.id ? (
                <>
                  <Button variant="danger" onClick={() => remove(guide.id)}>{L(null, 'Delete', 'حذف')}</Button>
                  <Button variant="outline" onClick={() => setConfirming(null)}>{t('cancel')}</Button>
                </>
              ) : (
                <Button variant="danger" onClick={() => setConfirming(guide.id)}>{L(null, 'Delete', 'حذف')}</Button>
              )}
            </div>
          ))}
        </div>
      )}

      {draft && (
        <section className="pa-block" aria-label={L(null, 'Size guide editor', 'محرر دليل المقاسات')}
          style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="pa-group-title">
            {draft.id
              ? L(null, `Editing ${draft.id}`, `بتعدل ${draft.id}`)
              : L(null, 'New size guide', 'دليل مقاسات جديد')}
          </div>

          <div className="pa-editor__row">
            <Field id="sg-title-en" label={L(null, 'Title (EN)', 'الاسم (إنجليزي)')} value={draft.title.en}
              onChange={(e) => patch({ title: { ...draft.title, en: e.target.value } })} />
            <Field id="sg-title-ar" label={L(null, 'Title (AR)', 'الاسم (عربي)')} dir="rtl" value={draft.title.ar}
              onChange={(e) => patch({ title: { ...draft.title, ar: e.target.value } })} />
            <Select id="sg-unit" label={L(null, 'Unit', 'الوحدة')} value={draft.unit}
              onChange={(e) => patch({ unit: e.target.value })}>
              <option value="cm">cm</option>
              <option value="inch">inch</option>
            </Select>
          </div>

          <div className="pa-group-title">{L(null, 'Measurements shown', 'القياسات المعروضة')}</div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {MEASUREMENTS.map((m) => (
              <Checkbox
                key={m.key}
                id={`sg-col-${m.key}`}
                label={m.label[lang] ?? m.label.en}
                checked={draft.columns.includes(m.key)}
                onChange={() => toggleColumn(m.key)}
              />
            ))}
          </div>

          <div className="pa-group-title">{L(null, 'Sizes', 'المقاسات')}</div>
          {draft.rows.map((row, index) => (
            <div key={index} className="pa-editor__row" style={{ alignItems: 'end' }}>
              <Field id={`sg-size-${index}`} label={L(null, 'Size', 'المقاس')} value={row.size}
                onChange={(e) => patchRow(index, { size: e.target.value })} />
              {draft.columns.map((key) => (
                <Field key={key} id={`sg-${key}-${index}`} label={measurementLabel(key, lang)}
                  value={row.values?.[key] ?? ''}
                  onChange={(e) => patchRow(index, { values: { ...row.values, [key]: e.target.value } })} />
              ))}
              <Button variant="outline"
                onClick={() => patch({ rows: draft.rows.filter((_, i) => i !== index) })}>
                {t('remove')}
              </Button>
            </div>
          ))}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button variant="outline"
              onClick={() => patch({ rows: [...draft.rows, { size: '', values: {} }] })}>
              {L(null, 'Add size', 'إضافة مقاس')}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? L(null, 'Saving…', 'بيتحفظ…') : t('save')}
            </Button>
            <Button variant="outline" onClick={() => setDraft(null)}>{t('cancel')}</Button>
          </div>
        </section>
      )}
    </div>
  )
}
