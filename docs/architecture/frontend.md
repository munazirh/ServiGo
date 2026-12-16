<p><img src="../../design-assets/logo/servigo-logo-horizontal.svg" alt="ServiGo" height="36" /></p>

# ServiGo Design System & Frontend Architecture

This document provides the complete technical and visual specification of the ServiGo frontend (`ServiGo-main/frontend`), covering design tokens, typography, CSS layering, role-isolated portal routing, shared UI/form/loading primitives, Cloudinary media handling, real-time Socket.IO integration, and the Admin + Customer UI/UX design systems.

---

## 1. Visual Identity & Design Tokens (`styles/tokens.css`)

ServiGo uses a **single neutral slate-emerald scale + one Forest Emerald & Lime accent system**, with semantic status tones shared across all four portals (`customer`, `technician`, `support`, `admin`).

### Color Tokens

| Category | CSS Variable | Hex / Value | Usage |
| :--- | :--- | :--- | :--- |
| **Canvases & Surfaces** | `--canvas` | `#f7faf8` | Main app background canvas |
| | `--surface` | `#ffffff` | Cards, drawers, sidebars, inputs, modals |
| | `--surface-subtle` | `#f1f5f3` | Hover surfaces, muted pills, secondary rows |
| **Borders & Dividers** | `--line` / `--border` | `#e7ecea` | Hairlines, table dividers, card borders |
| | `--border-strong` | `#cbd5d0` | Hover & interactive control borders |
| **Ink & Slate Scale** | `--ink` / `--slate-900` | `#13231f` | Headings, primary copy, dark text |
| | `--muted` | `#596a64` | Descriptions, subtitles, table captions |
| | `--slate-50` … `--slate-800` | `#f8faf9` … `#1e2926` | Neutral grayscale steps for borders, empty tracks, icons |
| **Brand Accent (Forest & Lime)** | `--brand` / `--accent` | `#0a6c5b` | Primary brand teal-green, links, focus borders, chart lines |
| | `--brand-dark` / `--accent-strong` | `#073d35` | Hero cards, primary buttons, brand mark, dark CTAs |
| | `--soft-green` / `--accent-soft` | `#e8f5ef` | Active nav pills, trust icons, badge highlights |
| | `--lime` | `#d9f14d` | High-contrast hero CTA, S-mark, active chart series |
| | `--orange` | `#ee7b42` | Warnings, alert indicators, cancelled slices |

### Semantic Status Tokens
- **Success**: `#0f6d4e` text on `#e8f5ef` background, `#b7dfd0` border
- **Assigned (`assigned`)**: `#0e7490` text on `#ecfeff` background, `#a5f3fc` border
- **Warning (`pending`)**: `#92400e` text on `#fef3c7` background, `#fde68a` border
- **Danger (`cancelled`)**: `#b42318` text on `#fef2f2` background, `#fecaca` border
- **Info**: `#0e7490` text on `#ecfeff` background, `#a5f3fc` border
- **Dark Mode Override**: Tokens scoped under `:root[data-theme="dark"]` (`--canvas: #0c1714`, `--surface: #13221e`, `--ink: #ecf5f1`).

---

## 2. Typography & Numeric System

Fonts are preconnected and loaded via Google Fonts in `frontend/index.html` (`display=swap`, Latin weights only):

1. **Display (`--font-display`)**: `"Bricolage Grotesque"` (`600`, `700`)
   - Used for page titles, section headers, hero headlines, and primary KPI figures.
2. **UI & Body (`--font-sans`)**: `"Inter"` (`400`, `500`, `600`)
   - Default across inputs, selects, buttons, tables, drawer forms, and copy (`font: inherit` enforced on all form controls).
3. **Tabular Numeric (`--font-num`)**: `"Manrope", "Inter", system-ui, sans-serif` (`500`, `600`, `700`)
   - Replaces `DM Mono` globally for KPI values, currency amounts (`₹`), counts, chart tick labels/tooltips, booking IDs, ticket refs, phone numbers, dates/times, and percentages.
   - Always paired with `font-variant-numeric: tabular-nums lining-nums` / `.tnum` / `.cust-tnum` so columns align cleanly without layout jitter, with `Inter` fallback ensuring the `₹` rupee glyph renders uniformly at every weight.

