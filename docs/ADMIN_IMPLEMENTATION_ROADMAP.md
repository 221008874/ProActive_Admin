# ProActive Admin — Implementation Roadmap

Companion to `docs/ADMIN_GAP_ANALYSIS.md`. Ordered by risk, not by feature appeal.
Constraint for every milestone: reuse the existing architecture (Firestore + Store
`/api/admin/*` routes + `src/ui` design system), keep backward compatibility with the
Store and with existing documents, and never add a second source of truth.

> Spec caveat: the Functional Specification §4.1–4.14 was not supplied. The roadmap is
> derived from the verified codebase; align milestone names to the real spec sections
> when it is available. No source changes were made in this phase.

## Ordering principles

1. Prove the security posture before adding features.
2. Collapse duplicated write paths before deepening the workflows that use them.
3. Add role granularity before delegating more power to more people.
4. Only then extend orders, customers, reports and content.

---

## M0 — Baseline & verification (P0, no code)

**Scope**
- Resolve the rules contradiction: inspect the deployed rules in the Firebase project and compare with
  `E:\ProActive_Store\firestore.rules` (`firestore.rules.strict`) and `firestore.rules.baseline`.
- Confirm which env values are set in the admin deployment (`VITE_STORE_API_BASE`, `VITE_STORE_URL`,
  `VITE_FIRESTORE_DATABASE_ID`) and which code paths are therefore live.
- Pin the audit to a commit; commit or park the current uncommitted work.
- Re-run `npx vitest run` (23 files / 211 tests) and `npx eslint src` as the baseline.

**Acceptance criteria**
- A short record of the deployed rules (version/hash + diff to repo) and of the deployment env.
- Every "NEEDS VERIFICATION" row in the gap analysis resolved to COMPLETE/PARTIAL/MISSING.
- Spec §4.1–4.14 mapping confirmed or replaced.

**API/data changes**: none. **Dependencies**: Firebase project access.

---

## M1 — P0 security hardening

**Scope**
1. Replace the unsigned Cloudinary preset upload with the existing signed route
   (`server/admin/cloudinary/sign.js`): admin requests a signature, uploads with it.
   Remove the hardcoded cloud name/preset from `src/services/cloudinary.js`.
2. Add security headers to the admin deployment (`vercel.json`): CSP, `X-Content-Type-Options`,
   `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`, HSTS.
3. Share one phone normaliser between the Store and the panel (single function, copied or
   imported from a shared module) and use it in `src/services/customers.js`.
4. Remove the hardcoded Firebase config fallback from `src/services/firebase.js`; fail loudly
   (or keep only the public project defaults behind an explicit dev flag).
5. Add a top-level error boundary around `AppRoutes`.
6. Add `.github/workflows/ci.yml` for the admin (lint + vitest + build), mirroring the Store's.

**Acceptance criteria**
- No unsigned upload preset remains in source; uploads still work from the product editor,
  collection banner and homepage editor.
- Response headers visible on the deployed admin URL.
- Blocking a phone whose number is formatted `010 1234-5678` or uses Arabic-Indic digits
  produces the same hash the checkout server checks.
- CI is green on the default branch.

**API/data changes**: none in Firestore; the signature route already exists.
**Dependencies**: M0 (env knowledge). **Testing**: unit test for the phone hash against the server's
algorithm (fixture in `src/test/`), header assertions (or manual check), CI pipeline.

**Progress (2026-12-19)**
- Done: signed Cloudinary uploads (`src/services/cloudinary.js`, no unsigned fallback), security headers
  (`vercel.json`), shared phone normalisation (`normalizePhone` in `src/services/customerLogic.js` used by
  `src/services/customers.js`), production-only Firebase config guard, global error boundary
  (`src/components/ErrorBoundary.jsx`), admin CI (`.github/workflows/ci.yml`).
- Tests: 25 files / 222 tests pass (`npx vitest run`), eslint clean, production build succeeds.
- Still to verify after deployment: response headers on the live URL; the first signed upload against
  Cloudinary (the server signs `max_bytes`, so the client must echo it exactly); `ADMIN_ALLOWED_ORIGINS`
  and `CLOUDINARY_*` set on the Store; CI green on the remote; tighten `connect-src` from `https:` once
  `VITE_STORE_API_BASE` is fixed.

---

## M2 — P0 single write authority

**Scope**
- Make `VITE_STORE_API_BASE` mandatory for order status/cancel/return and stock adjustments, or move the
  browser fallback behind an explicit emergency flag. Prefer failing loudly over a silent weaker path.
- If a fallback must stay, it must write `stock_movements`, `statusHistory`, and the catalogue dirty flag
  atomically, and repair denormalised product fields inside the same transaction where possible.
