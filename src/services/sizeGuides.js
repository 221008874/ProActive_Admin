// Size guides: the measurement tables a product can point at with
// `sizeGuideId`. One document per guide, editable here and rendered on the
// storefront's product page.
//
// The id is the document id and products store it, so it is generated once and
// never renamed - renaming would orphan every product that points at it.

import {
  collection, doc, getDocs, orderBy, query, serverTimestamp, writeBatch
} from "firebase/firestore";
import { db } from "./firebase";
import { slugify } from "./productLogic";
import { stageAudit } from "./audit";

export const SIZE_GUIDE_COLLECTION = "size_guides";

// The measurement vocabulary. A guide chooses which of these it shows; the
// storefront renders exactly the chosen columns.
export const MEASUREMENTS = [
  { key: "chest", label: { en: "Chest", ar: "الصدر" } },
  { key: "waist", label: { en: "Waist", ar: "الوسط" } },
  { key: "hips", label: { en: "Hips", ar: "الأرداف" } },
  { key: "length", label: { en: "Length", ar: "الطول" } },
  { key: "sleeve", label: { en: "Sleeve", ar: "الكم" } }
];

export const MEASUREMENT_KEYS = MEASUREMENTS.map((m) => m.key);

export function measurementLabel(key, lang = "en") {
  const found = MEASUREMENTS.find((m) => m.key === key);
  return found ? found.label[lang] ?? found.label.en : key;
}

export function emptySizeGuide() {
  return {
    id: null,
    title: { ar: "", en: "" },
    unit: "cm",
    columns: ["chest", "waist", "hips"],
    rows: [{ size: "S", values: {} }, { size: "M", values: {} }]
  };
}

/**
 * The stored shape, with everything the storefront cannot render removed.
 * Column values are text ("88-92" is a legitimate range), so no numbering.
 */
export function normalizeSizeGuide(draft = {}) {
  const columns = [...new Set((draft.columns ?? []).filter((key) => MEASUREMENT_KEYS.includes(key)))];
  return {
    title: {
      ar: String(draft.title?.ar ?? "").trim(),
      en: String(draft.title?.en ?? "").trim()
    },
    unit: draft.unit === "inch" ? "inch" : "cm",
    columns,
    rows: (draft.rows ?? [])
      .map((row) => ({
        size: String(row?.size ?? "").trim(),
        values: Object.fromEntries(
          columns.map((key) => [key, String(row?.values?.[key] ?? "").trim()])
        )
      }))
      .filter((row) => row.size)
  };
}

export async function fetchSizeGuides() {
  const snap = await getDocs(
    query(collection(db, SIZE_GUIDE_COLLECTION), orderBy("title.en", "asc"))
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Create or update one guide. A new guide's id is the slug of its English
 * title (readable in the product editor), or a random id when that is empty.
 */
export async function saveSizeGuide(id, draft) {
  const data = normalizeSizeGuide(draft);
  // A readable id when the English title allows one, otherwise an auto id.
  const slug = slugify(data.title.en);
  const ref = id
    ? doc(db, SIZE_GUIDE_COLLECTION, id)
    : (slug ? doc(db, SIZE_GUIDE_COLLECTION, slug) : doc(collection(db, SIZE_GUIDE_COLLECTION)));

  const batch = writeBatch(db);
  batch.set(ref, { ...data, updatedAt: serverTimestamp() }, { merge: true });
  stageAudit(batch, {
    action: id ? "size_guide_update" : "size_guide_create",
    target: ref.id,
    after: { title: data.title, unit: data.unit, rows: data.rows.length }
  });
  await batch.commit();
  return ref.id;
}

export async function deleteSizeGuide(id) {
  if (!id) return;
  const batch = writeBatch(db);
  batch.delete(doc(db, SIZE_GUIDE_COLLECTION, id));
  stageAudit(batch, { action: "size_guide_delete", target: id });
  await batch.commit();
}