### Type & Spacing Scales
- **Type Scale (`tokens.css`)**: `12px` (`--fs-12` strict legibility floor) / `13px` / `14px` (mobile body floor) / `16px` (mobile input zoom-prevention floor) / `20px` / `24px` / `32px` / `48px`.
- **Money Formatting (`admin/utils/format.ts` & `shared/utils/media.ts`)**: `en-IN` locale (`formatINR`, e.g., `₹1,24,500`; `formatCompact`, e.g., `₹1.2L`, `₹3.4Cr`, with exact value in hover tooltips).
- **Spacing Scale**: 4/8px grid (`4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`).
- **Radii**: `8px` (`sm`), `12px` (`md`), `16px` (`lg`), `22px` (`xl`), `9999px` (`full`).
- **Elevation**: Four subtle forest-tinted shadow levels (`--shadow-xs` to `--shadow-lg`) + `--focus-ring: 0 0 0 3px rgba(10, 108, 91, 0.22)`.
- **Motion Rules**: `150ms–200ms cubic-bezier(0.2, 0.8, 0.2, 1)` animating `transform`, `opacity`, and subtle color transitions; all continuous animations respect `@media (prefers-reduced-motion: reduce)`.
- **Zero `!important` & Zero Inline Style Objects**: All styles are strictly tokenized CSS classes.

---

## 3. CSS Layering & Stylesheet Isolation

Global entry CSS is loaded in deterministic order inside `frontend/src/main.tsx`:
1. `styles/tokens.css` — Core CSS custom properties
2. `index.css` — Tailwind v4 import (`@import "tailwindcss";`) + base resets + legacy shell styles (Technician/Support)
3. `styles/ui.css` — Shared primitives (`.ui-btn`, `.ui-card`, `.ui-page-header`, tables, inputs, dialogs)
4. `components/loading/loading.css` — `GearLoader`, `.sg-boot-overlay`, `.sg-boot-mark`, `.sg-top-progress`, shimmer skeletons
5. `styles/customer.css` — Consumer-grade Customer Portal stylesheet
6. `styles/admin.css` — **Code-split & isolated** inside `portals/admin/AdminPortalEntry.tsx` so non-admin users never download or execute admin layout CSS.

---

## 4. Role-Based Portal Architecture & Routing

### Portal Flow Diagram

```mermaid
flowchart TB
    Boot["App.tsx\n(Session Bootstrap + Server /api/customer/me Reconciliation)"]
    Socket["SocketProvider\n(JWT Handshake + Live Status + Force-Logout)"]
    GuestOrCust["CustomerPortal\n(portals/customer — Lazy Loaded)"]
    Tech["TechnicianPortalEntry\n(portals/technician — Lazy Loaded)"]
    Support["SupportPortalEntry\n(portals/support — Lazy Loaded)"]
    Admin["AdminPortalEntry + AdminWorkspace\n(portals/admin + admin/ — Lazy Loaded + admin.css)"]

    Boot --> Socket
    Socket -->|role = customer or guest| GuestOrCust
    Socket -->|role = technician| Tech
    Socket -->|role = support| Support
    Socket -->|role = admin| Admin
```

### Key Architectural Guarantees
1. **Bundle Isolation via `React.lazy`**: `App.tsx` lazy-loads `LoginPanel`, `CustomerPortal`, `TechnicianPortalEntry`, `SupportPortalEntry`, and `AdminPortalEntry`. A customer never downloads admin charts, TanStack tables, or admin CSS.
2. **Server-Verified Role Guard**: On startup, `App.tsx` calls `GET /api/customer/me` (`fetchCurrentUser()`). Even if `localStorage` is manually modified, the server-returned role overwrites local session state and redirects the URL hash (`#/customer/home`, `#/technician/overview`, `#/support/overview`, `#/admin/dashboard`).
3. **Scoped Hash Routing (`shared/hooks/useHashRoute.ts` & `admin/hooks/useAdminNavigation.ts`)**:
   - Format: `#/<portal>/<screen>/<id>?<filters>` (supports browser Back/Forward, refresh, and notification deep links without requiring a heavy external router library).
   - Cross-role hash spoofing is blocked: hashes starting with `#/admin/...` while signed in as a customer are automatically reset to `#/customer/home`.
