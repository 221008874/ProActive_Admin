# ProActive Admin — Gap Analysis (Phase 1 Audit)

Status: read-only audit of the current working tree.
Audit target: `E:\ProActive_Admin` (panel) + `E:\ProActive_Store` (backend/API it calls).

## 0. Snapshot and caveats

- Repository state: HEAD `aacac41` **plus uncommitted work** (25 modified + several untracked files). Files were still
  being edited while this audit ran (`src/pages/HomepagePage.jsx` was written at 08:34, `src/App.jsx`/`src/config/nav.js`
  at 08:35). Findings are pinned to that state; re-verify before implementation.
- **The Functional Specification §4.1–4.14 was not available**: nothing in the conversation, and `E:\ProActive_Decs`
  contains only an empty README. The coverage matrix below therefore maps each §4.N row to the most plausible
  admin domain inferred from the codebase. **The row titles are inferences, not the spec's titles.** Replace the
  mapping once the spec is supplied; the module-level evidence will not change.
- Verified locally: `npx vitest run` → **23 files / 211 tests pass**; `npx eslint src --max-warnings=0` → clean.

## 1. Executive summary

The panel is a working, well-structured single-owner back office. Core commerce administration is real and
end-to-end: catalogue with colour×size variants, order lifecycle with server-enforced transitions, coupons with
printable QR sheets, categories/collections, governorates and store settings, reports, and a read-only ops log.
The Store backend is the authoritative writer for orders, stock and homepage publication.

The gaps are not "screens are missing". They are:

1. **Security hardening and operations** (P0): deployment posture of Firestore rules is contradictory and
   unverified; Cloudinary uploads use an unsigned public preset hardcoded in the client; the admin deployment
   sends no security headers; the admin has no CI.
2. **One write authority, not two** (P0/P1): several admin actions write Firestore directly from the browser and
   duplicate server logic, with weaker side effects (no `stock_movements`, no `admin_logs`, no outbox).
3. **Operational depth** (P1): no refund/payment-state actions, no per-item return decisions, no internal order
   notes, no customer detail/history, no granular roles, no backups UI, limited reports.
4. **Scale risks** (P2): N+1 variant reads on every shell load and several unbounded collection scans.

## 2. Existing architecture

### Store and Admin applications
| App | Path | Stack | Role |
|---|---|---|---|
| Storefront | `E:\ProActive_Store` | React 19 + Vite 7, Firebase web SDK | Shopper SPA; calls `/api/*` |
| Admin | `E:\ProActive_Admin` | React 19 + rolldown-vite, Firebase web SDK, react-router 7 | Owner back office |

### Backend / API
- `E:\ProActive_Store\api\[...path].js` is the single Vercel function; it dispatches ~28 routes from
  `server/**` by path (`ROUTES` table, lines 51–80). Rewrites live in `E:\ProActive_Store\vercel.json` (plus 4 crons).
- `firebase-admin` (`server/_core/serverDb.js`, `firebaseAdmin.js`) is the only privileged writer for orders,
  stock, imports, documents, homepage publish and user claims.
- Admin routes are guarded by `requireAdmin` (`server/_core/authz.js`), which verifies the ID token and requires
  the `admin` custom claim.

### Firestore collections and rules
- Canonical model: `E:\ProActive_Admin\docs\DATA_MODEL.md` and `E:\ProActive_Store\docs\DATA_MODEL.md`
  (`products_egp` + `variants`, `orders_egp`, `categories`, `collections`, `egp_coupons`,
  `egp_governorate_costs`, `egp_settings`, `size_guides`, `stats_daily`, `catalog_snapshots`, `outbox`,
  `rate_limits`, `blocklist`, `recent_customers`, `client_orders`, `stock_movements`, `admin_logs`,
  `home_banners`, `merchandising`, `product_stats_daily`).
- Rules: `E:\ProActive_Store\firestore.rules` (= `firestore.rules.strict`) and `firestore.rules.baseline`.
  Current file starts with "**HARDENED rules … NOT SAFE TO DEPLOY YET**" yet is the file `firebase.json` points at.
  `E:\ProActive_Admin\README.md` says rules "live in the Firebase console, not in this repository" — a direct
  contradiction that must be resolved by inspection of the deployed project.

