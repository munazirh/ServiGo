<div align="center">

<p>
  <img src="design-assets/logo/servigo-logo-horizontal.svg" alt="ServiGo" height="46" />
</p>

# ServiGo — Doorstep Appliance Repair & Operations Platform

**Repair. Track. Relax.** — A full-stack, multi-role home appliance service booking, technician dispatch, and real-time operations platform.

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

## Visual verification

Playwright visual fixtures remain under `frontend/tests/*-snapshots/` and are checked by the UI suite.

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

## Repository Structure

See the current [repository map](docs/architecture/repository-map.md) and the [backend](docs/architecture/backend.md) and [frontend](docs/architecture/frontend.md) architecture guides.

---

## Getting Started (Local Development)

### Requirements

- Node.js 26 and npm 11 (versions are pinned in `.nvmrc` and workspace manifests).
- Local MongoDB at `mongodb://127.0.0.1:27017`.

### Install and configure

1. Run `npm ci` from the repository root.
2. Copy `backend/.env.example` to `backend/.env`; set a local `MONGO_URI`, `JWT_SECRET`, and `OTP_SECRET`. Keep this file uncommitted.
3. Add Cloudinary credentials for image uploads and the Razorpay test key pair for online UPI/card checkout as described in [Cloudinary setup](docs/setup/cloudinary.md) and [Razorpay setup](docs/setup/razorpay.md).
4. Run `npm run dev` from the root. The backend starts on port `5001`, and Vite starts on port `5173`.

The Vite server proxies API requests to the local backend by default. For a single service, use the workspace scripts listed below.

---
## Scripts & Testing

Run workspace commands from the repository root:

```bash
npm run dev              # Start backend and frontend
npm run lint             # ESLint frontend and backend
npm run typecheck        # TypeScript check
npm test                 # Backend Vitest suite
npm run check:contracts  # Match frontend API calls against backend routes
npm run build            # Production frontend build and bundle guard
npm run test:ui          # Playwright UI suite
```

For the local QA fixture seeder, run `npm run seed:fixtures --workspace=backend`; it only accepts a local MongoDB URI.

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
