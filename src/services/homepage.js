// Homepage authoring client for the Store's /api/admin/home route.
//
// The Store API is required: publishing is a validated, atomic server-side
// transaction, and duplicating that in the browser would be a second, weaker
// implementation. Drafts are saved through the same route.

import { storeApi } from "./storeApi";

export const SECTION_TYPES = [
  "hero", "featuredCategories", "featured", "bestSellers", "offers",
  "trending", "newArrivals", "recentlyViewed", "recommendations"
];

export const MAX_BANNERS = 8;

const TYPE_LABELS = {
  hero: { en: "Hero", ar: "العرض الرئيسي" },
  featuredCategories: { en: "Featured categories", ar: "أقسام مميزة" },
  featured: { en: "Featured products", ar: "منتجات مميزة" },
  bestSellers: { en: "Best sellers", ar: "الأكثر مبيعاً" },
  offers: { en: "Offers", ar: "العروض" },
  trending: { en: "Trending", ar: "الرائج" },
  newArrivals: { en: "New arrivals", ar: "وصل حديثاً" },
  recentlyViewed: { en: "Recently viewed", ar: "شوهد مؤخراً" },
  recommendations: { en: "For you", ar: "مقترح لك" }
};

export const sectionTypeLabel = (type, lang = "en") =>
  TYPE_LABELS[type]?.[lang] ?? TYPE_LABELS[type]?.en ?? type;

export const isHomepageApiConfigured = () => storeApi.isConfigured();

export const fetchHomepageState = () => storeApi.getJson("/admin/home");
export const saveHomepageDraft = (draft) => storeApi.postJson("/admin/home", { action: "save", draft });
export const publishHomepage = () => storeApi.postJson("/admin/home", { action: "publish" });
export const rollbackHomepage = (versionId) => storeApi.postJson("/admin/home", { action: "rollback", versionId });
export const discardHomepageDraft = () => storeApi.postJson("/admin/home", { action: "discard" });

/** Same rule as the server: absolute http(s) or a same-site path. */
export function isSafeHref(href) {
  const value = String(href ?? "").trim();
  if (!value) return false;
  if (/^https?:\/\/[^\s]+$/i.test(value)) return true;
  return value.startsWith("/") && !value.startsWith("//");
}

/**
 * The blocking errors, mirroring server/_core/homeAdminCore.js so the owner
 * sees them while editing. The server re-validates on publish - this is a
 * convenience, never the authority.
 */
export function validateHomepageDraft(draft = {}) {
  const errors = [];
  const sections = Array.isArray(draft.sections) ? draft.sections : [];
  if (sections.length === 0) errors.push({ field: "sections", code: "sections.empty" });
  if (sections.filter((s) => s.type === "hero").length > 1) {
    errors.push({ field: "sections", code: "sections.oneHero" });
  }

  (Array.isArray(draft.banners) ? draft.banners : []).forEach((banner, index) => {
    if (banner.active && !banner.image?.desktop) {
      errors.push({ field: `banners.${index}.image`, code: "banners.image" });
    }
    if (banner.cta?.href && !isSafeHref(banner.cta.href)) {
      errors.push({ field: `banners.${index}.cta`, code: "banners.href" });
    }
    if (banner.startsAt != null && banner.endsAt != null && banner.endsAt <= banner.startsAt) {
      errors.push({ field: `banners.${index}.schedule`, code: "banners.schedule" });
    }
  });

  return errors;
}

/** Human-readable error copy for a validation code. */
export function errorMessage(code, lang = "en") {
  const messages = {
    "sections.empty": { en: "Add at least one section.", ar: "ضيف قسم واحد على الأقل." },
    "sections.oneHero": { en: "Only one hero section is allowed.", ar: "قسم رئيسي واحد بس مسموح." },
    "sections.type": { en: "Unknown section type.", ar: "نوع قسم غير معروف." },
    "sections.duplicateKey": { en: "Two sections share a key.", ar: "قسمين بنفس المفتاح." },
    "sections.tooMany": { en: "Too many sections.", ar: "أقسام كتير." },
    "banners.image": { en: "An active banner needs a desktop image.", ar: "البانر المفعّل محتاج صورة للديسكتوب." },
    "banners.href": { en: "The banner link must be a site path or an http(s) URL.", ar: "رابط البانر لازم يكون مسار الموقع أو رابط http(s)." },
    "banners.schedule": { en: "The end date must be after the start date.", ar: "تاريخ النهاية لازم يكون بعد البداية." },
    "banners.duplicateId": { en: "Two banners share an id.", ar: "بانرين بنفس المعرّف." },
    "banners.tooMany": { en: "Too many banners.", ar: "بانرات كتير." },
    "ids.tooMany": { en: "Too many selected items.", ar: "عناصر مختارة كتير." }
  };
  return messages[code]?.[lang] ?? messages[code]?.en ?? code;
}
