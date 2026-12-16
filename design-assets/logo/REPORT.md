# ServiGo Brand Logo & Identity Implementation Report

## 1. Chosen Concept & Rationale

**Selected Concept**: **Concept A — "S-Gear"**

- **Symbol Geometry**: Precision 8-tooth rounded gear (`#073d35` Forest) framing a balanced architectural **S** monogram (`evenodd` ring + positive `S` cutout contour) with a kinetic `#d9f14d` Lime orbital arc on the upper-right shoulder.
- **Wordmark**: `"ServiGo"` converted to pure vector paths from **Bricolage Grotesque Bold**, with tight optical kerning (`"Servi"` in `#073d35`, `"Go"` in `#0a6c5b` on light surfaces; `#ffffff` + `#d9f14d` on dark surfaces). Zero local or external font installation is required by browsers, `@resvg/resvg-js`, or print vendors.
- **Why Concept A Won Over Alternatives**:
  1. **Loader Continuity**: Mirrors the app's existing 8-tooth `#073d35` + `#d9f14d` orbital `GearLoader`, creating a unified brand system from boot splash to navigation rail.
  2. **16×16 Tab Legibility**: Sturdy 8-tooth silhouette and thick centered `S` curves remain readable even at `16 × 16 px` browser favicon scale; wrapped on a `#073d35` rounded square in `favicon.svg` (`1,823 B`) so it pops cleanly in both light and dark OS/browser chrome.
  3. **Signboard & Uniform Readiness**: Zero gradients, flat fills, bold stroke weights (`>= 3px` on 64×64 grid) translate directly to 1-color embroidery, vinyl stickers, and shop fascia boards.

---

## 2. Alternatives Preserved (`design-assets/logo/alternatives/`)

Two alternative vector concepts are preserved at parity (symbol, horizontal lockup, stacked lockup):

- **Concept B — "Go Arrow Gear"** (`concept-b-symbol.svg`, `concept-b-horizontal.svg`, `concept-b-stacked.svg`): 8-tooth gear enclosing a kinetic up-right arrow emblem inside a dark medallion.
- **Concept C — "Home + Wrench"** (`concept-c-symbol.svg`, `concept-c-horizontal.svg`, `concept-c-stacked.svg`): Architectural gable house with an internal `evenodd` negative-space wrench contour and `#d9f14d` roof beacon dot.

### How to Swap Concepts Later
1. Replace `servigo-symbol*.svg`, `servigo-logo-horizontal*.svg`, and `servigo-logo-stacked*.svg` in `design-assets/logo/` with the desired alternative vector paths (adding `-white`, `-mono-dark`, and `-mono` fills as documented in `BRAND-GUIDE.md`).
2. Update the vector `<path>` constants (`GEAR_PATH`, `S_PATH`, `LIME_ARC_PATH`) in `frontend/src/components/BrandLogo.tsx`.
3. Re-run `node scripts/generate-brand-assets.mjs` to regenerate `frontend/public/` PNGs, `.ico`, and `og-image.png`.

---

## 3. All Files Added, Changed, and Removed

### Brand Source Assets & Tooling
- **Added**: `design-assets/logo/PLAN.md`, `BRAND-GUIDE.md`, `REPORT.md`, `concepts.html`
- **Added**: `design-assets/logo/servigo-symbol{,-white,-mono-dark,-mono}.svg`
- **Added**: `design-assets/logo/servigo-logo-horizontal{,-white,-mono-dark,-mono}.svg`
- **Added**: `design-assets/logo/servigo-logo-stacked{,-white,-mono-dark,-mono}.svg`
- **Added**: `design-assets/logo/favicon.svg` (`1,823 B`), `safari-pinned-tab.svg` (`1,536 B`), `og-image.svg`
- **Added**: `design-assets/logo/alternatives/concept-{b,c}-{symbol,horizontal,stacked}.svg`
- **Added**: `design-assets/logo/preview/{tab-and-scales-mockup,guest-customer-1440,customer-header-360,login-modal-1440,admin-shell-1440,technician-header-360,boot-loader-1440}.png`
- **Added**: `scripts/generate-brand-assets.mjs` (deterministic `@resvg/resvg-js` + `sharp` + `png-to-ico` pipeline)
- **Changed**: `frontend/package.json`, `package-lock.json` (added `@resvg/resvg-js`, `sharp`, `png-to-ico` devDependencies)

