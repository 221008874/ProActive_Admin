import { useState } from "react";
import { NavLink } from "react-router-dom";
import { Count } from "./primitives";
import { loc, stockLevel } from "./format";

/**
 * Admin layout: black sidebar on desktop, bottom bar on phones, content on the right.
 *
 * items:      [{ key, label, href, badge?, badgeTone? }] — the full sidebar.
 * phoneItems: [{ key, label, href, Icon }] — the four tabs shown on a phone.
 *             When given, CSS folds the sidebar into this bar below 768px.
 * active/badges are supplied by the caller, but an item rendered as a router
 * NavLink sets aria-current itself, so `active` is only a fallback.
 */
export function AdminShell({ items, phoneItems, active, email, onSignOut, children, labels = {} }) {
  return (
    <div className="pa-shell">
      <aside className="pa-side">
        <div className="pa-side__brand">
          <div className="pa-logo">PROACTIVE</div>
          <small>{labels.brand ?? "Admin"}</small>
        </div>
        {items.map((it) => (
          <NavLink key={it.key} to={it.href} aria-current={active === it.key ? "page" : undefined}>
            {it.label}
            {it.badge ? <Count n={it.badge} tone={it.badgeTone} large /> : null}
          </NavLink>
        ))}
        <div className="pa-side__foot">
          <div className="pa-side__email" title={email ?? ""}>{email}</div>
          <a href="#signout" onClick={(e) => { e.preventDefault(); onSignOut?.(); }}>
            {labels.signOut ?? "Sign out"}
          </a>
        </div>
      </aside>

      {/* Phone: the same nav, four items, fixed to the bottom. */}
      {phoneItems?.length > 0 && (
        <nav className="pa-side__phone" aria-label="Sections">
          {phoneItems.map((it) => (
            <NavLink key={it.key} to={it.href} aria-current={active === it.key ? "page" : undefined}>
              {it.Icon ? <it.Icon width={22} height={22} /> : null}
              <span>{it.label}</span>
            </NavLink>
          ))}
        </nav>
      )}

      <main className="pa-content">{children}</main>
    </div>
  );
}

export function PageTitle({ title, subtitle, actions }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div><h1>{title}</h1>{subtitle && <div className="pa-subtitle">{subtitle}</div>}</div>
      {actions && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>{actions}</div>}
    </div>
  );
}

/**
 * Colour × size stock grid (the key admin control).
 * colors:   [{ id, name:{ar,en}, hex }]        sizes: ["XS","S",...]
 * stock:    { "red_M": 3, ... }                 keys use the SAME variantId format as the migration plan: "<colorId>_<size>"
 * onChange: (variantId, newStock) => void
 * Convert to/from the `variants` array with variantsToStock / stockToVariants below.
 */
export function StockGrid({ colors, sizes, stock, onChange, lang = "en", totalLabel }) {
  const total = Object.values(stock).reduce((s, n) => s + (Number(n) || 0), 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="pa-subtitle" style={{ fontSize: 12 }}>{totalLabel ?? `Total ${total} · 0 = sold out`}</div>
      </div>
      <div className="pa-stock" style={{ "--cols": sizes.length }}>
        <span />
        {sizes.map((s) => <span key={s} className="pa-stock__col">{s}</span>)}
        {colors.map((c) => (
          <Row key={c.id} color={c} sizes={sizes} stock={stock} onChange={onChange} lang={lang} />
        ))}
      </div>
    </div>
  );
}
function Row({ color, sizes, stock, onChange, lang }) {
  return (
    <>
      <span className="pa-stock__row-label"><span className="pa-dot pa-dot--sm" style={{ "--sw": color.hex }} />{loc(color.name, lang)}</span>
      {sizes.map((s) => (
        <StockCell key={`${color.id}_${s}`} id={`${color.id}_${s}`} value={stock[`${color.id}_${s}`] ?? 0}
          onChange={onChange} ariaLabel={`${loc(color.name, lang)} ${s} stock`} />
      ))}
    </>
  );
}

/**
 * One stock cell.
 *
 * The grid used to coerce the field to a number on every keystroke, so the
 * moment an owner cleared a cell to retype it the value snapped to 0 - there was
 * no way to blank a cell. The cell now keeps a local draft and commits on blur,
 * so clearing it and typing a new number works. `data-level` still reflects the
 * committed value, which is what the low/zero highlighting paints from.
 */
function StockCell({ id, value, onChange, ariaLabel }) {
  const [draft, setDraft] = useState(() => stockDraft(value));
  // Reset during render (React's documented pattern) instead of in an effect:
  // re-syncing on every prop change through an effect causes a second render
  // pass and lints as a cascading render.
  const [lastValue, setLastValue] = useState(() => value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(stockDraft(value));
  }

  return (
    <input inputMode="numeric" pattern="[0-9]*" aria-label={ariaLabel}
      value={draft} data-level={stockLevel(Number(value))}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={() => {
        const n = Math.max(0, parseInt(draft || "0", 10));
        setDraft(n === 0 ? "" : String(n));
        onChange(id, n);
      }} />
  );
}

/** Zero reads as an empty cell ("not set") rather than a typed 0. */
function stockDraft(value) {
  return value === 0 ? "" : String(value ?? "");
}

/** variants[] (Firestore subcollection) -> { "red_M": 3 } for the grid */
export const variantsToStock = (variants) => Object.fromEntries(variants.map((v) => [`${v.colorId}_${v.size}`, v.stock]));

/** grid state -> variants[] for saveProduct() in services/products.js (migration 6.2) */
export function stockToVariants(colors, sizes, stock, prev = []) {
  const old = Object.fromEntries(prev.map((v) => [`${v.colorId}_${v.size}`, v]));
  return colors.flatMap((c) => sizes.map((s) => {
    const id = `${c.id}_${s}`;
    return { ...(old[id] ?? { priceOverride: null, active: true }), colorId: c.id, color: c.name?.en ?? c.id, size: s, stock: Number(stock[id] ?? 0) };
  }));
}