### Authentication and RBAC
- `src/context/AuthContext.jsx`: `onAuthStateChanged` + forced `getIdTokenResult(true)`, requires
  `token.claims.admin === true`; four states (loading/admin/denied/anonymous).
- `src/pages/AdminShell.jsx` `RequireAdmin` is the UX guard; enforcement is Firestore rules + `authz.js`.
- Single role: no permission model. `src/pages/StaffPage.jsx` + `server/admin/users.js` grant/revoke the `admin`
  claim (self-revoke blocked, no audit entry written).

### UI / design system
- `src/ui/*` + `src/tokens.css` + `src/styles/components.css`; `pa-*` class vocabulary shared with the Store.
- Dark/light isn't a theme system here; EN/AR with `dir` handled in `src/context/LanguageContext.jsx`.
- Pages are table-first with skeleton/empty/error states (`src/ui/states.jsx`).

### Tests, CI, deployment
- Admin tests: `src/test/*` (22 files, 204 tests) via Vitest, server-rendered with hand-rolled DOM stubs; no browser/E2E.
- Admin CI: **none** (no `.github`). Deploy: `vercel.json` rewrite only, no headers.
- Store: `E:\ProActive_Store\.github\workflows\ci.yml` (lint, unit tests, build, Firestore rules on emulator) and
  `backup.yml` (daily Firestore export). Playwright tests exist under `playwright-tests/`.

## 3. Feature coverage matrix (§4.1–§4.14, mapped to code)

Legend: COMPLETE = real and wired end-to-end; PARTIAL = some path works, requirement not fully met;
MISSING = not implemented; NEEDS VERIFICATION = code exists but behaviour depends on external config or was not exercised.