### Web Icons, Manifest, Metadata & Hosting
- **Added/Updated**: `frontend/public/favicon.svg`, `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `android-chrome-192x192.png`, `android-chrome-512x512.png`, `maskable-512x512.png`, `safari-pinned-tab.svg`, `og-image.png`, `manifest.json`
- **Removed (dead legacy icons/CRA html)**: `frontend/public/favicon.png`, `frontend/public/logo192.png`, `frontend/public/logo512.png`, `frontend/public/index.html`
- **Changed**: `frontend/index.html`, `frontend/vite.config.ts`, `frontend/vercel.json`

### In-App Brand UI, Titles, Emails & Docs
- **Added**: `frontend/src/components/BrandLogo.tsx`, `frontend/src/shared/hooks/useDocumentTitle.ts`
- **Changed**: `frontend/src/shared/socket/SocketProvider.tsx` (removed global `document.title` override)
- **Changed**: `frontend/src/portals/customer/CustomerPortal.tsx`, `CustomerHome.tsx`, `frontend/src/components/LoginPanel.tsx`, `frontend/src/admin/components/AdminShell.tsx`, `frontend/src/portals/admin/AdminPortalEntry.tsx`, `frontend/src/portals/support/SupportPortalEntry.tsx`, `frontend/src/portals/technician/TechnicianPortalEntry.tsx`, `frontend/src/portals/public/PublicPayLinkView.tsx`, `frontend/src/components/loading/GearLoader.tsx`, `frontend/src/shared/components/PortalErrorBoundary.tsx`, `frontend/src/admin/components/ErrorBoundary.tsx`
- **Changed**: `frontend/src/index.css`, `frontend/src/styles/customer.css`, `frontend/src/styles/admin.css`, `frontend/src/styles/technician.css`, `frontend/src/components/loading/loading.css`
- **Changed**: `backend/services/mailer.js` (OTP, Security Notice, Payment Receipt HTML headers), `backend/utils/email.js` (Booking Confirmation, Technician Assigned, Completed, Cancelled HTML headers)
- **Changed**: `README.md`, `docs/architecture/backend.md`, `docs/architecture/frontend.md`, `docs/deploy/frontend-hosting.md`

---

## 4. Where Branding Now Appears

- **Browser Tab & OS Launchers**: Multi-size `favicon.ico` (16/32/48), `favicon.svg?v=2`, PNG 16/32, Safari pinned tab SVG, Apple Touch `180×180`, Android Chrome `192/512`, Maskable `512×512`.
- **Dynamic Per-Portal Tab Titles**:
  - Guest / SEO entry: `ServiGo | Doorstep appliance repair in Godda`
  - Customer portal: `ServiGo` (with `(N)` unread notification count when > 0)
  - Admin portal: `Admin · ServiGo` (with unread count when > 0)
  - Support desk portal: `Support · ServiGo` (with unread count when > 0)
  - Technician portal: `Technician · ServiGo` (with unread count when > 0)
  - Public Pay Link: `Pay · ServiGo`
- **In-App Components**: Customer topbar & footer, Login modal (dark visual side & light mobile top), Admin/Support sidebar (expanded & 72px rail) and mobile drawer, Technician topbar, Public Pay Link header, `GearLoader` full-page boot card (outlined Bricolage wordmark under the rotating 8-tooth gear), and `PortalErrorBoundary` / `AdminErrorCard` fallbacks.
- **Transactional Emails**: All 7 HTML email templates render `${FRONTEND_URL}/android-chrome-192x192.png?v=2` (`alt="ServiGo"`) with plain-text fallback bodies preserved.

---

## 5. Verification Results (Local)

- `npm run typecheck`: **PASS** (`tsc --noEmit` exit `0`).
- `npm run lint`: **PASS** (`0` errors on frontend and backend; 15 pre-existing frontend warnings + 11 pre-existing backend warnings).
- `npm run check:contracts`: **PASS** (`96` frontend calls matched against `121` backend routes).
- `npm run build --workspace=frontend`: **PASS** (Vite built in `5.92s`; `useDocumentTitle` + `BrandLogo` shared chunk is `3.58 kB` raw / `1.50 kB` gzip).
  - *Note on root `npm run check:bundle`*: Pre-existing `dev` features (Leaflet `LocationMapModal` + `BookingPaymentLedgerCard` + `PaymentsScreen`) had already pushed all 4 portal bundles above the legacy `baseline` numbers (`customer: 294431` vs `91000`, `technician: 72402` vs `48089`, `support: 363017` vs `310000`, `admin: 974170` vs `920000`) prior to these branding edits. Left untouched as outside logo scope.
- `npm test` (Backend Vitest against local `127.0.0.1:27017/servigo_test`): **PASS** (`7/7` test files, `48/48` tests passed).
- **Email template verification**: `7/7` HTML templates verified to contain `https://servigo.me/android-chrome-192x192.png?v=2` and `alt="ServiGo"`.
- **Playwright Live Preview Verification** (`vite preview` at `http://127.0.0.1:4179`):
  - **11/11 static assets** (`/favicon.svg?v=2`, `/favicon.ico?v=2`, PNGs, `/manifest.json?v=2`, `/og-image.png?v=2`) returned `200` with matching MIME types; `manifest.json` validated.
  - **All 5 viewports** (`360`, `390`, `768`, `1024`, `1440`) across **all 4 portals** passed with `0` horizontal overflow, verified `BrandLogo` visibility, and exact per-portal `document.title` checks.
  - **Playwright specs** (`tests/ci-smoke.spec.ts` + `tests/payments.spec.ts --project=guest`): `6/6` passed (`13.8s`).
