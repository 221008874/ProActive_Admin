// Pure product logic for the fashion model. Kept free of any Firebase import so
// it can be unit tested without initializing an app.
import { loc } from '../ui/format'

export function variantIdFor(colorId, size) {
  return `${colorId}_${size}`;
}

// One SKU representation everywhere: trimmed, upper-case, single-spaced. The
// stored value is compared and displayed as-is, so a hand-typed "sd-red-m"
// and the generated "SD-RED-M" are the same SKU rather than two.
export function normalizeSku(value) {
  return String(value ?? "").trim().toUpperCase().replace(/\s+/g, " ");
}

// The canonical fallback, kept in sync with what has always been stored:
// {productId}-{colorId}_{size}. Only used when a variant genuinely has no SKU.
export function canonicalSku(productId, variantId) {
  return `${productId}-${variantId}`.toUpperCase();
}

/**
 * The SKU a variant is saved with.
 *
 * - A custom SKU is preserved verbatim (normalised), never regenerated.
 * - A brand-new product ignores any SKU copied from another product: reusing
 *   them would create cross-product duplicates that nothing validates.
 * - Otherwise the canonical SKU is generated.
 */
export function resolveVariantSku({ sku, productId, variantId, isNewProduct = false }) {
  const custom = normalizeSku(sku);
  if (custom && !isNewProduct) return custom;
  return canonicalSku(productId, variantId);
}

// Denormalised fields the storefront filters on, recomputed from the variants on
// every save so they cannot drift. totalStock counts every active variant even
// when it is at zero, so a "back in stock soon" product still counts as a
// valid combination.
export function computeDenorm(variants) {
  const list = Array.isArray(variants) ? variants : [];
  const purchasable = list.filter((v) => v.active !== false && Number(v.stock) > 0);

  return {
    totalStock: list.reduce((sum, v) => sum + (v.active === false ? 0 : Number(v.stock) || 0), 0),
    availableColors: [...new Set(purchasable.map((v) => v.colorId))],
    availableSizes: [...new Set(purchasable.map((v) => v.size))]
  };
}

export function computeDiscountPct(price, compareAtPrice) {
  const p = Number(price);
  const c = Number(compareAtPrice);

  if (!Number.isFinite(p) || !Number.isFinite(c)) return 0;
  if (c <= 0 || c <= p) return 0;

  return Math.round((1 - p / c) * 100);
}

// A stock grid of 10 colours x 10 sizes is 100 variants; the cap leaves plenty
// of room under the 500-operation write-batch limit while catching a
// mis-built grid before it silently truncates.
export const MAX_VARIANTS = 400;

// Fashion vocabulary (R1.3). Kept in step with the Store's
// src/utils/fashionAttributes.js: these tokens are what it filters and renders.
export const FITS = ["slim", "regular", "relaxed", "oversized"];

export const ATTRIBUTE_GROUPS = {
  fabric: ["cotton", "linen", "polyester", "wool", "silk", "denim", "viscose", "blend"],
  pattern: ["solid", "floral", "striped", "printed", "embroidered", "plaid"],
  occasion: ["casual", "work", "evening", "wedding", "sport"]
};

// Display labels only: the stored value is always the canonical token.
export const FIT_LABELS = {
  slim: { en: "Slim", ar: "ضيّق" },
  regular: { en: "Regular", ar: "عادي" },
  relaxed: { en: "Relaxed", ar: "واسع قليلاً" },
  oversized: { en: "Oversized", ar: "أوفر سايز" }
};

export const ATTRIBUTE_VALUE_LABELS = {
  fabric: {
    cotton: { en: "Cotton", ar: "قطن" },
    linen: { en: "Linen", ar: "كتان" },
    polyester: { en: "Polyester", ar: "بوليستر" },
    wool: { en: "Wool", ar: "صوف" },
    silk: { en: "Silk", ar: "حرير" },
    denim: { en: "Denim", ar: "دنيم" },
    viscose: { en: "Viscose", ar: "فيسكوز" },
    blend: { en: "Blend", ar: "خليط" }
  },
  pattern: {
    solid: { en: "Solid", ar: "سادة" },
    floral: { en: "Floral", ar: "مزهّر" },
    striped: { en: "Striped", ar: "مخطط" },
    printed: { en: "Printed", ar: "مطبوع" },
    embroidered: { en: "Embroidered", ar: "مطرّز" },
    plaid: { en: "Plaid", ar: "كاروهات" }
  },
  occasion: {
    casual: { en: "Casual", ar: "يومي" },
    work: { en: "Work", ar: "عمل" },
    evening: { en: "Evening", ar: "سواريه" },
    wedding: { en: "Wedding", ar: "أفراح" },
    sport: { en: "Sport", ar: "رياضة" }
  }
};

export function fitLabel(fit, lang = "en") {
  return FIT_LABELS[fit]?.[lang] ?? FIT_LABELS[fit]?.en ?? fit ?? "";
}

export function attributeValueLabel(group, value, lang = "en") {
  return ATTRIBUTE_VALUE_LABELS[group]?.[value]?.[lang]
    ?? ATTRIBUTE_VALUE_LABELS[group]?.[value]?.en
    ?? value ?? "";
}

/** A known fit token, or null. */
export function sanitizeFit(value) {
  return FITS.includes(value) ? value : null;
}

/** Keep only known attribute groups and values; anything else becomes null. */
export function sanitizeAttributes(raw = {}) {
  const out = {};
  for (const [group, allowed] of Object.entries(ATTRIBUTE_GROUPS)) {
    const value = raw?.[group];
    out[group] = allowed.includes(value) ? value : null;
  }
  return out;
}

