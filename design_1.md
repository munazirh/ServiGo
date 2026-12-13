# ServiGo Frontend — Complete Design, Role & UI Specification (`design_1.md`)

A comprehensive, pixel-accurate UI/UX and layout blueprint covering **every user role** (**Guest**, **Customer**, **Technician**, **Support**, **Admin**), **Customer 360**, **Email OTP Auth**, **Design Tokens**, **Control Widths/Heights**, **Responsive Breakpoints**, **Complete Placeholder Catalog**, and **Live UI Snapshots**.

> **Source of truth**: All tokens, widths, heights, breakpoints, and copy strings below match the live React + TypeScript + Vite codebase (`frontend/src/`). Zero `!important` declarations and zero inline layout hacks.

---

## 1. Visual Language, Design Tokens & Typography (`frontend/src/styles/tokens.css`)

### Color System

| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--brand` | `#0a6c5b` | Primary emerald accent, focus border, interactive brand links |
| `--brand-dark` | `#073d35` | Signature deep forest hero backgrounds, primary buttons, brand mark badge, dark card headers |
| `--lime` | `#d9f14d` | Primary highlight accent on dark forest surfaces, brand mark text, Performance Pulse active metric, mobile CTA highlight |
| `--soft-green` | `#e8f5ef` | Active sidebar/tab fill, location chip fill, soft highlights |
| `--canvas` | `#f7faf8` | Global app background canvas |
| `--surface` | `#ffffff` | Card, topbar, drawer, modal, and input surface |
| `--surface-subtle` | `#f1f5f3` | Table header background, tabs track, secondary hover fill |
| `--line` / `--border` | `#e7ecea` | Hairline dividers and default card borders |
| `--border-strong` | `#cbd5d0` | Input, select, combobox, and dashed state borders |
| `--ink` | `#13231f` | Primary high-contrast body & heading ink |
| `--muted` | `#596a64` | Secondary helper copy, muted labels, placeholders |
| `--orange` | `#ee7b42` | Notification counter dot, warning emphasis |
| **Neutral Slate Scale** | `#f8faf9` (`50`) → `#1e2926` (`800`) | Granular hover states, secondary chrome, muted table elements |
| **Semantic Status Pills** | Success `#0f6d4e` on `#e8f5ef` (`bd #b7dfd0`)<br>Assigned `#0e7490` on `#ecfeff` (`bd #a5f3fc`)<br>Warning `#92400e` on `#fef3c7` (`bd #fde68a`)<br>Danger `#b42318` on `#fef2f2` (`bd #fecaca`) | Status badges across Booking status, Payment status, Ticket priority, and Provider approval |

### Typography (3 Roles) & Scale

| Role | Font Family | CSS Variable | Settings & Usage |
| :--- | :--- | :--- | :--- |
| **Display** | `"Bricolage Grotesque"` | `--font-display` | Page titles (`h1`/`h2`), hero headings, big KPI figures |
| **UI / Body** | `"Inter"` | `--font-sans` | Tables, forms, buttons, nav items, labels, modal copy |
| **Numeric / Data** | `"Manrope", "Inter"` | `--font-num` | Money (`₹`), counts, dates, IDs, phones, table headers, chart tooltips (`font-variant-numeric: tabular-nums lining-nums`, `"tnum" 1, "lnum" 1`) |

- **Exact Type Scale**: `--fs-12` (`12px` min everywhere), `--fs-13` (`13px`), `--fs-14` (`14px`), `--fs-16` (`16px` mobile inputs), `--fs-20` (`20px`), `--fs-24` (`24px`), `--fs-32` (`32px`), `--fs-48` (`48px`).
- **Spacing Scale (`4/8px`)**: `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`.
- **Radii**: `8px` (`sm`), `12px` (`md`), `16px` (`lg`), `22px` (`xl`), `9999px` (`full`), `26px–28px` (Customer Hero).
- **Motion**: `150ms–200ms cubic-bezier(0.2, 0.8, 0.2, 1)`; `prefers-reduced-motion` disables drawer/gear animations.

---

## 2. Shared Form Controls, Select Widths & Layout Mechanics (`ui.css` & `admin.css`)

### Control Heights & Width Rules