- **PWA & SEO check (`build/`)**: `title` (`44` chars < `60`), `description` (`148` chars < `160`), `theme-color`, `og:*`, `twitter:card`, `favicon.svg` (`1,823 B` < `2 KB`), all manifest icons verified present.
- **Uncommitted changes check**: Zero unrelated uncommitted changes; `frontend/.env.example` documentation note remained untracked because `frontend/.env*` is gitignored.

---

## 6. Commits (`dev`)

- `28ea410` — `brand: add ServiGo logo assets`
- `3d40eb1` — `brand: favicon, manifest and meta tags`
- `c1ba271` — `brand: BrandLogo component in portals`
- Final commit — `brand: docs and brand guide` (includes `README.md`, `docs/`, `design-assets/logo/PLAN.md`, `BRAND-GUIDE.md`, `REPORT.md`)

---

## 7. Owner Action Checklist

1. **Trademark & Name Check**: Run a public trademark search on India's IP portal (`tmrsearch.ipindia.gov.in` / `ipindia.gov.in`, especially Nice Class 37 for appliance repair and Class 35/42 for marketplace/app) and consider filing for **"ServiGo"** + the S-Gear mark before scaling paid marketing.
2. **Confirm Public Domain & Support Contact**: Verify `VITE_SITE_URL` (`https://servigo.me`) and backend `FRONTEND_URL` (`https://servigo.me`) match the live custom domain so Open Graph images (`og:image`) and email header logos resolve reliably.
3. **Hard Refresh After Deploy**: Browsers aggressively cache favicons across sessions; perform a hard refresh (`Ctrl+F5` / `Cmd+Shift+R`) or clear icon cache after deploying to confirm the updated S-Gear tab icon renders immediately (`?v=2` query params also force cache busting for returning visitors).
4. **Printing, Signboards & Vehicle Decals**: Always share the **vector `.svg` files** inside `design-assets/logo/` (`servigo-logo-horizontal.svg` / `-white.svg` / `-mono-dark.svg`) with printers, flex/acrylic signboard shops, uniform embroiderers, and sticker cutters — never send raster screenshots.