4. **Preserved Guest Intent**: Clicking **Book** as a guest opens `LoginPanel`; once signed in as a customer, `CustomerBookingWizard` opens immediately with the selected service/category.
5. **Per-Portal Resilience (`shared/components/PortalErrorBoundary.tsx`)**: Wraps every portal root so runtime exceptions show a calm reset UI instead of a blank page.

---

## 5. Two Distinct Portal Personalities

ServiGo intentionally separates **Consumer Experience** from **Operations Management**:

| Dimension | Customer Portal (`portals/customer/`) | Admin Portal (`admin/` + `portals/admin/`) |
| :--- | :--- | :--- |
| **Visual Tone** | Warm, consumer-grade, imagery-led, rounded (`16px–24px`), generous whitespace | Calm, high-density operational workspace |
| **Layout Shell** | Centered `1200px` top bar (Desktop) + 5-slot Bottom Nav with center `+ Book` button (Mobile) | Sticky collapsible `248px`/`72px` grouped Sidebar + `64px` Topbar with Breadcrumb, `Ctrl+K` Palette & Date Range |
| **Mobile UX** | Sticky Book CTAs, native inputs, swipeable carousels, expandable booking cards | Slim mobile header + slide-over nav drawer + 4-tab bottom bar (`Dashboard`, `Bookings`, `Reports`, `More` sheet) + card views |
| **Primary Screens** | **Home** (search + brand marquee + offers + popular + FAQs), **Service Catalog & Detail**, **4-Step Booking Wizard**, **My Bookings** (live tracker, rate/review, cancel), **Support**, **Account**, **Notifications Panel** | **Dashboard** (hero pulse chart + KPI sparklines + funnel + heatmap + ops workload), **Bookings** (Table / Kanban / Calendar + Detail Drawer), **Phone Booking**, **Services & Products** (grid/table + ImageUploader drawer), **Technicians** (verification wizard + docs drawer), **Customers 360 & Staff**, **Split-Inbox Tickets**, **Deep Reports + CSV**, **Account** |

### Technician & Support Portals
- **Technician (`portals/technician/TechnicianPortalEntry.tsx`)**: Wraps `StaffLegacyShell` (`#/technician/{overview,jobs,earnings,profile}`) with live active job badge, one-tap accept/reject/complete job cards, skills editor, and weekly availability toggles.
- **Support (`portals/support/SupportPortalEntry.tsx`)**: Shares `StaffLegacyShell` and `WorkspaceModules` (`#/support/{overview,tools,profile}`) for caller desk booking, customer phone lookup, ticket resolution, and booking dispatch.

---

## 6. Shared UI Primitives, Form Controls & Accessibility

### Unified Control Scale (`admin/components/FormControls.tsx` & `components/ui/index.tsx`)
- **Heights**: `--control-h-compact` (`40px`, desktop toolbars), `--control-h` (`44px` standard touch target), `--control-h-mobile` (`52px` on mobile forms).
- **Strict Alignment Rules**: Zero padding-top/bottom magic hacks; `box-sizing: border-box`, `line-height: 1.25`, `font: inherit` (`Inter`), `opacity: 1` readable placeholders, `min-height: 44px` tap targets everywhere, and `16px` mobile inputs to prevent iOS Safari zoom.
- **Specialized Controls**:
  - `FormField`: Label + required marker + error alert icon + helper text.
  - `TextInput`, `NumberInput` (`₹` prefix + numeric `inputmode`), `TextareaInput`, `SelectInput` (custom SVG chevron with `appearance: none`).
  - `SearchField`: Left magnifier icon, debounced input (`300ms`), right clear (`×`) button.
  - `Combobox`: Keyboard-navigable searchable picker with empty state; automatically renders as a **full-height mobile bottom sheet** below `768px` (used for Technician Dispatch & Customer Picker).
  - `Drawer` & `ConfirmDialog`: Focus-trapped, `Esc`-dismissible slide-over drawers and destructive action confirmations.
  - `DataTable`: Horizontal-scroll container with sticky first column on small screens so `document.documentElement.scrollWidth <= clientWidth` across `360px`, `390px`, `412px`, `768px`, `1024px`, `1440px`, and `1920px`.