| Control / Class | Width Rule | Height / Min-Height | Font Size (Mobile → Desktop) |
| :--- | :--- | :--- | :--- |
| `.adm-ctrl-input`, `.ui-input` | `100%` of parent grid track (`box-sizing: border-box`) | `--control-h`: `44px` (`sz-compact`: `40px`, `sz-lg`: `52px`) | `16px` (`<768px` prevents iOS zoom) → `14px` (`>=768px`) |
| `.adm-ctrl-select`, `.ui-select`, `.adm-select-btn` | `100%` of container (`padding: 0 36px 0 12px` for right chevron, ellipsis overflow) | `44px` (`compact`: `40px`, `lg`: `52px`) | `16px` → `14px` |
| **Admin Custom Select Menu** (`.adm-select-menu` inside `.adm-select-backdrop`) | **Mobile `<768px`**: `width: 100%` bottom sheet (`border-radius: 22px 22px 0 0`, `z-index: 80`).<br>**Desktop `>=768px`**: `min-width: max(100%, 190px)` floating popover (`z-index: 50`, right-aligned in topbar/queues/kanban) | Mobile `max-height: 76dvh`; Desktop `max-height: min(400px, 68dvh)` | `14px` items (`min-height: 44px` rows) |
| **Topbar Global Search Trigger** (`.adm-search-trigger`) | **Mobile `<768px`**: `44px × 44px` square icon button.<br>**Tablet/Desktop `>=768px`**: `width: 100%` inside `.adm-topbar-center` (`flex: 1 1 180px`, `min-width: 140px`, `max-width: 280px` at `>=1024px`) | `44px` (`--control-h`) | `13px` + `Ctrl K` badge shown `>=1120px` |
| **Topbar Date Range Select** (`.adm-date-controls .adm-ctrl-field`) | **Mobile `<768px`**: `flex: 1 1 auto` (`padding: 0 8px`).<br>**Desktop `>=768px`**: `min-width: 132px` | `44px` (`--control-h`) | `13px` mobile → `14px` desktop |
| **Topbar Compare Button** (`.adm-compare-btn`) | **Mobile `<768px`**: `44px × 44px` icon-only (`.adm-compare-label` hidden).<br>**Desktop `>=768px`**: auto width with label + icon | `44px` | `13px`–`14px` |
| **Topbar `+ New` Button** (`.adm-new-btn`) | **Mobile `<=430px`**: `min-width: 44px`, label hidden (`+` icon only).<br>**Above `430px`**: auto width with text | `44px` | `14px` |
| **Combobox** (`.adm-combo-trigger` / `.adm-combo-menu`) | `100%` trigger (`padding-right: 36px`); `<768px` opens full-width bottom sheet `max-height: 82dvh`; `>=768px` searchable floating dropdown | `44px` trigger (`44px` options) | `16px` → `14px` |
| **Ticket Inbox Filter Selects** (`.adm-inbox-selects`) | `grid-template-columns: repeat(2, minmax(0, 1fr))`, `gap: 8px` inside `360px` list pane | `40px` (`sz-compact`) | `14px` |
| **Inline Price Quick Edit** (`.adm-inline-edit input`) | `width: 84px` fixed numeric field inside catalog card | `min-height: 36px` | `14px` `.tnum` |
| **Catalog Active Switch** (`.adm-switch`) | `width: 52px` (`22px` knob moving `20px`) | `min-height: 44px` hit box (`28px` visual pill track) | N/A |
| **Textarea** (`.adm-ctrl-textarea`, `.ui-textarea`) | `100%`, `resize: vertical` | `min-height: 92px`, `padding: 10px 12px`, `line-height: 1.45` | `16px` → `14px` |
| **Booking / Auth Checkboxes** | `18px–20px` box inside `min-height: 44px` clickable label row | `>= 44px` row tap target | `14px` |

### Loading System (`components/loading/loading.css`)
- **`GearLoader`**: Two interlocking emerald (`#0a6c5b`) + lime (`#d9f14d`) gears rotating in opposite directions (`2.6s` CW / `1.95s` CCW), sizes `sm` (`16px` inline), `md` (`48px`), `lg` (`96px` with radial glow). Boot overlay (`z-index: 90`) uses translucent frosted glass (`rgba(247, 250, 248, 0.72)` + `backdrop-filter: blur(14px)`).
- **Refetch Feedback**: Top `3px` animated lime progress bar (`.sg-top-progress`, `z-index: 80`) + `#073d35` pill (`.sg-updating-pill`), while keeping stale data visible.
- **Skeletons**: Shimmer frames (`Hero 340px`, `KPI 132px`, `Panel 280px`, `Row 56px`).