/**
 * The one slug rule, shared by the save path and the editor's live validation.
 *
 * It lives here rather than in services/products.js because products.js imports
 * this module — the validator needs the same rule to avoid claiming a product is
 * invalid for a slug that saveProductWithStock would have generated for it.
 * products.js re-exports it, so existing importers are unaffected.
 */
export function slugify(text) {
  return String(text ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** What the storefront will actually resolve the product by. */
export function resolveSlug({ slug, title } = {}) {
  return String(slug || slugify(loc(title, "en"))).toLowerCase();
}

// The ancestor chain a product belongs to, root first. The storefront renders
// it as the breadcrumb and filters on it, and nothing wrote it before. Takes
// the flat category list the editor already loaded; a cycle in bad data stops
// at the guard instead of hanging the form.
export function categoryPathFor(categoryId, categories = []) {
  if (!categoryId) return [];
  const byId = new Map((categories ?? []).map((c) => [c.id, c]));
  const path = [];
  const seen = new Set();
  let current = byId.get(categoryId);
  // `seen` stops a cycle in bad data instead of walking it forever.
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current.id);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return path;
}

export function validateProduct(data = {}, variants = []) {
  const errors = {};

  // A product with no name in either language, and no slug, saves successfully
  // today - and the storefront resolves products by slug, so it can never be
  // reached and renders an empty card. Both are required.
  const titleEn = loc(data.title, "en");
  const titleAr = loc(data.title, "ar");
  if (!titleEn.trim() && !titleAr.trim()) errors.title = "Add a product name";
  // Actionable rather than a dead end: an Arabic-only name slugifies to nothing,
  // so the owner has to be told which of the two fixes is available to them.
  if (!String(data.slug ?? "").trim()) {
    errors.slug = "Add a URL slug, or an English name to generate one";
  }

  const price = Number(data.price);
  if (!Number.isFinite(price) || price <= 0) errors.price = "Price must be greater than zero";

  const compareAt = data.compareAtPrice;
  if (compareAt !== null && compareAt !== undefined && compareAt !== "") {
    const c = Number(compareAt);
    if (!Number.isFinite(c) || c <= price) {
      errors.compareAtPrice = "Compare-at price must be greater than the price";
    }
  }

  if (!Array.isArray(data.colors) || data.colors.length === 0) errors.colors = "Add at least one colour";
  if (!Array.isArray(data.sizes) || data.sizes.length === 0) errors.sizes = "Add at least one size";
  if (!Array.isArray(data.images) || data.images.length === 0) errors.images = "Add at least one image";
  if (!Array.isArray(variants) || variants.length === 0) errors.variants = "Add at least one variant";
  if (Array.isArray(variants) && variants.length > MAX_VARIANTS) {
    // A placeholder rather than an interpolated string, so the message stays a
    // stable i18n key and the editor can fill `{max}` from MAX_VARIANTS.
    errors.variants = "Too many variants (max {max})";
  }

  // Duplicate SKUs inside one product are always a mistake: a SKU identifies a
  // single sellable combination. Uniqueness ACROSS products is not checked here
  // (each product is saved in its own batch, with no global SKU index), so this
  // validates the scope it can actually guarantee.
  const skus = (Array.isArray(variants) ? variants : [])
    .map((v) => normalizeSku(v?.sku))
    .filter(Boolean);
  const duplicates = [...new Set(skus.filter((sku, i) => skus.indexOf(sku) !== i))];
  if (duplicates.length > 0) errors.sku = `Duplicate SKU: ${duplicates.join(", ")}`;

  return { errors, isValid: Object.keys(errors).length === 0 };
}

// Validate the editor's form shape, without Firebase, so the panel can
// re-derive its error list on every change instead of only after a rejected
// save. It mirrors exactly what saveProductWithStock hands to validateProduct —
// the same colour × size grid, the same number coercions — so the list the
// owner sees while typing and the list the service enforces on write can never
// disagree.
export function validateEditorForm(form = {}, stock = {}, variantMeta = {}) {
  return validateProduct(
    {
      price: Number(form.price),
      compareAtPrice:
        form.compareAtPrice === "" || form.compareAtPrice == null
          ? null
          : Number(form.compareAtPrice),
      colors: form.colors ?? [],
      sizes: form.sizes ?? [],
      images: form.images ?? [],
      title: form.title ?? { en: '', ar: '' },
      // Mirrors saveProductWithStock: a blank slug is generated from the English
      // title, so a blank field here is NOT an error the owner has to fix.
      slug: resolveSlug({ slug: form.slug, title: form.title ?? { en: '', ar: '' } })
    },
    variantsFromGrid(form.colors, form.sizes, stock, variantMeta)
  );
}

// Turns a colour x size grid into the flat variant array the batch writes.
// `variantMeta` contributes the per-variant SKU (and mirrors the fields the save
// path preserves) so the editor's live validation sees exactly what will be
// written.
export function variantsFromGrid(colors, sizes, stockByKey = {}, variantMeta = {}) {
  const out = [];
  for (const color of colors ?? []) {
    const colorId = typeof color === "string" ? color : color.id;
    for (const size of sizes ?? []) {
      const key = variantIdFor(colorId, size);
      out.push({
        colorId,
        color: typeof color === "string" ? null : color.name?.en ?? colorId,
        size,
        stock: Number(stockByKey[key] ?? 0) || 0,
        priceOverride: variantMeta[key]?.priceOverride ?? null,
        active: variantMeta[key]?.active !== false,
        sku: normalizeSku(variantMeta[key]?.sku)
      });
    }
  }
  return out;
}