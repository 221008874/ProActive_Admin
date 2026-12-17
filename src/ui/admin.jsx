import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { Count } from "./primitives";
import { loc, stockLevel } from "./format";

const THEME_KEY = "theme";

/**
 * Dark theme flag, persisted and applied to <html data-theme>.
 *
 * tokens.css already defines the dark values under :root[data-theme="dark"], so
 * the only job here is remembering the choice and flipping the attribute. The
 * effect is where it happens so server rendering (tests) never touches the DOM.
 */
function useTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
    } catch {
      return "light"; // private mode
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* private mode: the theme still applies for this session */
    }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))];
}

/**
 * Admin layout: black sidebar on desktop, bottom bar on phones, content on the right.
 *
 * items:      [{ key, label, href, badge?, badgeTone? }] – the full sidebar.
 * phoneItems: [{ key, label, href, Icon }] – the four tabs shown on a phone.
 *             When given, CSS folds the sidebar into this bar below 768px.
 * active/badges are supplied by the caller, but an item rendered as a router
 * NavLink sets aria-current itself, so `active` is only a fallback.
 */
export function AdminShell({ items, phoneItems, active, email, onSignOut, onToggleLang, children, labels = {} }) {
  const [theme, toggleTheme] = useTheme();
  const langLabel = labels.lang ?? "العربية";

  return (
    <div className="pa-shell">
      <aside className="pa-side">
        <div className="pa-side__top">
          <div className="pa-side__brand">
            <div className="pa-logo">PROACTIVE</div>
            <small>{labels.brand ?? "Admin"}</small>
          </div>
          <nav aria-label={labels.nav ?? "Admin navigation"} className="pa-side__nav">
            {items.map((it) => (
              <NavLink key={it.key} to={it.href} aria-current={active === it.key ? "page" : undefined}>
                <span>{it.label}</span>
                {it.badge ? <Count n={it.badge} tone={it.badgeTone} large /> : null}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="pa-side__foot">
          <div className="pa-side__email" title={email ?? ""}>{email}</div>
          <div className="pa-side__footrow">
            <a href="#signout" onClick={(e) => { e.preventDefault(); onSignOut?.(); }}>
              {labels.signOut ?? "Sign out"}
            </a>
            <button type="button" className="pa-langtoggle" onClick={onToggleLang}>{langLabel}</button>
          </div>
          <div className="pa-side__footrow">
            <button type="button" className="pa-langtoggle" onClick={toggleTheme}>
              {theme === "dark" ? (labels.themeLight ?? "Light theme") : (labels.themeDark ?? "Dark theme")}
            </button>
          </div>
        </div>
      </aside>

      {/* Phone: brand header + the same nav, four items, fixed to the bottom. */}
      <header className="pa-phonehead">
        <div className="pa-phonehead__brand">
          <span className="pa-logo">PROACTIVE</span>
          <small>{labels.brand ?? "Admin"}</small>
        </div>
        <button type="button" className="pa-phonehead__lang" onClick={onToggleLang}>{langLabel}</button>
      </header>

      {phoneItems?.length > 0 && (
        <nav className="pa-side__phone" aria-label={labels.nav ?? "Sections"}>
          {phoneItems.map((it) => (
            <NavLink key={it.key} to={it.href} aria-current={active === it.key ? "page" : undefined}>
              {it.Icon ? <it.Icon width={20} height={20} /> : null}
              <span>{it.label}</span>
              {it.badge ? <Count n={it.badge} tone={it.badgeTone} /> : null}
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
    <header className="pa-pagehead">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="pa-subtitle" style={{ marginTop: 4 }}>{subtitle}</p>}
      </div>
      {actions && <div className="pa-pagehead__actions">{actions}</div>}
    </header>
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