---

## 3. Complete Placeholder Catalog (Word-for-Word Across All Screens)

### A. Guest & Auth / Email OTP Modal (`LoginPanel.tsx`)
| Mode / Screen | Field Label | Exact `placeholder` |
| :--- | :--- | :--- |
| **Sign In** | Email or mobile number | `name@example.com or 10-digit phone` |
| **Sign In** | Password | `Enter your password` |
| **Create Account** | Full name | `Your full name` |
| **Create Account** | Mobile number (`+91` prefix) | `10-digit mobile` |
| **Create Account** | Email address | `you@example.com` |
| **Create Account** | Password | `Min 8 characters` |
| **Create Account** | Confirm password | `Repeat password` |
| **Forgot Password (Step 1)** | Registered email | `you@example.com` |
| **Forgot Password (Step 2)** | 6-digit email OTP boxes | Auto-advancing 6 single-digit inputs (`inputMode="numeric"`, full 6-digit paste supported) |
| **Forgot Password (Step 3)** | New password / Confirm password | `Minimum 8 characters` / `Repeat new password` |

### B. Customer Portal (`frontend/src/portals/customer/`)
| Screen | Field / Purpose | Exact `placeholder` |
| :--- | :--- | :--- |
| **Home Top Search** (`CustomerHome.tsx`) | Animated rotating appliance search prompts (cycles every 3.2s) | 1. `Search 'Split AC foam-jet servicing'...'`<br>2. `Search 'Gas refill R32 / cooling check'...'`<br>3. `Search 'Front-load washing machine'...'`<br>4. `Search 'RO 5-stage filter change'...'`<br>5. `Search 'Geyser thermostat or install'...'` |
| **Home Brands Explorer** (`CustomerHome.tsx`) | Inline brand filter | `Type brand or appliance...` |
| **Services Catalog** (`CustomerServiceCatalog.tsx`) | Catalog search bar | `Filter services...` |
| **Booking Wizard — Step 1** (`CustomerBookingWizard.tsx`) | Problem / issue notes | `e.g., Split AC not cooling well, indoor water dripping...` |
| **Booking Wizard — Step 2** (`CustomerBookingWizard.tsx`) | Contact mobile | `9876543210` |
| **Booking Wizard — Step 2** (`CustomerBookingWizard.tsx`) | Address Line 1 | `House no, mohalla, road name` |
| **My Bookings — Cancel Confirm** (`CustomerBookings.tsx`) | Optional cancellation reason | `e.g., Rescheduling to another day` |
| **My Bookings — Rate & Review** (`CustomerBookings.tsx`) | Feedback textarea | `Share how the technician performed...` |
| **Support — Raise Ticket** (`CustomerSupport.tsx`) | Subject | `e.g., Technician ETA inquiry` |
| **Support — Raise Ticket** (`CustomerSupport.tsx`) | Issue details | `Include details so our support staff can resolve this quickly...` |
| **Support — FAQ Search** (`CustomerSupport.tsx`) | FAQ search bar | `Search warranty, billing, technician...` |

### C. Technician & Support Portals (`TechnicianViews.tsx` & `SupportAndAdminViews.tsx`)
| Screen | Field | Exact `placeholder` |
| :--- | :--- | :--- |
| **Technician Skills & Days** (`TechnicianViews.tsx`) | Comma-separated specialties | `e.g. AC Repair, Fridge, Geyser` |
| **Support Quick Customer Lookup** (`SupportAndAdminViews.tsx`) | Search caller phone / email | `Mobile or email` |
| **Support Caller Booking Desk** (`SupportAndAdminViews.tsx`) | Caller Phone / Name / Address | `10-digit phone` / `Caller name` / `Street, colony, city` |
| **Support Customer History** (`SupportAndAdminViews.tsx`) | Search input | `Enter customer mobile or email` |
| **Support Ticket Resolution** (`SupportAndAdminViews.tsx`) | Resolution note box | `Write resolution note...` |