---

## 7. Signature Loading System, Charts & Media Pipeline

### Loading Hierarchy (`components/loading/`)
1. **Brand Gear Signature (`GearLoader.tsx`)**: Two interlocking procedural SVG gears — a 6-tooth Forest Emerald gear (`#0a6c5b` clockwise) and a 5-tooth Lime gear (`#d9f14d` counter-clockwise) — rendered in `sm` (`16px` inline button), `md` (`48px`), and `lg` (`96px` with soft radial lime glow). Replaces rotation with gentle pulse under `prefers-reduced-motion`.
2. **App Boot Overlay (`AppBootLoader`)**: Frosted translucent canvas (`rgba(247, 250, 248, 0.72)` + `backdrop-filter: blur(14px)`), crisp `38×38` `#073d35` `.sg-boot-mark` `S` badge with `#d9f14d` ink, `ServiGo` display wordmark, large interlocking gears, and clean `"Loading..."` label.
3. **Anti-Flicker Hook (`useDelayedLoading`)**: Suppresses overlays for fast requests `< 200ms`; once visible, holds for at least `400ms` to prevent visual flashing.
4. **Layout-Matched Skeletons (`Skeleton.tsx`)**: `DashboardSkeleton`, `TableSkeleton`, `CardsSkeleton`, `SplitInboxSkeleton`, `DrawerSkeleton` prevent layout shift on initial load, while `TopProgressBar` (lime animated bar) handles background refetches without blanking existing data.

### Data Visualization Standards (`admin/components/ChartCard.tsx` + Recharts 3)
- Charts use only theme colors (`#0a6c5b`, `#073d35`, `#d9f14d` current period, `#94a39e` / soft green comparison, `#ee7b42` cancelled/warning, `#0e7490` assigned).
- Every `ChartCard` includes skeleton loading state, empty state, interactive series legend, exact `en-IN` tooltips, **"View as table" accessibility toggle**, and **CSV export**.
- Admin data layer (`admin/services/adminApiClient.ts` + `@tanstack/react-query`): `staleTime: 30s`, `gcTime: 5m`, `keepPreviousData`, 15s request timeout + `AbortController`, exponential backoff with jitter on `GET` 5xx/network errors (max 2 retries, zero retries on `POST/PUT/PATCH/DELETE`), clean `401` logout, `429 Retry-After` messaging, and per-widget error boundaries (`SectionErrorBoundary` / `WidgetErrorBoundary`).

### Media & Image Upload Pipeline (`ImageUploader.tsx` + `shared/utils/media.ts`)
- **Client Pre-Processing (`ImageUploader.tsx`)**: Accepts drag-and-drop, clipboard paste, or mobile camera/gallery (`accept="image/*"`). Decodes with EXIF auto-orientation (`createImageBitmap`), provides an interactive **4:3 crop & zoom UI**, resizes longest side to `1600px`, compresses to `WebP`/`JPEG` (`~0.82` quality), enforces `5MB` limit, and streams with determinate XHR upload progress to `/api/admin/uploads/image` (Cloudinary or local `/uploads`).
- **Delivery Optimization (`imageUrl()` helper + `LazyImage`)**: Automatically injects `f_auto,q_auto,w_...,h_...,c_fill` transformations into Cloudinary URLs (`res.cloudinary.com`), renders inside fixed aspect-ratio containers with `loading="lazy"`, `decoding="async"`, and category-icon error fallbacks.

---

## 8. Real-Time State & UI Verification

- **Socket Integration (`shared/socket/SocketProvider.tsx`)**: Connects at root with the verified JWT, deduplicates incoming `notification:new` events, triggers live cache/data refresh on `booking:updated`, `booking:assigned`, `booking:unassigned`, `ticket:updated`, `provider:updated`, `user:updated`, optionally plays a subtle WebAudio chime, shows live connection indicator (`Live`), and executes immediate logout + cleanup on `session:force-logout`.
- **UI Automated Verification (`npm run test:ui` via Playwright)**: Tests viewports from `360px` to `1440px` across roles to enforce zero horizontal overflow, zero console errors, non-blank rendering, accessible control sizing, and visual snapshot stability.