- Add audit entries for the direct client writes that remain (product save/archive, coupon CRUD,
  category/collection changes, settings, blocklist, staff claims) in the same batch as the data.

**Acceptance criteria**
- Order and stock mutations produce identical documents and side effects through either path
  (or only one path exists).
- Every mutating admin action leaves an `admin_logs` row with who/what/before/after.
- No admin action can leave product denormalisation stale.

**API/data changes**: optional `admin_logs` schema documentation; no new collections.
**Dependencies**: M1. **Testing**: integration tests against the fake Firestore for the fallback path,
or deletion tests that assert the code path is unreachable.

**Progress (2026-12-19)**
- Done: order/stock mutations now require the Store API; the direct browser path is an explicit
  `VITE_ALLOW_DIRECT_ORDER_WRITES=true` opt-in and otherwise fails with `ORDER_API_NOT_CONFIGURED`
  (`src/services/orders.js`). When opted in, the fallback now stages `admin_logs`, `stock_movements`,
  `updatedAt` and the shipped/delivered outbox row in the same transaction, and reuses the restocked
  lines instead of re-reading the order.
- Done: audit entries for every remaining direct write via `src/services/audit.js` (server-shaped
  `admin_logs` rows staged on the caller's batch/transaction): products save/archive/recompute/stock,
  coupons generate/update/toggle/delete, categories/collections, store settings/taxonomy/governorates,
  size guides, customer block/unblock. Admin claim grants/revokes are audited in
  `E:\ProActive_Store\server\admin\users.js`.
- Tests: 27 files / 229 tests pass (new `audit.test.js`, `orderWritePath.test.js`), eslint clean, build OK.
- Remaining: homepage publish/rollback and document retry still rely on server-side audits (not written by
  those routes); per-item return decisions stay an M4 UI item; deploy the Store `users.js` change.

---

## M3 — P1 identity, roles and access control

**Scope**
- Replace the binary `admin` claim with a role claim (`owner`, `admin`, `ops`, `support`, `viewer`)
  while keeping `admin: true` working for existing tokens during migration.
- Update `firestore.rules`, `server/_core/authz.js` and `AdminShell.jsx` to enforce/read roles.
- Staff page: role selector, disabled-account state, claim-change audit; keep self-revoke protection.
- Handle disabled users in `AuthContext` with a clear message.

**Acceptance criteria**
- A viewer cannot write; an ops user can change orders/stock but not settings or roles.
- Existing admin tokens keep working until re-login.
- Every claim change is audited and visible in Ops.
- No route or Firestore write depends on the UI guard alone.

**API/data changes**: `server/admin/users.js` accepts `role`; rules read the new claim; optional
`staff_roles` doc. **Dependencies**: M2. **Testing**: rules tests on the emulator (extend the Store's
`scripts/test-rules.mjs`), `authz` unit tests, nav/guard render tests.

---

## M4 — P1 orders, returns and payments

**Scope**
- Payment actions in the order detail (mark paid, refund) using the existing `paymentStatus` server parameter.
- Per-item return decisions (the server already supports `restockItems`); reason capture per line.
- Internal notes field (server already accepts `note`).
- Bulk actions (confirm, ship) with a confirmation summary.
- Server-side pagination / cursor fetch instead of loading all orders per tab.
- Show the archived invoice from the order detail (it exists in the Bills tab today).

**Acceptance criteria**
- Refund is impossible unless the payment is paid; restock quantities match the per-item decisions.
- Every action is reflected in `statusHistory` and `admin_logs`.
- The orders page does not fetch the entire collection to render one tab.
- Cancelling/returning never double-credits stock (idempotence test).

**API/data changes**: order document fields already exist (`payment`, `fulfillment`, `internalNotes`,
`statusHistory`); add a composite index if a cursor query needs one. **Dependencies**: M2.
**Testing**: pure `orderLogic` tests extended; fake-Firestore transaction tests; fixture order with a
returned line.

---

## M5 — P1 customers and inventory depth

**Scope**
- Customer detail route: orders, spend, governorate, last activity, block/unblock with a dialog (replace
  `window.prompt`), and a list of all blocked hashes (including phones with no current orders).
- Inventory: bulk stock edit, per-variant movement history (from `stock_movements`), zero-stock filter,
  reservation/available display if the Store introduces reservations.
- Product export (CSV) mirroring the existing import columns.

**Acceptance criteria**
- A blocked customer can be found and unblocked without having an order in the list.
- Every stock edit appears in `stock_movements` and reconciles with `totalStock`.
- Exported CSV re-imports without changing values.

**API/data changes**: none required (reads `stock_movements`, `blocklist`); reuse `/admin/stock/adjust`
and `/admin/import`. **Dependencies**: M2 (stock authority), M1 (hash parity).
**Testing**: `customerLogic` tests, stock reconciliation test, CSV round-trip test.

---

## M6 — P1 reporting and finance

**Scope**
- Custom date range (from/to) in addition to presets; reuse `reportLogic.js`.
- Revenue, cancelled, AOV (exists) plus gross margin (needs cost price on products), category mix,
  top customers, coupon redemption detail.
- PDF export in addition to CSV; Arabic-aware.

**Acceptance criteria**
- Report totals equal the sum of `stats_daily` for the selected range; a missing rollup day is shown,
  not silently zero.
- Margin is hidden when a product has no cost price.
- Exported PDF/CSV render Arabic correctly.

**API/data changes**: add `costPrice` to `products_egp` (optional, backward compatible); rollup may need
`product_stats_daily` (already reserved in rules). **Dependencies**: M0 (rollup running), M4 (order
status model stable). **Testing**: `reportLogic` unit tests for ranges/margins, golden CSV/PDF snapshot,
Arabic font test (pattern already exists in `couponSheetArabicPdf.test.js`).

---

## M7 — P2 content and merchandising

**Scope**
- Verify and test the new Homepage editor (`HomepagePage.jsx`): banner CRUD/reorder/scheduling, section
  types, featured picks, preview, history/rollback, publish validation. The helper validation is already
  tested (`src/test/homepageAdmin.test.js`); add a page-level test and exercise publish against the Store API.
- Wire remaining merchandising capabilities if the Store exposes them (`home_banners`, `merchandising`).
- Collection scheduling UI already exists; add validation feedback.

**Acceptance criteria**
- Saving never mutates the live storefront; publishing is the only live write and is validated server-side.
- A failed publish leaves the draft intact and shows the server error.
- Rollback restores a previous published version.
- The page appears in `navRouting.test.js` HEADINGS and renders.

**API/data changes**: none expected (`server/admin/home.js` exists). **Dependencies**: M0 (Store API
configured). **Testing**: render test + service tests mocking `storeApi`; validate `validateHomepageDraft`
against `homeAdminCore` codes.

---

## M8 — P2 operations and resilience

**Scope**
- Backups page: trigger a Firestore export and list recent exports (the Store has a GitHub Actions
  backup workflow and a backup script).
- System health: last rollup, last catalogue build, dirty flag, cron freshness (data partly on Ops).
- Outbox management: retry/cancel a stuck notification (read-only today).
- Performance: replace N+1 variant reads with a collection-group index (`variants` group query) or stored
  aggregates; cache badge counts.
- Add a global "last updated" and refresh pattern.

**Acceptance criteria**
- An owner can see whether tonight's rollup and the catalogue publish ran.
- A stuck outbox row can be retried from the panel and the result is audited.
- Shell load performs a bounded number of reads independent of product count.

**API/data changes**: `variants` collection-group index in `firestore.indexes.json`; possibly a
`/api/admin/backup` route. **Dependencies**: M2, M4. **Testing**: index-backed query test against the
emulator; ops service tests with fake snapshots.

---

## M9 — P3 advanced (after the Store grows the data)

**Scope / notes**
- Review moderation, customer accounts admin, return requests from shoppers: blocked until the Store
  implements reviews, customer auth and return requests (see `E:\ProActive_Store\docs\SPEC_GAP_ANALYSIS.md`).
- Offline-capable admin (Firestore persistence + queued writes).
- Multi-store support (PI/USD) only if the business revives it; the current README still describes three
  stores while the code is EGP-only.
- Advanced analytics, saved views, keyboard shortcuts.

**Acceptance criteria**: defined per feature once the data source exists.

---

## Cross-cutting testing requirements

- Keep the pure-logic suites (`productLogic`, `orderLogic`, `customerLogic`, `couponLogic`, `reportLogic`)
  as the first line; extend them with every rule added.
- Add rules tests for every new authorization branch (emulator; pattern in
  `E:\ProActive_Store\scripts\test-rules.mjs`).
- Add one integration test per write path against the fake Firestore (no test-only divergence).
- Add CI (M1) so none of the above can regress silently.
- Browser-level smoke (Playwright exists in the Store) for sign-in → orders → status change once the admin
  gets a CI runner.

## Dependency graph (summary)

```
M0 ─┬─> M1 ─> M2 ─┬─> M3
    │             ├─> M4 ─┬─> M6
    │             ├─> M5  │
    │             └─> M8  │
    └─> M7 <──────────────┘ (needs Store API configured)
M9 depends on new Store capabilities.
```