### D. Admin Portal (`frontend/src/admin/`)
| Screen | Field | Exact `placeholder` |
| :--- | :--- | :--- |
| **Global Command Palette (`Ctrl/Cmd+K`)** (`CommandPalette.tsx`) | Quick jump / entity search | `Search bookings, customers, technicians, services, or run action...` |
| **Bookings Screen** (`BookingsScreen.tsx`) | Table search bar | `Search ID, service, customer, phone...` |
| **Bookings Detail Drawer** (`BookingsScreen.tsx`) | Assign technician Combobox trigger / search | `Search technician by name, city, or skill...` / `Type name, city, or skill...` |
| **Bookings Detail Drawer** (`BookingsScreen.tsx`) | Internal ops notes | `Add shift handoff or diagnosis notes saved with this booking...` |
| **Phone Booking Screen** (`PhoneBookingScreen.tsx`) | Left caller lookup search | `Enter phone number or name...` |
| **Phone Booking Screen** (`PhoneBookingScreen.tsx`) | Phone / Name / Email | `+91 9876543210` / `Full name` / `customer@example.com` |
| **Phone Booking Screen** (`PhoneBookingScreen.tsx`) | Service Combobox trigger / search | `Search and select service...` / `Filter by appliance or service...` |
| **Phone Booking Screen** (`PhoneBookingScreen.tsx`) | Address input | `House no, street, landmark, Godda` |
| **Catalog — Services** (`CatalogScreens.tsx`) | Table search | `Search service name, description...` |
| **Service Drawer** (`CatalogScreens.tsx`) | Name / Price / Description | `e.g. Split AC Foam-Jet Servicing` / `499` / `Clear scope of work included in visit...` |
| **Catalog — Products** (`CatalogScreens.tsx`) | Search input | `Search SKU, part name, category...` |
| **Product Drawer** (`CatalogScreens.tsx`) | Name / Category / Price / Description | `e.g. Heavy Duty AC Capacitor 35uF` / `Spare parts` / `350` / `Part specification, compatibility, warranty...` |
| **Shared Image Dropzone** (`ImageDropzone.tsx`) | Image URL fallback | `Or paste /assets/... or https://... image URL` |
| **Technicians Screen** (`TechniciansScreen.tsx`) | Search input | `Search name, city, skill, phone...` |
| **Add Technician Wizard Drawer** (`TechniciansScreen.tsx`) | Name / Phone / Email / Password / ID Ref / Notes | `Technician full name` / `10-digit mobile number` / `tech@example.com` / `Minimum 5 characters` / `ID reference` / `In-person inspection verified` |
| **Customers Directory** (`PeopleScreens.tsx`) | Search bar | `Search name, phone, email...` |
| **Staff (Support Agents) Drawer** (`PeopleScreens.tsx`) | Name / Phone / Email / Password | `Full name` / `+91 9876543210` / `agent@servigo.in` / `Minimum 5 characters` |
| **Tickets Split-Inbox** (`TicketsScreen.tsx`) | Left list search | `Search subject, customer...` |
| **Tickets Detail Pane** (`TicketsScreen.tsx`) | Resolution composer | `Write internal or customer-facing resolution summary...` |

---

## 4. Global Role Routing & Guest Auth Flows

```mermaid
flowchart LR
    Entry["App Entry -> GearLoader Session Check (GET /api/customer/me)"]
    Entry -->|Unauthenticated| Guest["Guest Customer Catalog (#/customer/home)"]
    Guest -->|Book / Account / Sign In| AuthModal["LoginPanel Modal (Sign In / Create Account / Forgot OTP)"]
    AuthModal -->|Verified Customer| Customer["Customer Portal (React.lazy, max-width 1200px)"]
    Entry -->|role: technician| Tech["Technician Portal (StaffLegacyShell, 248px sidebar)"]
    Entry -->|role: support| Support["Support Desk Portal (StaffLegacyShell, 248px sidebar)"]
    Entry -->|role: admin| Admin["Admin Portal (248px collapsible sidebar + Ctrl+K)"]
```

- **Auth / Email OTP (`LoginPanel.tsx`)**:
  - Split desktop card (`left`: `#073d35` visual technician panel with stats `4.9 Rating`, `12k+ Completed`, `30 days Warranty`; `right`: `Sign in` / `Create account` segmented control).
  - Public registration allows **Customers only** (`role: "customer"`). Technicians are created strictly by Admin after KYC verification.
  - Registration triggers `signup_verify` 6-digit Email OTP (`10m` expiry, `60s` resend cooldown); unverified login returns `403 EMAIL_NOT_VERIFIED` and opens step 2 OTP verification directly. Forgot password runs the 3-step email OTP flow (`otp/request` -> `otp/verify` -> `reset-password`).

