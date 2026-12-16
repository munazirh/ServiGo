# ServiGo Brand Logo & Identity Implementation Plan

## Step 1 — Branding Audit & Replacement Inventory

All existing places where branding, favicons, titles, or placeholder `"S"` badges appear across the repository:

### 1. HTML Entry, Manifest & Hosting
- `frontend/index.html` — Currently uses legacy `/favicon.png`, `/logo192.png`, title `ServiGo · Appliance Care & Operations Portal`, description mentioning "Operations Portal & Customer Care", and lacks `favicon.svg`, `favicon.ico`, explicit PNG icon links, Open Graph (`og:*`) metadata, Twitter Card tags, and `?v=2` cache-busting query strings.
- `frontend/public/index.html` — Stale Create-React-App HTML template referencing `%PUBLIC_URL%/favicon.ico` and `#000000` theme color (unused by Vite; dead legacy artifact).
- `frontend/public/manifest.json` — Currently titled `ServiGo · Appliance Care & Admin Portal` with `"start_url": "/#/admin/dashboard"`; references legacy `favicon.ico`, `logo192.png`, `logo512.png`.
- `frontend/public/favicon.ico`, `frontend/public/favicon.png`, `frontend/public/logo192.png`, `frontend/public/logo512.png` — Legacy default raster icon set to be replaced with generated vector + optimized PNG/ICO icon assets and removed once verified unused.
- `frontend/vercel.json` — Uses `{ "handle": "filesystem" }` before SPA fallback so `/favicon.*`, `/manifest.json`, `/og-image.png`, and PWA PNGs are served statically; cache headers to be documented in `docs/deploy/frontend-hosting.md`.

### 2. In-App Logo & Brand Mark Locations (`"S"` Badges & Brand Headers)
- `frontend/src/portals/customer/CustomerPortal.tsx` (`<span className="cust-brand-mark">S</span>` in topbar alongside `ServiGo` + `Repair. Track. Relax.`).
- `frontend/src/portals/customer/CustomerHome.tsx` (footer `.cust-footer` — candidate for compact brand mark/lockup alongside copyright & support info).
- `frontend/src/components/LoginPanel.tsx`:
  - Desktop visual side panel (`div.login-logo > span` `"S"` on `#073d35` dark visual surface).
  - Mobile header (`div.mobile-login-logo > span` `"S"` on `#f8fbf9` light surface).
- `frontend/src/admin/components/AdminShell.tsx` (shared by **Admin** and **Support** portals):
  - Desktop collapsible sidebar header (`span.adm-brand-mark` `"S"`, 248px expanded / 72px collapsed icon rail).
  - Mobile navigation slide-over drawer header (`span.adm-brand-mark` `"S"`).
- `frontend/src/portals/technician/TechnicianPortalEntry.tsx` (`<span className="tech-brand-mark">S</span>` in topbar next to technician name & city; profile initials avatar stays user initials).
- `frontend/src/portals/public/PublicPayLinkView.tsx` (`.sg-paylink-brand` checkout header — add compact `BrandLogo` alongside verified badge).
- `frontend/src/components/loading/GearLoader.tsx` (`variant="page"` / `AppBootLoader` — retains animated forest+lime gear loader and integrates brand wordmark harmoniously).
- `frontend/src/shared/components/PortalErrorBoundary.tsx` & `frontend/src/admin/components/ErrorBoundary.tsx` (full-portal and section error fallbacks — add `BrandLogo` header/mark above error alert icon without layout shift).

### 3. Browser Tab Title (`document.title`)
- `frontend/src/shared/socket/SocketProvider.tsx` — Currently overrides `document.title` globally to `"ServiGo — Home Appliance Repair & Services"` or `"(${unreadCount}) ServiGo"`. Must move title management cleanly to a reusable `useDocumentTitle` hook driven by portal entry points (`CustomerPortal`, `AdminPortalEntry`, `SupportPortalEntry`, `TechnicianPortalEntry`, `PublicPayLinkView`) while preserving unread notification counts cleanly.

### 4. Backend Email Templates
- `backend/services/mailer.js`:
  - `buildOtpTemplate` (email verification & password reset OTP)
  - `buildSecurityNoticeTemplate` (email verified / password changed notice)
  - `sendPaymentReceiptEmail` (confirmed payment receipt)
- `backend/utils/email.js`:
  - `getBookingConfirmationEmail`
  - `getTechnicianAssignedEmail`
  - `getBookingCompletedEmail`
  - `getBookingCancelledEmail`
  All HTML email templates will embed the hosted logo PNG via absolute `FRONTEND_URL` (e.g. `${frontendUrl}/android-chrome-192x192.png`) with `alt="ServiGo"` while keeping plain-text templates intact.

### 5. Documentation & Guides
- `README.md` — Centered header currently uses `# ⚡ ServiGo`; update with brand horizontal logo asset.
- `docs/architecture/frontend.md`, `docs/architecture/backend.md`, `docs/deploy/frontend-hosting.md` — Add clean branding header / static cache rules; add `design-assets/logo/BRAND-GUIDE.md` and `design-assets/logo/REPORT.md`.

---
*Step 2 (Concept design, rubric evaluation, and selection) follows below once concepts are drafted.*


---

## Step 2 — Concept Evaluation & Selection (`design-assets/logo/concepts.html`)

| Criterion | Concept A: S-Gear | Concept B: Go Arrow Gear | Concept C: Home + Wrench |
| :--- | :--- | :--- | :--- |
| **16×16 Legibility** | Bold 8-tooth silhouette + thick centered `S` remain sharp at 16px | High legibility arrow inside ring | Good at ≥32px; wrench jaw notch tightens slightly at 16px |
| **Brand Distinctness** | Proprietary `S`-inside-gear monogram unique to ServiGo | Reads slightly like a generic "settings / update" badge | Common handyman house-wrench motif |
| **One-Color / Print** | Clean flat filled contours (`evenodd`); uniform embroidery/decal ready | Flat filled contours; print ready | Flat filled contours; print ready |
| **GearLoader Harmony** | Matches the app's existing 8-tooth `#073d35` + `#d9f14d` orbital gear loader directly | Matches gear silhouette, drops "S" continuity | Diverges completely from loader visual language |
| **Cultural / Signboard Fit** | Warm geometric `S` + approachable rounded teeth scale cleanly to shops/vans | Technical/software feel | Recognizable repair cue, less distinctive |

### Selected Concept: **Concept A — "S-Gear"**
- **Reason**: Concept A unifies the app's existing 8-tooth forest-green gear loader (`GearLoader`) with a custom architectural **S** monogram and kinetic `#d9f14d` lime arc. It preserves continuity with the `"S"` mark users already recognize, compresses cleanly to a crisp `< 2 KB` vector favicon, and aligns optically with Bricolage Grotesque Bold wordmarks across light, dark, and brand-green backgrounds.
- **Alternatives**: Concept B (`concept-b-*.svg`) and Concept C (`concept-c-*.svg`) are preserved in `design-assets/logo/alternatives/` for seamless future swaps.
