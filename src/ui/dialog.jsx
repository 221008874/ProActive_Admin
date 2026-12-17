import { useCallback, useEffect, useId, useRef } from "react";
import { IconClose } from "./icons";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({ open, onClose, title, children, footer, className = "", bodyRef, closeLabel = "Close" }) {
  const dialogRef = useRef(null);
  const headingId = useId();
  const openerRef = useRef(null);
  const onKey = useCallback((e) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose?.(); return; }
    if (e.key !== "Tab") return;
    const nodes = Array.from(dialogRef.current?.querySelectorAll(FOCUSABLE) ?? [])
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (nodes.length === 0) {
      e.preventDefault();
      dialogRef.current?.focus?.();
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    // Capture the opener before the dialog can steal focus, so closing gives
    // the user back the control they used.
    try { openerRef.current = document.activeElement; } catch { /* non-DOM */ }
    dialogRef.current?.focus?.();
    document.addEventListener("keydown", onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prev;
      const opener = openerRef.current;
      if (opener && typeof opener.focus === "function") opener.focus();
    };
  }, [open, onKey]);

  if (!open) return null;

  return (
    <>
      <div className="pa-sheet-backdrop" onClick={onClose} />
      <div
        ref={dialogRef}
        className={`pa-editor ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? headingId : undefined}
        aria-label={title ? undefined : "Dialog"}
        tabIndex={-1}
      >
        {title && (
          <div className="pa-editor__head">
            <h2 id={headingId} className="pa-editor__title">{title}</h2>
            <button type="button" className="pa-icon-btn" style={{ width: 44, height: 44 }} aria-label={closeLabel} onClick={onClose}>
              <IconClose width={22} height={22} />
            </button>
          </div>
        )}
        <div className="pa-editor__body" ref={bodyRef}>{children}</div>
        {footer && <div className="pa-editor__foot">{footer}</div>}
      </div>
    </>
  );
}