![Guest Sign-In Modal](docs/screenshots/guest-login-modal.png)

---

## 5. Role 1 & 2: Guest & Customer Portal (`frontend/src/portals/customer/`)

### Layout & Shell Geometry (`customer.css`)
- **Top Bar (`.cust-topbar`)**: Sticky `top: 0`, `z-index: 25`, `min-height: 64px`, centered `max-width: 1200px` (`padding: 10px 16px`), `40×40px` emerald mark (`#073d35` + `#d9f14d`), desktop nav pills (hidden `< 1024px`), location pill (`>= 1024px`), Socket Live badge, `44×44px` bell with orange unread pill, `44px` avatar/guest Sign In button.
- **Content Container (`.cust-main`)**: `max-width: 1200px`; mobile `padding: 16px 16px 96px` (clears bottom bar); desktop `>= 1024px` `padding: 28px 24px 56px`.
- **Mobile Bottom Bar (`.cust-bottom-nav`)**: Fixed `bottom: 0`, `z-index: 30`, `5 equal columns` (`Home`, `Bookings`, center dark `#073d35`/`#d9f14d` **`Book`** emphasis CTA, `Support`, `Account`), buttons `min-height: 48px`, hidden `>= 1024px`.

### Screens
1. **Home (`CustomerHome.tsx`)**:
   - **Hero (`.cust-hero`)**: Unified studio card (`#f1f4f3`, border `1px solid #e3e9e6`, radius `26px` mobile / `28px` desktop). Mobile stacks top image (`height: 270px`) with bottom fade above greeting + H1 (`clamp(28px, 4.2vw, 48px)`) + primary/secondary CTAs. Tablet/Desktop `>= 720px` switches to `height: 430px` horizontal composition (`left 50%` copy + `right 58%` technician visual overlapping subtle left-to-right gradient `#f1f4f3`).
   - **Search (`cust-search-bar`)**: `min-height: 52px`, `border-radius: 18px`, animated placeholder cycling, recent searches (`localStorage`), and instant matching service dropdown (`44×44px` clear button).
   - **Catalog Discovery**: Category horizontal chips/grid, `"Book again"` strip (logged-in returning users), Offers cards, Spare Parts carousel, Continuous Brand Marquee (`BRANDS_CATALOG`), Trust Strip, FAQs, and Footer.
2. **Services List / Detail (`CustomerServiceCatalog.tsx`)**: Category tabs, search filter, price sort, Cloudinary lazy thumbnails, warranty/included list, sticky mobile CTA bar.
3. **4-Step Booking Wizard (`CustomerBookingWizard.tsx`) & Quick `BookingSheet.tsx`**:
   - Persists `localStorage` draft AND a **stable per-attempt `Idempotency-Key` UUID** across retries/double-submits.
   - Steps: (1) Service & Issue Notes -> (2) Saved Addresses / GPS / Validation -> (3) Date & Upcoming Slot Chips -> (4) Payment Mode (`UPI QR` / `Card` / `Cash on Visit`, explicitly noting `"Payment stays pending until staff verifies"`) -> Confirmation card with `.ics` calendar export & `Track booking`.
4. **My Bookings (`CustomerBookings.tsx`)**:
   - Tabs: `Ongoing` / `Past` / `Cancelled`; live Socket sync indicator.
   - Booking Detail: 3-stage status stepper (`1. Booked` -> `2. Assigning/Tech confirmed` -> `3. Completed`), technician card with tap-to-call `tel:`, honest payment box (`Paid (Verified)` / `Paid (Cash collected)` / `Paid (Unverified)` / `Pay on visit (Pending)` / `Payment pending verification`), Cancel with ConfirmDialog & reason, Star Rating & Review after completion, Support ticket shortcut, and `"Load older bookings"` pagination button hitting `GET /api/bookings/me?page&limit`.
5. **Support, Account & Notifications**: Quick WhatsApp/call helpline, linked-booking Ticket form + status list + searchable FAQs; Profile + Saved Addresses CRUD + Sign Out; Bell Notification Sheet with `Today`/`Earlier` grouping & click-through deep linking.

