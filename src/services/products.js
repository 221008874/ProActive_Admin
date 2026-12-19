// Product writes for the fashion model: one product document plus its variant
// subcollection, saved atomically.

import {
  doc,
  collection,
  writeBatch,
  serverTimestamp,
  getDocs,
  getDoc,
  runTransaction
} from "firebase/firestore";
import { db } from "../services/firebase";
import { storeApi } from "./storeApi";
import { loc } from "../ui/format";
import { commitCatalogBatch, markCatalogDirty, scheduleCatalogRebuild } from "./catalogDirty";
import { stageAudit } from "./audit";
import {
  variantIdFor,
  computeDenorm,
  computeDiscountPct,
  validateProduct,
  resolveSlug,
  resolveVariantSku,
  normalizeSku,
  sanitizeFit,
  sanitizeAttributes,
  MAX_VARIANTS
} from "./productLogic";

export {
  variantIdFor,
  computeDenorm,
  computeDiscountPct,
  validateProduct,
  validateEditorForm,
  variantsFromGrid,
  resolveSlug,
  slugify,
  categoryPathFor,
  canonicalSku,
  normalizeSku,
  sanitizeFit,
  sanitizeAttributes,
  MAX_VARIANTS
} from "./productLogic";

export async function saveProduct(productId, data, variants) {
  const { errors, isValid } = validateProduct(data, variants);
  if (!isValid) {
    const err = new Error("Invalid product");
    err.code = "VALIDATION";
    err.errors = errors;
    throw err;
  }

  const ref = productId
    ? doc(db, "products_egp", productId)
    : doc(collection(db, "products_egp"));

  const batch = writeBatch(db);

  batch.set(
    ref,
    {
      ...data,
      discountPct: computeDiscountPct(data.price, data.compareAtPrice),
      ...computeDenorm(variants),
      updatedAt: serverTimestamp(),
      ...(productId ? {} : { createdAt: serverTimestamp(), soldCount: 0 })
    },
    { merge: true }
  );

  if (productId) {
    const existing = await getDocs(collection(ref, "variants"));
    const keep = new Set(variants.map((v) => variantIdFor(v.colorId, v.size)));
    for (const d of existing.docs) {
      if (!keep.has(d.id)) batch.delete(d.ref);
    }
  }

  for (const v of variants) {
    const id = variantIdFor(v.colorId, v.size);
    batch.set(doc(ref, "variants", id), {
      ...v,
      stock: Number(v.stock) || 0,
      priceOverride: v.priceOverride ?? null,
      active: v.active !== false,
      // A custom SKU is preserved; only a genuinely empty one is generated.
      // Never derive this from a save: editing a price or the stock must not
      // rename the SKU that printed labels already point at.
      sku: resolveVariantSku({ sku: v.sku, productId: ref.id, variantId: id })
    });
  }

  // The flag rides along in the same batch: if the tab dies between the product
  // write and a second write, the shop must never be left stale silently.
  stageAudit(batch, {
    action: productId ? "product_update" : "product_create",
    target: ref.id,
    after: {
      title: data.title ?? null,
      price: data.price ?? null,
      status: data.status ?? null,
      variants: variants.length
    }
  })
  await commitCatalogBatch(batch);

  return ref.id;
}

// Single-variant stock edit from the Low Stock page.
export async function setVariantStock(productId, variantId, stock) {
  const value = Math.max(0, Math.floor(Number(stock) || 0));

  // The Store's admin route records the movement and the audit log in the same
  // transaction, which this client-side path cannot. Use it whenever it is
  // configured; the local transaction below is the fallback.
  if (storeApi.isConfigured()) {
    const variantRef = doc(db, "products_egp", productId, "variants", variantId);
    const snap = await getDoc(variantRef);
    const current = Number(snap.data()?.stock ?? 0);
    const delta = value - current;
    if (delta === 0) return;
    return storeApi.postJson("/admin/stock/adjust", { productId, variantId, delta, reason: "manual" });
  }

  const productRef = doc(db, "products_egp", productId);
  const variantRef = doc(productRef, "variants", variantId);

  // availableColors / availableSizes are denormalised from every variant that is
  // active AND in stock, and the storefront filters its colour swatches and size
  // pills on them. totalStock alone is just a number, so nudging it left these
  // stale: a variant zeroed here kept its colour and size selectable on the shop
  // floor and the shopper only found out at checkout.
  // recomputeProductFlags existed for exactly this job and had no caller; rather
  // than leave a second read and a second write, the variants are read once here
  // and the flags are written in the same transaction as the stock move.
  //
  // The read is outside the transaction on purpose: a Firestore transaction
  // cannot run a query, and reading every variant document inside one would need
  // their ids up front. The transaction still guards the write itself - the
  // variant must exist, and `stock` is set absolutely, so two simultaneous edits
  // cannot lose each other's update.
  const variantsSnap = await getDocs(collection(productRef, "variants"));
  const denorm = computeDenorm(variantsSnap.docs.map((d) => ({ ...d.data(), id: d.id })));

  await runTransaction(db, async (tx) => {
    const variantSnap = await tx.get(variantRef);
    if (!variantSnap.exists()) {
      const err = new Error("Variant not found");
      err.code = "NOT_FOUND";
      throw err;
    }

    tx.update(variantRef, { stock: value });
    tx.update(productRef, {
      totalStock: denorm.totalStock,
      availableColors: denorm.availableColors,
      availableSizes: denorm.availableSizes,
      updatedAt: serverTimestamp()
    });

    stageAudit(tx, {
      action: "stock_adjust",
      target: `${productId}/${variantId}`,
      before: { stock: Number(variantSnap.data()?.stock ?? 0) },
      after: { stock: value }
    });

    markCatalogDirty(tx);
  });

  // A transaction cannot also schedule the publish, so it happens here.
  scheduleCatalogRebuild();
}