| § | Inferred area (spec title unavailable) | Status | Evidence / what is missing |
|---|---|---|---|
| 4.1 | Authentication & session | PARTIAL | `src/pages/SignIn.jsx`, `src/context/AuthContext.jsx`. No password reset, MFA, disabled-account handling, session revocation. |
| 4.2 | Authorization & roles (RBAC) | PARTIAL | `AdminShell.jsx` `RequireAdmin`, `server/_core/authz.js`, `StaffPage.jsx`. One `admin` claim; no read-only/ops/support roles, no claim-change audit. |
| 4.3 | Dashboard / overview | COMPLETE | `OverviewPage.jsx` (pending, today's total computed client-side, low stock, recent orders, quick actions). No charts/comparisons. |
| 4.4 | Product & catalogue management | COMPLETE (core) | `ProductsPage.jsx`, `ProductEditor.jsx`, `services/products.js`, `productLogic.js`; variants, SKUs, images, copy, archive, CSV import. Missing: export, bulk actions, cross-product SKU uniqueness. |
| 4.5 | Inventory management | PARTIAL | `LowStockPage.jsx`, `setVariantStock` in `services/products.js`, `server/admin/stock/adjust.js`. No bulk restock, reservation view, per-variant movement history, inventory valuation. |
| 4.6 | Orders & fulfilment | PARTIAL | `OrdersPage.jsx`, `services/orders.js`, `orderLogic.js`, `server/admin/order/status.js`. Missing UI: explicit payment-state actions (paid/refunded), internal notes, per-item return decisions, bulk actions, server-side pagination. Packing slip only (`services/packingSlip.js`). |
| 4.7 | Customers / CRM | PARTIAL | `CustomersPage.jsx`, `customerLogic.js` (aggregated from orders). No customer detail/history, no addresses, no blocklist management for phones without orders, `window.prompt` for the block reason. |
| 4.8 | Promotions / coupons | COMPLETE (core) | `CouponsPage.jsx`, `services/coupons.js`, `couponLogic.js`, A4 QR sheet `couponSheet.js`. Missing: per-code redemption audit, single-code creation, redemption history export. |
| 4.9 | Categories & collections | COMPLETE | `CategoriesPage.jsx`, `services/categories.js` (CRUD, parent tree, product picker, banner upload, delete guards). |
| 4.10 | Homepage / content management | NEEDS VERIFICATION | `HomepagePage.jsx` (new), `services/homepage.js`, `server/admin/home.js` + `homeAdminCore.js`. Draft/publish/rollback/preview exists and the helpers are unit-tested (`src/test/homepageAdmin.test.js`); the page itself was added minutes before this audit and its publish path depends on the live Store API. |
| 4.11 | Size guides | COMPLETE | `SizeGuidesPage.jsx`, `services/sizeGuides.js`, `server/sizeGuide.js`. |
| 4.12 | Reports & analytics | PARTIAL | `ReportsPage.jsx` reads `stats_daily` written by `server/cron/rollup.js`; CSV export; lifetime best sellers. No custom range beyond presets, no margin/profit, no category/customer breakdown, charts or PDF. |
| 4.13 | Operations & store settings | PARTIAL | `OperationsPage.jsx`, `services/settings.js`: free-shipping threshold, WhatsApp, min order, announcement, rate limits, orders kill-switch, taxonomy, 27 governorates, publish. No payment methods, shipping methods, tax, store hours, email/notification config. |
| 4.14 | Staff, audit & system ops | PARTIAL | `StaffPage.jsx`, `OpsPage.jsx` (`services/ops.js`: outbox, rate limits, duplicate pointers, audit log, stock movements, snapshot status), `BillsPage.jsx`/`BillsPanel.jsx`. No backups UI, no system health, no granular roles. |

## 4. Reusable existing functionality

- **Design system** `src/ui/*` (buttons, fields, dialogs, tables, status pills, skeletons, empty/error states, toasts).
- **Auth/guard** `src/context/AuthContext.jsx`, `AdminShell.jsx` (`RequireAdmin`, `AdminLayout`, `MorePage`).
- **Store API client** `src/services/storeApi.js` + `apiPath.js` (bearer token, normalized base URL, error objects).
- **Catalogue publishing** `src/services/catalogDirty.js` (durable dirty flag + debounced publish) and `catalog.js`.
- **Domain logic** `productLogic.js`, `orderLogic.js`, `orderView.js`, `orderLabels.js`, `customerLogic.js`,
  `couponLogic.js`, `reportLogic.js` are pure and unit-tested.
- **Server primitives** `server/_core/authz.js`, `orderCore.js`, `catalogCore.js`, `homeAdminCore.js`,
  `documentPath.js`, `githubStore.js`, `csv.js`, `cors.js`, `cronAuth.js`.
- **Navigation contract** `src/config/nav.js` drives both sidebar and routes (`App.jsx`), preventing nav/route drift.

## 5. Missing functionality (verified absences)

1. Payment state actions and refunds in Orders (server supports `paymentStatus`; UI never sends it).
2. Per-item return decisions (server supports `restockItems`; `cancelOrder('returned')` sends every line as restock).
3. Internal order notes (server accepts `note`; no UI field).
4. Customer detail page / order history per customer.
5. Granular roles and permissions (only the binary `admin` claim).
6. Backups / restore management in the panel (the Store has a GitHub Actions backup only).
7. CSV export for products/customers/orders (only reports CSV and packing slip PDF).
8. Bulk operations (orders, stock, products).
9. Security headers / CSP on the admin deployment.
10. CI for the admin app.
11. Global error boundary.
12. No customer-facing return-request or review data exists in the Store either, so admin moderation screens have no data source.

## 6. Security and data integrity findings

### Confirmed, by severity
| # | Severity | Finding | Evidence |
|---|---|---|---|
| S1 | **P0** | Rules deployment is contradictory/unverified. The repo's active rules file says it is "NOT SAFE TO DEPLOY YET"; the admin README says rules are managed in the console. If the deployed rules differ from the repo, every authorization assumption is unproven. | `E:\ProActive_Store\firestore.rules:1-22`, `E:\ProActive_Admin\README.md:58-59` |
| S2 | **P0** | Images upload through an **unsigned Cloudinary preset** with the cloud name hardcoded in the client; the server already exposes a signed upload route that the panel never calls. Anyone can upload to that preset and consume the store's Cloudinary quota. | `src/services/cloudinary.js:1-3`, `server/admin/cloudinary/sign.js` (unused by admin) |
| S3 | **P0** | Two order-mutation implementations. When `VITE_STORE_API_BASE` is unset the browser transaction writes orders/stock but cannot write `stock_movements`, `admin_logs` or the notification outbox; product denormalisation is repaired outside the transaction. This can silently diverge from the server path. | `src/services/orders.js:27-74,78-175` |
| S4 | **P1** | Client-side admin writes (products, coupons, categories, settings, size guides, blocklist, staff claims) write no `admin_logs`; the audit trail only covers server routes. | `grep admin_logs` → only `src/services/ops.js` reads it |
| S5 | **P1** | Phone-hash normalisation mismatch: the server hashes `phone:<normalizePhone(x)>` (strips spaces/dashes/parens, folds Arabic-Indic digits); the panel only trims. A formatted or Arabic-digit phone produces a different blocklist key, so the block silently has no effect. | `server/_core/orderCore.js:113-132` vs `src/services/customers.js:24-28` |
| S6 | P1 | Firebase web config is hardcoded as a fallback in source; public client values, but it makes accidental cross-project deploys easy. | `src/services/firebase.js:43-50` |
| S7 | P1 | No security headers (CSP, HSTS, frame-ancestors, nosniff) on the admin deployment. | `E:\ProActive_Admin\vercel.json` |
| S8 | P2 | `egp_coupons` allows unauthenticated `get` by exact code with no rate limit → coupon-code enumeration. | `firestore.rules:60-62` |
| S9 | P2 | `products_egp` is publicly readable regardless of `status`, so drafts/archived items and prices are exposed even though the storefront filters them. | `firestore.rules:48-54` |
| S10 | P2 | `egp_settings/*` is publicly readable, including `rateLimits`, `highValueThreshold`, `ordersOpen` operational config. | `firestore.rules:40` |
| S11 | P2 | Staff claim changes are unaudited and any admin can grant admin to any account (self-revoke is the only guard). | `server/admin/users.js:60-91` |
| S12 | P2 | No global error boundary: a render error blanks the whole panel. | no `ErrorBoundary` under `src/` |

### Data-integrity notes
- Catalogue writes from the panel set the dirty flag in the same batch (`catalogDirty.js`), which is good; coupon
  writes deliberately do not (they are not in the snapshot).
- Order fallback restocking does not update `updatedAt` before recomputing denormalised fields, unlike the server route.
- `stats_daily` is only as complete as the nightly rollup; "today" is computed client-side in the overview.

## 7. Architectural risks and duplication

1. **Dual write paths** (S3): server route vs browser transaction for order status/stock; kept in sync by comments, not tests.
2. **N+1 reads**: the shell badge, overview and low-stock pages read every product then every variant on each load
   (`AdminShell.jsx:32-45`, `OverviewPage.jsx:46-81`, `LowStockPage.jsx:41-86`). Costly on the Spark plan.
3. **Unbounded scans**: orders, customers and products are fetched whole and filtered in memory
   (`services/orders.js:181-208`, `CustomersPage.jsx:55-75`, `ProductsPage.jsx:84-100`). No server-side pagination.
4. **Moving target**: uncommitted concurrent edits during the audit; no CI to catch regressions.
5. **Single role** limits safe delegation; any admin can change settings, stock and other admins' claims.
6. **Concurrent uncommitted work**: the tree changed during the audit (`HomepagePage.jsx`, `homepageAdmin.test.js` added), so some findings may already be in flight.

Notable non-risks / patterns worth keeping: coupon semantics are shared with the Store (`type` vs legacy
`amount`) and normalised in one place (`couponLogic.js`); `src/config/nav.js` drives both routes and sidebar;
`catalogDirty.js` sets the dirty flag in the same batch as the data. No duplication was found between the
`ops` and `operations` pages (one is logs, one is settings).

## 8. Recommended implementation order (summary)

- **P0**: verify and pin rules; signed Cloudinary uploads; make the Store API mandatory for order/stock mutations
  (or harden the fallback); security headers; phone-hash parity; admin CI; error boundary.
- **P1**: payment/refund actions, per-item returns, order notes; roles/permissions; audit coverage; customer detail;
  backups UI; reports depth.
- **P2**: homepage editor verification/tests, bulk operations, exports, analytics, performance (collection-group
  indexes, pagination).
- **P3**: offline mode, advanced merchandising, multi-store, review moderation (depends on new Store features).

Full milestones, acceptance criteria and testing requirements are in `docs/ADMIN_IMPLEMENTATION_ROADMAP.md`.