| Customer Desktop Home | Customer Mobile Home | 4-Step Booking Wizard | Translucent Gear Loader |
| :---: | :---: | :---: | :---: |
| ![Customer Home Desktop](docs/screenshots/customer-home-desktop.png) | ![Customer Home Mobile](docs/screenshots/customer-home-mobile.png) | ![Customer Booking Wizard](docs/screenshots/customer-booking-wizard.png) | ![Gear Loader Mobile](docs/screenshots/gear-loader-mobile.png) |

---

## 6. Role 3: Technician Portal (`frontend/src/portals/technician/` + `TechnicianViews.tsx`)

- **Shell (`StaffLegacyShell.tsx` + `index.css`)**:
  - Desktop `>= 960px`: Fixed `248px` left sidebar (`.bottom-nav`, `S` brand header, Nav items: `Overview`, `Jobs`, `Earnings`, `Profile`, plus Support CTA card) paired with `.phone-canvas { padding-left: 248px }` and sticky `min-height: 91px` topbar (`Location chip`, `Hello, <First>`, bell, `44×44px` initials avatar).
  - Mobile `< 960px`: Compact topbar with hamburger opening left slide-over `<dialog className="Drawer">` + bottom bar.
- **Screens**:
  - **Overview**: Deep forest `#073d35` status hero (`Online today` / `N jobs assigned` + live availability toggle button), 4 metric cards (`Total earnings`, `Active jobs`, `Completed`, `Skills`), and **Up Next** dispatch card (route visual, Customer phone tap-to-call `tel:`, `Copy address`, `Accept` / `Decline` / `Mark complete` buttons).
  - **Cash Collection Confirmation (`CashCollectionDialog`)**: Triggered on BOTH Overview and Jobs tabs whenever completing a `cash` booking whose `paymentStatus !== "paid"`. Features an explicit **`<input type="checkbox">` (`Cash collected from customer (₹...)`)**, sending `cashCollected: true/false` to `PATCH /api/technician/bookings/:id/action`.
  - **Jobs & Schedule**: Sub-tabs (`Active`, `History`, `Skills & Days` weekly boolean availability checklist).
  - **Earnings & Profile**: Completed job payout history and read-only verification details.

![Technician Portal](docs/screenshots/technician-portal.png)

---

## 7. Role 4: Support Desk Portal (`frontend/src/portals/support/` + `SupportAndAdminViews.tsx`)

- **Shell (`StaffLegacyShell.tsx`)**: Same `248px` desktop sidebar (`>= 960px`) & mobile drawer (`< 960px`) with Support tabs: `Overview`, `Tools`, `Profile`.
- **Capabilities**:
  - **Overview**: `#073d35` Service Desk hero (`N pending bookings`, approved technicians ready), 4-KPI summary strip, live **Bookings & Dispatch** queue with filter pills (`All | Pending | Assigned | Completed`) and inline technician `SelectInput` dispatcher, plus Quick Actions.
  - **Tools Tab**:
    - **Caller Lookup & Phone Booking Desk**: Search caller by mobile/email and create bookings for new/existing callers.
    - **Customer History (`Customer 360` light view)**: Lookup caller profile and full past booking timeline.
    - **Ticket Inbox**: View all customer tickets, update status (`open | in_progress | resolved | closed`), write resolution notes, assign staff.
    - **Technicians Directory (Read-Only Staff Scope)**: Shows approval status, masked ID (`ID ending XXXX`), and `Private doc on file (Admin preview)` (raw KYC document URLs are restricted to Admin signed links).

![Support Desk Portal](docs/screenshots/support-portal.png)

---

## 8. Role 5: Admin Portal & Customer 360 (`frontend/src/admin/`)

### Shell Geometry (`AdminShell.tsx` & `admin.css`)
- **Desktop Sidebar (`>= 1024px`)**: Sticky `100dvh` rail (`width: 248px`, collapses to `width: 72px` icon rail via `is-collapsed`). Grouped sections with live numeric count badges (`pending bookings`, `pending technicians`, `open tickets`):
  - `OVERVIEW`: Dashboard
  - `OPERATIONS`: Bookings, Phone booking
  - `CATALOG`: Services, Products
  - `PEOPLE`: Technicians, Customers *(merged Users + Customer History)*, Staff
  - `SUPPORT`: Tickets
  - `INSIGHTS`: Reports
  - Footer: `Account & settings`, Admin profile chip, Collapse toggle.
