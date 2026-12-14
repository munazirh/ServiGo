<div align="center">

# ⚡ ServiGo — Doorstep Appliance Repair & Operations Platform

**A full-stack, multi-role home appliance service booking, technician dispatch, and real-time operations platform.**

[![Live App](https://img.shields.io/badge/Live-servigo.me-0a6c5b?style=for-the-badge)](https://servigo.me)
[![React 19](https://img.shields.io/badge/React-19%20%2B%20TypeScript-073d35?style=for-the-badge&logo=react&logoColor=d9f14d)](frontend/package.json)
[![Express 5](https://img.shields.io/badge/Express-5%20%2B%20Node.js-0a6c5b?style=for-the-badge&logo=express&logoColor=white)](backend/package.json)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-13231f?style=for-the-badge&logo=mongodb&logoColor=d9f14d)](backend/models)
[![Socket.IO](https://img.shields.io/badge/Realtime-Socket.IO%204-073d35?style=for-the-badge&logo=socketdotio&logoColor=d9f14d)](backend/services/socketServer.js)

[Live Platform](https://servigo.me) · [Backend Architecture](docs/architecture/backend.md) · [Design & Frontend Architecture](docs/architecture/frontend.md) · [Admin API Docs](docs/api/admin-api.md)

</div>

---

## ✨ Overview

**ServiGo** unifies a consumer-grade appliance repair marketplace with an enterprise operations suite—all behind **one unified authentication surface** that automatically routes users into strict, lazy-loaded portals based on their server-verified role:

- **Customer Portal** — Browse verified appliance services (AC, Fridge, Washing Machine, Geyser, Microwave, TV, RO Purifier, Chimney), book doorstep visits via a 4-step wizard, track technicians live, rate/review visits, and raise support tickets.
- **Technician Portal** — View assigned field jobs, accept/decline/complete visits with atomic state updates, manage skills & weekly availability, and track completed earnings.
- **Support Desk Portal** — Assisted phone caller booking, rapid customer phone/email lookup, live dispatch handoff, and ticket resolution.
- **Admin Workspace** — Real-time operational pulse (IST `Asia/Kolkata` date ranges & period comparisons), Table/Kanban/Calendar dispatch views, service & product catalog management with Cloudinary 4:3 image cropping, technician onboarding & verification, Customer 360 timelines, split-inbox support tickets, Recharts analytics + streaming CSV exports, and `Ctrl/Cmd + K` command palette.

---

## 📸 Visual Snapshots

### 1. Consumer Experience & Mobile Flow

| Desktop Home (`1440px`) | Mobile Home (`390px`) |
| :---: | :---: |
| ![ServiGo Customer Desktop Home](docs/screenshots/customer-home-desktop.png) | ![ServiGo Customer Mobile Home](docs/screenshots/customer-home-mobile.png) |

| 4-Step Doorstep Booking Wizard | Signature Frosted Gear Loader |
| :---: | :---: |
| ![Customer 4-Step Booking Wizard](docs/screenshots/customer-booking-wizard.png) | ![ServiGo Frosted Gear Loader](docs/screenshots/gear-loader-mobile.png) |

---

### 2. Admin Operations Workspace & Technician Portal

| Operations Overview & Performance Pulse | Bookings & Dispatch (Table / Kanban / Calendar) |
| :---: | :---: |
| ![Admin Operations Overview](docs/screenshots/admin-dashboard.png) | ![Admin Bookings & Dispatch](docs/screenshots/admin-bookings.png) |

| Service Catalog & Inline Controls | Analytics, Payment Mix & CSV Reports |
| :---: | :---: |
| ![Admin Service Catalog](docs/screenshots/admin-services.png) | ![Admin Analytics & Reports](docs/screenshots/admin-reports.png) |

| Technician Field Portal (`1440px`) |
| :---: |
| ![Technician Field Portal](docs/screenshots/technician-portal.png) |

---

## 🏗 Architecture Highlights

### Role-Isolated Portals (Zero Cross-Role Bundle Leak)
- **`React.lazy` Entrypoints**: Customers never download Admin CSS, Recharts, or TanStack Table bundles (`frontend/src/portals/{customer,technician,support,admin}/`).
- **Server-Verified Role Reconciliation**: Every session boot verifies identity against `GET /api/customer/me` and enforces scoped `#/<portal>/<screen>` hash routing.
- **Design System (`Forest Emerald & Lime`)**: Built on `Bricolage Grotesque` (display), `Inter` (UI/forms), and `Manrope` (tabular `₹` figures & metrics), with zero `!important` overrides and `44px+` mobile touch targets verified across `360px` to `1920px`.

### Production-Grade Backend & Real-Time Engine
- **Express 5 + Resilience Pipeline**: Structured `pino` / `pino-http` logging with request IDs and sensitive-field redaction, `helmet`, strict CORS allowlist, `hpp`, in-place NoSQL `$`/`.` operator sanitization, request timeouts, tiered `express-rate-limit` guards, `/health` & `/ready` probes (`503` on DB loss), and graceful `SIGTERM`/`SIGINT` shutdown.
- **Atomic Workflows & Audit Trail**: Enforced booking state machine (`pending → assigned → completed / cancelled`) via atomic `findOneAndUpdate`, soft deletes (`isDeleted`) preserving historical booking integrity, and automatic `AuditLog` tracking.
- **DB-First Socket.IO Targeting**: Notifications are persisted to MongoDB (`Notification`) first, then pushed over JWT-authenticated Socket.IO rooms (`user:<id>`, `role:admin`, `role:support`) with strict room isolation, 5-socket connection caps, per-socket rate limits, and instant `session:force-logout` when an account is suspended.
- **Cloudinary Media Pipeline**: Client-side EXIF auto-orientation, `4:3` crop/zoom & compression paired with backend magic-byte signature validation (`JPEG`/`PNG`/`WEBP`/`AVIF`) and automatic local `/uploads` disk fallback when Cloudinary keys are omitted.

---

## 🛠 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5.7, Vite 6, Tailwind CSS 4, TanStack Query 5, TanStack Table 8, Recharts 3, Socket.IO Client |
| **Backend** | Node.js, Express 5, MongoDB + Mongoose 9, Socket.IO 4, Zod 4, JWT, Bcryptjs, Multer, Cloudinary, Nodemailer, Pino |
| **Testing & Tooling** | Vitest, Supertest, Autocannon (backend); Playwright visual + responsive overflow suite (frontend) |

---

## 📂 Repository Structure

```text
ServiGo-main/
├── backend/
│   ├── config/          # Zod env validation, MongoDB pooling & lifecycle, Pino logger
│   ├── controllers/     # Auth, customer login/register/reset, product controllers
│   ├── middleware/      # JWT + live DB check, requireRole RBAC, resilience & Zod validator
│   ├── models/          # Customer, Service, Booking, Product, Ticket, Notification, AuditLog
│   ├── routes/          # Domain REST routers + /api/admin & /api/admin/reports analytics
│   ├── services/        # Socket.IO server, Cloudinary service, IST dashboard aggregations
│   ├── utils/           # DB-first notify engine, state transitions, login lockout, audit log
│   ├── scripts/         # Local-guarded index sync, load smoke test, Cloudinary migration
│   ├── tests/           # Vitest integration suites (RBAC, uploads, Socket.IO targeting)
│   └── (architecture: docs/architecture/backend.md)
├── frontend/
│   ├── src/
│   │   ├── admin/       # Redesigned Admin workspace (screens, components, hooks, query client)
│   │   ├── portals/     # Lazy-loaded role shells (customer, technician, support, admin)
│   │   ├── shared/      # SocketProvider, useHashRoute, shared API client, error boundaries
│   │   ├── components/  # GearLoader, Skeletons, LazyImage, shared UI primitives, LoginPanel
│   │   └── styles/      # tokens.css, ui.css, customer.css, admin.css (code-split)
│   ├── tests/           # Playwright auth setup, overflow audit & visual snapshots
│   └── DESIGN_ARCHITECTURE.md
├── docs/
│   ├── screenshots/     # README showcase snapshots
│   ├── admin-api.md     # Admin endpoint contracts & query parameters
│   └── cloudinary-setup.md
├── DESIGN.md
└── README.md
```

---

## 🚀 Getting Started (Local Development)

### Prerequisites
- **Node.js** `v18+` (recommended `v20+`)
- **MongoDB** running locally (`mongodb://127.0.0.1:27017`) or MongoDB Atlas URI
- **npm**

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` with your local MongoDB URI and a random 16+ character `JWT_SECRET`:

```env
PORT=5001
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/servigo
JWT_SECRET=replace_with_a_long_random_secret_at_least_32_chars
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
FRONTEND_URL=http://localhost:5173
```

Start the backend server:

```bash
npm start
```

> **Health Check:** Open `http://localhost:5001/health` and `http://localhost:5001/ready` to confirm server & MongoDB status.

### 2. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser (Vite proxies `/api` requests automatically, or configure `VITE_API_URL`).

---

## 🧪 Scripts & Testing

### Backend (`cd backend`)
```bash
npm start            # Start Express + Socket.IO server (node index.js)
npm test             # Run Vitest suite (RBAC, transitions, Cloudinary, Socket.IO)
npm run test:load    # Autocannon concurrency benchmark against local servigo_load_test DB
npm run indexes      # Sync MongoDB schema indexes (guarded to localhost unless approved)
```

### Frontend (`cd frontend`)
```bash
npm run dev          # Start Vite dev server
npm run typecheck    # Run TypeScript compiler check (tsc --noEmit)
npm run build        # Production Vite bundle build (frontend/build)
npm run test:ui      # Run Playwright responsive, console-error & visual snapshot suite
```

---

## 📚 Further Documentation

- **[Backend Architecture Reference](docs/architecture/backend.md)** — Complete breakdown of Express 5 resilience, schemas, indexes, Socket.IO targeting, Cloudinary fallback, and API endpoints.
- **[Design & Frontend Architecture](docs/architecture/frontend.md)** — Color tokens, typography scale, portal isolation, GearLoader system, form controls, and Recharts/TanStack Query architecture.
- **[Admin API Contracts](docs/api/admin-api.md)** — Request/response shapes and query parameters for `/api/admin/*`.
- **[Cloudinary Upload Setup](docs/setup/cloudinary.md)** — Environment setup and asset migration guide.

---

<div align="center">

Built with care for fast, trustworthy doorstep home appliance care — **ServiGo** (`servigo.me`)

</div>