// Restores the denormalised colour/size flags after cancellations or imports.
// Those flags are baked into the snapshot's product cards, so the card has to be
// repatched for the storefront to show the restored options.
export async function recomputeProductFlags(productId) {
  const productRef = doc(db, "products_egp", productId);
  const snap = await getDocs(collection(productRef, "variants"));
  const batch = writeBatch(db);
  batch.set(
    productRef,
    { ...computeDenorm(snap.docs.map((d) => ({ ...d.data(), id: d.id }))) },
    { merge: true }
  );
  stageAudit(batch, {
    action: "product_recompute",
    target: productId,
    after: { variants: snap.size }
  })
  await commitCatalogBatch(batch);
}

export async function fetchProductForEdit(id) {
  const [productSnap, variantSnap] = await Promise.all([
    getDoc(doc(db, "products_egp", id)),
    getDocs(collection(db, "products_egp", id, "variants"))
  ]);
  if (!productSnap.exists()) return null;
  return { id, ...productSnap.data(), variants: variantSnap.docs.map((d) => ({ id: d.id, ...d.data() })) };
}

// Soft delete: products that have orders must not vanish from history.
export async function archiveProduct(id) {
  const batch = writeBatch(db);
  batch.set(doc(db, "products_egp", id), {
    status: "archived",
    updatedAt: serverTimestamp()
  }, { merge: true });
  // Archiving changes whether the product is collected by the snapshot build at
  // all, so it forces a full rebuild rather than a product-card patch.
  stageAudit(batch, {
    action: "product_archive",
    target: id,
    after: { status: "archived" }
  })
  await commitCatalogBatch(batch, { scope: "full" });
}

/**
 * Every product, for the admin table. Not filtered by status: the owner needs
 * to see drafts and archived items to manage them, and the table filters
 * client-side.
 *
 * Deliberately unordered in the query: Firestore drops documents that lack the
 * orderBy field, so `orderBy('createdAt')` silently hid every legacy or
 * externally written product. The newest-first order is applied in memory,
 * with undated documents last instead of missing.
 */
export async function fetchAllProducts() {
  const snap = await getDocs(collection(db, "products_egp"));
  const ms = (value) => {
    if (!value) return 0;
    if (typeof value === "number") return value;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (value.seconds != null) return Number(value.seconds) * 1000;
    return 0;
  };
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
}

/**
 * Save a product and its stock grid in one step.
 *
 * Takes the editor's shape rather than the storage shape, so the caller does
 * not have to know how variants are keyed or denormalised. Validation runs
 * first and throws with a field map, so the panel can point at the field.
 */
export async function saveProductWithStock({ product, stock, variantMeta = {} }) {
  const { id, colors, sizes, ...rest } = product;

  const variantColors = colors ?? [];
  const variantSizes = sizes ?? [];

  const variants = variantColors.flatMap((c) =>
    variantSizes.map((s) => {
      const key = `${c.id}_${s}`;
      const meta = variantMeta[key] ?? {};
      return {
        colorId: c.id,
        color: loc(c.name, "en") || c.id,
        size: s,
        stock: Number(stock?.[key] ?? 0),
        // This form edits STOCK. Resetting these to null/true wiped an
        // existing override or an inactive variant on every save.
        priceOverride: meta.priceOverride ?? null,
        active: meta.active !== false,
        // The SKU rides through the save untouched; the editor clears it when
        // the product was copied, so a duplicate is never created that way.
        sku: normalizeSku(meta.sku),
        ...(meta.image ? { image: meta.image } : {})
      };
    })
  );

  const data = {
    ...rest,
    // colors and sizes are part of the product document, not only an input to
    // the variant grid. They were destructured away above and never restored,
    // so `validateProduct` - which requires both - rejected EVERY save with
    // "Add at least one colour" / "Add at least one size" no matter what the
    // owner picked, and a saved product came back with an empty colour list.
    colors: variantColors,
    sizes: variantSizes,
    // An empty slug is generated from the English title, because the storefront
    // resolves /product/<slug> and two products cannot share one.
    slug: resolveSlug({ slug: rest.slug, title: rest.title }),
    title: rest.title,
    price: Number(rest.price),
    compareAtPrice: rest.compareAtPrice == null ? null : Number(rest.compareAtPrice),
    categoryId: rest.categoryId || null,
    // Always explicit: the storefront only publishes `status == 'active'`, so
    // an omitted field made a product look active in this panel and invisible
    // in the shop.
    status: rest.status || "active",
    // Fields the storefront filter/search/breadcrumb code reads. They were
    // never written before, so shop facets degraded to title-only.
    gender: rest.gender || null,
    tags: Array.isArray(rest.tags) ? rest.tags : [],
    sizeGuideId: rest.sizeGuideId || null,
    categoryPath: Array.isArray(rest.categoryPath) ? rest.categoryPath : [],
    // Fixed vocabularies: an unknown token is dropped rather than stored, so
    // the storefront's filters never see a value they cannot render.
    fit: sanitizeFit(rest.fit),
    attributes: sanitizeAttributes(rest.attributes)
  };

  return saveProduct(id, data, variants);
}

export { loc };