- **Sticky Topbar (`min-height: 64px`)**: Breadcrumbs (`Admin / Group / Current`, group path shown `>= 1240px`), Location badge (`>= 1380px`), Global Search button opening `Ctrl/Cmd+K` Command Palette (`max-width: 280px` desktop), Global Date Range Select (`min-width: 132px`: Today / 7d / 30d / 90d / This month / All time / Custom) + Compare toggle (`44×44px` icon `< 768px`), `+ New` quick menu, Notifications drawer trigger, and Avatar menu.
- **Content Area (`.adm-content`)**: `max-width: 1440px`, `padding: 20px 14px 92px` mobile -> `24px 28px 40px` desktop `>= 1024px`.
- **Mobile Navigation (`< 1024px`)**: Hamburger opens full sidebar drawer; fixed 4-tab bottom bar (`Dashboard | Bookings | Reports | More` sheet).
- **Drawers (`.adm-drawer-panel`)**: Mobile `< 768px` swipeable bottom sheet (`width: 100%`, `max-height: 92dvh`, `border-radius: 22px 22px 0 0`); Tablet/Desktop `>= 768px` full-height right slide-over (`width: min(520px, 100vw)` standard, `width: min(720px, 100vw)` for `.adm-drawer-lg` used by Customer 360 & Booking/Tech details).

### Screens & Snapshots

1. **Operations Overview Dashboard (`DashboardScreen.tsx`)**:
   - **Needs Attention Strip**: Clickable chips (`pending dispatch`, `technician approvals`, `urgent tickets`, `low stock`) rendered only when count `> 0`; otherwise shows calm emerald `"All clear"` card.
   - **Dark `#073d35` Performance Pulse Hero**: Revenue/Bookings area chart (`.tnum` Recharts) comparing current window (lime `#d9f14d`) vs. previous period, displaying **`Completed value`**, **`Collected (verified)`**, and legacy **`Marked paid (unverified)`** subtitle.
   - **5-Card KPI Grid**: `1 col` mobile -> `2 cols` (`>= 640px`) -> `5 cols` (`>= 1180px`): Bookings (sparkline), Completion rate (radial gauge), Avg order value, New customers, Active technicians.
   - **Operations Row**: Unassigned upcoming bookings with instant technician select, Technician Workload bars, Demand Heatmap (day × IST hour), Recent Activity feed & Open Urgent Tickets.

![Admin Dashboard](docs/screenshots/admin-dashboard.png)

2. **Bookings (`BookingsScreen.tsx`) & Phone Booking (`PhoneBookingScreen.tsx`)**:
   - **Views**: `Table` (`20/page` paginated, sticky uppercase `Manrope` headers, bulk select + ConfirmDialog), `Board` (4-column Kanban at `>= 1220px`, 2-column at `>= 768px`, drag/move with ConfirmDialog on cancel), `Calendar` (chronological date groups).
   - **Booking Detail Drawer**: Timeline (`AuditLog`), customer copy/call controls, payment verification controls (`Verify paid` / `Reset pending` calling `PATCH /api/admin/bookings/:id/payment`, showing `"verified"` vs `"marked paid - unverified"`), searchable technician `Combobox`, internal notes, and formula-safe CSV export.
   - **Phone Booking (`PhoneBookingScreen.tsx`)**: Desktop `>= 1024px` split `minmax(0, 1fr)` left caller search/pills + `minmax(0, 1.2fr)` right booking form; stacked `< 1024px`.

![Admin Bookings](docs/screenshots/admin-bookings.png)

3. **Catalog — Services & Products (`CatalogScreens.tsx`)**:
   - Unified grid (`repeat(auto-fill, minmax(260px, 1fr))`) / table toggle, category filter chips, inline `84px` quick-price edit, `52px × 44px` active switch, Products low-stock (`<= 5`) badge & stock stepper, Add/Edit right Drawer with shared `ImageDropzone` (`Cloudinary` `/admin/uploads/image`). Delete Service / Product uses ConfirmDialog + soft delete.

![Admin Services](docs/screenshots/admin-services.png)

4. **Technicians (`TechniciansScreen.tsx`)**:
   - Status filter tabs (`All | Approved | Pending | Suspended`), Grid/Table toggle, Profile Drawer displaying masked Aadhaar (`XXXX-XXXX-1234`), `120s` short-lived signed URL buttons (`View ID`, `Skill Certificate` via `GET /api/admin/providers/:id/document-url`), and Approve / Pause / Reactivate actions with ConfirmDialog.
   - `+ Verify & add technician`: 4-step right Drawer (`Basics -> Skills -> Documents -> Review`) uploading private KYC documents via `POST /api/admin/uploads/document`.

5. **Customers (`PeopleScreens.tsx`) — Merged Directory & Customer 360 Drawer**:
   - Unified directory table with `Customers | All accounts | Blocked` filters and pagination.
   - **Customer 360 Large Drawer (`width: min(720px, 100vw)` on `>= 768px`, `100%` bottom sheet on `< 768px`)**:
     - Header: Name, role + email subtitle, close button (`44×44px`).
     - 3-Stat Strip (`.adm-kpi-strip-3 .tnum`): `Total orders`, `Lifetime spend` (`₹ en-IN`), `Support tickets`.
     - Account Details: Phone (`Copy` button) & Email.
     - Interactive Booking History & Linked Tickets lists (clicking any item navigates directly to `#/admin/bookings` or `#/admin/tickets` with that item selected).
     - Sticky Footer: **`Create phone booking`** (jumps to `PhoneBookingScreen` prefilled with customer phone/email) + **`Block user` / `Unblock user`** (`ConfirmDialog`).
   - **Staff Tab**: Support agents list + Add Support Agent Drawer.

![Admin Customer 360 Drawer](docs/screenshots/admin-customer-360.png)

6. **Tickets Split-Inbox (`TicketsScreen.tsx`)**:
   - **Desktop `>= 1024px` (`.adm-inbox-shell`)**: `360px` left ticket list (`SearchField`, 2-column `compact` Status + Priority `SelectInput`s, unread emerald dot, priority pills, `.tnum` SLA badge) + `1fr` right detail pane (`#ID` meta, Customer card with `Copy` phone & `Open Customer 360 ->` link, Latest booking context link, 4-button Status Stepper `grid-template-columns: repeat(4, 1fr)`, Quick-reply templates, and Resolution note composer).
   - **Mobile `< 1024px`**: Toggles between full-width list and full-screen detail view with Back button.

![Admin Tickets Split Inbox](docs/screenshots/admin-tickets.png)

7. **Reports (`ReportsScreen.tsx`) & Account (`AccountScreen.tsx`)**:
   - **Reports**: 4 deep-dive tabs (`Revenue | Bookings | Quality | Technicians`) with global date comparison, Recharts visualizations, **"View as table"** toggle per chart, and formula-neutralized CSV export.
   - **Account**: Profile details, notification toggles, helpline summary, Sign Out ConfirmDialog.

![Admin Reports](docs/screenshots/admin-reports.png)

---

## 9. Responsive Breakpoints & Overflow Guarantees

| Breakpoint | Shell Layout Shifts |
| :--- | :--- |
| `360px – 430px` (Compact Mobile) | `16px` input font sizes, `44px–52px` tap targets, single-column KPI/catalog/form stacks, `+ New` collapses to `+` icon (`<= 430px`), tables convert to expandable mobile cards (`.ui-table-mobile-cards` `< 768px`), Drawers open as bottom sheets (`92dvh`). |
| `640px – 767px` (Large Phone) | KPI grid becomes 2-column; `+ New` displays full text label; search trigger shows placeholder at `768px`. |
| `768px – 1023px` (Tablet) | Drawers switch from bottom sheet to right slide-over (`520px` / `720px`); Customer hero switches (`>= 720px`) to horizontal `430px` split; Custom Select renders desktop floating popover; Admin Bookings Kanban shows 2 columns; Staff Legacy sidebar switches at `960px`. |
| `1024px – 1440px+` (Desktop) | Admin `248px` (or `72px` collapsed) sidebar & Customer `1200px` top nav become visible; Mobile bottom bars hide; Phone Booking (`1fr / 1.2fr`), Tickets Inbox (`360px / 1fr`), Dashboard 5-col KPI (`>= 1180px`), 4-col Kanban (`>= 1220px`), Topbar Breadcrumb root (`>= 1240px`), and Location Pill (`>= 1380px`) activate cleanly. |
