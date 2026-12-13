# ServiGo Backend — Complete Architecture & Technical Reference

This document describes the complete, current architecture of the ServiGo backend (`ServiGo-main/backend`), including its runtime stack, security & resilience layers, database schemas & indexes, real-time Socket.IO notification engine, media pipeline, business state machines, API inventory, operational scripts, and automated test suite.

---

## 1. System Overview & Tech Stack

The ServiGo backend is a modular **Node.js + Express 5** REST and WebSocket server backed by **MongoDB (Mongoose 9)** and deployed on **Render** (`render.yaml`) or **PM2** (`ecosystem.config.js`).

| Layer | Package / Technology | Version | Role |
| :--- | :--- | :--- | :--- |
| **Runtime & Web Framework** | `express` | `^5.2.1` | HTTP routing, async error forwarding |
| **Database ODM** | `mongoose` | `^9.1.6` | MongoDB schemas, aggregations, indexes, cursor streaming |
| **Real-time Engine** | `socket.io` | `^4.8.4` | Authenticated WebSocket / polling notifications & live sync |
| **Validation & Env** | `zod` | `^4.6.7` | Startup env validation + strict `params`/`query`/`body` schemas |
| **Auth & Crypto** | `jsonwebtoken`, `bcryptjs` | `^9.0.3` / `^3.0.3` | 7-day JWT bearer auth & salted bcrypt password hashing (`cost: 10`) |
| **Security & Perf** | `helmet`, `cors`, `hpp`, `compression`, `express-rate-limit` | `8.x / 2.x / 0.2 / 1.x` | Security headers, origin allowlist, parameter pollution protection, gzip, rate limiting |
| **Logging** | `pino`, `pino-http` | `^10.4.0` / `^11.0.0` | Structured JSON logging, `X-Request-Id` tracing, sensitive field redaction |
| **Media & Uploads** | `multer`, `cloudinary` | `^2.1.0` / `^2.11.0` | Memory/disk multipart handling, magic-byte check, Cloudinary CDN + local fallback |
| **Email & SMS** | `nodemailer`, Node `http/https` | `^8.0.1` | SMTP transactional email + webhook/mock SMS alerts |
| **Testing & Bench** | `vitest`, `supertest`, `socket.io-client`, `autocannon` | `5.x / 7.x / 4.x / 9.x` | Integration test suite & HTTP concurrency load smoke tests |

### High-Level Architecture Diagram

```mermaid
flowchart TB
    Client["Customers / Technicians / Support / Admin Clients"]

    subgraph Server["Node.js HTTP Server (index.js)"]
        direction TB
        MW["Express 5 Middleware Pipeline\n(pino-http -> timeout -> CORS -> helmet -> gzip -> JSON 1MB -> hpp -> sanitizeMongo)"]
        Probes["/health, /api/health, /ready, /api/ready"]
        Static["/uploads Static Disk Files (nosniff, PDF attachment)"]
        Gate["/api Guard: apiLimiter + requireDbReady"]
        Routes["Domain Routers\n(auth, customer, services, bookings, products, tickets, notifications, technician, admin, adminAnalytics)"]
        SIO["Socket.IO Server\n(JWT + DB Handshake -> user:id & role:admin/support rooms)"]
    end

    subgraph Data["Persistence & External Services"]
        Mongo["MongoDB Atlas / Local MongoDB\n(7 Collections + Compound Indexes)"]
        Cloud["Cloudinary CDN\n(servigo/services, servigo/products, servigo/avatars)"]
        SMTP["SMTP / SMS Webhook"]
        Redis["Optional Redis Adapter\n(SOCKET_REDIS_URL)"]
    end

    Client -->|HTTPS REST + JWT| MW
    Client <-->|WSS / Polling + JWT| SIO
    MW --> Probes
    MW --> Static
    MW --> Gate --> Routes
    Routes --> Mongo
    Routes --> Cloud
    Routes -->|DB-First Emit| SIO
    Routes -->|Fire-and-forget| SMTP
    SIO -.->|Optional Multi-Instance| Redis
```

---

## 2. Directory & Module Structure

```text
backend/
├── index.js                         # Boot entrypoint, startup validation, graceful shutdown
├── app.js                           # Express 5 app factory (createApp) & middleware/route wiring
├── .env.example                     # Safe placeholder environment variables template
├── ecosystem.config.js              # PM2 production process configuration
├── render.yaml                      # Render Web Service deployment manifest
├── vitest.config.js                 # Vitest config (30s timeouts, fork pool)
├── package.json                     # Dependencies & npm scripts
├── config/
│   ├── env.js                       # Zod environment validator & cached config accessor
│   ├── db.js                        # Mongo connection pooling, lifecycle listeners, localhost safety guard
│   └── logger.js                    # Pino logger, field redaction, pino-http request ID generator
├── middleware/
│   ├── auth.js                      # JWT verification + live Customer lookup (blocks deleted/blocked/unapproved)
│   ├── requireRole.js               # Generic RBAC guard factory requireRole(...roles)
│   ├── admin.js                     # Convenience admin-only guard wrapper
│   ├── staff.js                     # requireRole("admin", "support")
│   ├── technician.js                # requireRole("technician")
│   ├── resilience.js                # AppError, asyncHandler, sanitizeMongo, DB/timeout guards, rate limiters, errorHandler
│   └── validate.js                  # Zod request validator + ObjectId / phone / pagination schemas
├── models/
│   ├── customer.js                  # Shared User/Account schema (customer, user, technician, support, admin)
│   ├── Service.js                   # Appliance repair service catalog + soft delete
│   ├── Booking.js                   # Orders, address snapshots, payment/status state, rating & internalNotes
│   ├── product.js                   # Spare parts / products catalog + stock & soft delete
│   ├── Ticket.js                    # Customer support tickets, priority, assignment & resolution
│   ├── Notification.js              # Persistent notifications with entity deepLink & readAt
│   └── AuditLog.js                  # Admin/staff audit trail (actor, action, entity, before/after diffs)
├── controllers/
│   ├── authController.js            # Legacy email login handler (/api/auth/login)
│   ├── customerController.js        # Register, login (email or phone), resetPassword, disabled tech signup
│   └── productController.js         # Product CRUD + soft delete + Cloudinary asset cleanup
├── routes/
│   ├── authRoutes.js                # /api/auth/*
│   ├── customerRoutes.js            # /api/customer/* & /api/technician/register
│   ├── serviceRoutes.js             # /api/services & protected /api/services/seed
│   ├── bookingRoutes.js             # Customer bookings, /bookings/me, reviews, status updates
│   ├── productRoutes.js             # /api/products/*
│   ├── notificationRoutes.js        # /api/notifications* (paginated, unread count, mark read)
│   ├── ticketRoutes.js              # Customer tickets + /api/tickets-admin/* for staff
│   ├── technicianRoutes.js          # /api/technician/* portal dashboard, skills, availability, job actions
│   ├── adminRoutes.js               # /api/admin/* CRUD, uploads, bookings, bulk ops, providers, users, support desk
│   └── adminAnalyticsRoutes.js      # /api/admin/dashboard, reports/:type, CSV export, activity, audit, search
├── services/
│   ├── adminDashboardService.js     # $facet aggregations, IST daily buckets, 45s TTL cache, 4 report builders
│   ├── cloudinaryService.js         # Magic-byte validator, Cloudinary upload_stream, best-effort asset delete
│   └── socketServer.js              # Socket.IO handshake auth, room isolation, socket limits, Redis adapter hook
├── utils/
│   ├── audit.js                     # recordAudit() with sensitive-key scrubbing
│   ├── bookingTransitions.js        # State transition matrix (pending -> assigned -> completed/cancelled)
│   ├── email.js                     # Nodemailer SMTP transporter & HTML email templates
│   ├── loginGuard.js                # In-memory brute-force lockout per identifier
│   ├── notify.js                    # DB-first Notification creator + Socket.IO emitter + SMS/Email dispatch
│   └── sanitize.js                  # sanitizeUser, escapeRegex, Indian phone normalization, IST date helpers
├── scripts/
│   ├── create-indexes.js            # Duplicate pre-check + schema index sync (--dry-run / --i-approve-online)
│   ├── load-smoke.js                # Autocannon local benchmark against servigo_load_test DB
│   └── migrate-images-to-cloudinary.js # Migrates local /uploads images in Mongo to Cloudinary
└── tests/
    ├── admin.api.test.js            # Auth matrix, validation, transitions, concurrency, soft delete, resilience
    ├── cloudinary.upload.test.js    # Mocked Cloudinary + local fallback + magic bytes + size/MIME limits
    └── socket.notifications.test.js # Handshake auth, room isolation, offline DB persistence, force-logout
```

---

## 3. Runtime Lifecycle, Env Validation & Deployment

### Startup Sequence (`index.js`)
1. Loads environment variables via `dotenv`.
2. Calls `validateEnv(process.env)` (`config/env.js`) using Zod. If `MONGO_URI` or `JWT_SECRET` (min 16 chars) is invalid/missing, startup throws immediately with error code `INVALID_ENV`.
3. Checks `isCloudinaryConfigured()`; if credentials are missing, logs a warning and automatically activates local disk `/uploads` fallback.
4. Connects to MongoDB via `connectDatabase(cfg.MONGO_URI)` (`config/db.js`).
5. Initializes Express via `createApp()` and starts listening on `cfg.PORT`.
6. Attaches Socket.IO via `initSocketServer(server)`.
7. Sets Node HTTP server `keepAliveTimeout = 65000` ms and `headersTimeout = 66000` ms (prevents premature 502 resets behind reverse proxies/load balancers).

### Process Resilience & Graceful Shutdown (`index.js`)
- Listens to `unhandledRejection`, `uncaughtException`, `SIGTERM`, and `SIGINT`.
- On any fatal/termination signal, `shutdown()` runs idempotently:
  1. Sets a **10-second hard force-exit timer** (`forceTimer.unref()`).
  2. Closes active Socket.IO connections (`closeSocketServer()`).
  3. Closes the HTTP server (`server.close()`).
  4. Closes the MongoDB connection pool (`closeDatabase()`).
  5. Flushes Pino logs (`logger.flush()`) and exits cleanly (`0` for SIGTERM/SIGINT, `1` for crashes so PM2/Render restarts).

### Process Managers (`ecosystem.config.js` & `render.yaml`)
- **PM2 (`ecosystem.config.js`)**: Runs `./index.js` in `fork` mode (`instances: 1`, `autorestart: true`, `max_restarts: 10`, `restart_delay: 3000`, `max_memory_restart: "512M"`, `kill_timeout: 10000`, merged logs in `./logs/`).
- **Render (`render.yaml`)**: Node web service running `npm install` and `npm start` (`NODE_ENV=production`, `FRONTEND_URL=https://servigo.me`).

---

## 4. Express 5 Middleware Pipeline & Resilience (`app.js` & `middleware/resilience.js`)

Requests pass through middleware in this exact order:

1. **Proxy & Headers Setup**: `app.set("trust proxy", 1)` and `app.disable("x-powered-by")`.
2. **Structured Request Logging (`requestLogger`)**: Generates or forwards `X-Request-Id` (`crypto.randomUUID()`), logs method, URL, IP, status code, `userId`, and `role`. Automatically redacts `authorization`, `cookie`, `password`, `newPassword`, `token`, `aadhaarNumber`, `secret`, and `mongoUri`.
3. **Request Timeout (`requestTimeout`)**: Default `25000` ms (`REQUEST_TIMEOUT_MS`); responds with `503 REQUEST_TIMEOUT` if headers haven't been sent before timeout.
4. **CORS Allowlist**: Allows requests with no `Origin` (mobile/curl/server-to-server), `https://servigo.me`, `https://www.servigo.me`, `http://localhost:3000|5173`, `http://127.0.0.1:3000|5173`, any `CORS_ORIGINS` comma-separated entries, and `https://*.vercel.app` preview deployments.
5. **Security Headers (`helmet`)**: `crossOriginResourcePolicy: { policy: "cross-origin" }` (allows frontend domains to load `/uploads` images), `contentSecurityPolicy: false`.
6. **Compression & Body Parsing**: `compression()`, `express.json({ limit: "1mb" })`, `express.urlencoded({ extended: false, limit: "1mb" })`.
7. **Parameter & NoSQL Sanitization**:
   - `hpp()` blocks HTTP Parameter Pollution arrays.
   - `sanitizeMongo` recursively strips object keys starting with `$` (`$ne`, `$gt`, etc.) or containing `.` across `req.body`, `req.query`, and `req.params` (written in-place to remain Express 5 compatible, where `req.query` is read-only at root).
8. **Health & Readiness Probes** (unauthenticated & bypass `requireDbReady`):
   - `GET /health` & `GET /api/health` → `200 { status: "ok", uptime }`
   - `GET /ready` & `GET /api/ready` → `200 { status: "ready", db: "connected" }` or `503 { status: "degraded", db: "disconnected" }` when `mongoose.connection.readyState !== 1`.
9. **Hardened Static `/uploads`**:
   - Sets `X-Content-Type-Options: nosniff` and `Cache-Control: public, max-age=86400, immutable`.
   - Forces `Content-Disposition: attachment` on `.pdf` files so documents download instead of executing inline.
   - `dotfiles: "deny"`, `fallthrough: false`.
10. **API Protection Gate (`/api`)**: Applies `apiLimiter` and `requireDbReady` (`503 DB_UNAVAILABLE` if MongoDB is disconnected).
11. **Domain Route Mounts** → `notFoundHandler` (`404 NOT_FOUND`) → `errorHandler`.

### Rate Limiting Profiles (`middleware/resilience.js`)

| Limiter | Window | Production Max | Test Max | Applied To |
| :--- | :--- | :--- | :--- | :--- |
| `apiLimiter` | 1 min | `300` (overridable via `RATE_LIMIT_API_MAX`) | `5000` | All `/api/*` routes |
| `authLimiter` | 15 min | `25` | `200` | Login & Customer registration |
| `resetLimiter` | 15 min | `5` | `100` | `/api/customer/reset-password` |
| `searchLimiter` | 1 min | `60` | `500` | `/api/admin/search` |
| `uploadLimiter` | 10 min | `40` | `200` | `/api/admin/uploads/image` |

### Standardized Error Handling (`errorHandler`)
Every error (`AppError`, Zod `ZodError`, Multer errors, `CastError`, Mongo duplicate `11000`, `MongoNetworkError`, malformed JSON `400`, payload `413`, or unexpected `500`) returns a uniform JSON contract with `requestId` and **zero stack traces in production**:
```json
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "message": "Human-readable message",
  "details": [{ "path": "field", "message": "..." }],
  "requestId": "uuid"
}
```

---

## 5. Authentication, Roles & Brute-Force Protection

### User Roles
Defined in `models/customer.js` (`role` enum):
- `customer` (also accepts legacy `"user"` normalized to `"customer"`)
- `technician`
- `support`
- `admin`

### JWT Verification (`middleware/auth.js`)
Every protected route checks `Authorization: Bearer <token>`:
1. Verifies signature with `process.env.JWT_SECRET`.
2. Re-queries MongoDB (`Customer.findById(verified.id).select("_id role isBlocked isApproved name email").lean()`).
3. Rejects immediately if:
   - Account was deleted (`401 USER_NOT_FOUND`).
   - Account is blocked (`403 ACCOUNT_BLOCKED`).
   - Account is an unapproved technician (`403 TECHNICIAN_UNAPPROVED`).
4. Populates `req.user = { id, role, name, email }`. Role checks (`requireRole(...allowedRoles)`) therefore always use the **live database role**, never stale JWT claims.

### Login Lockout & Signup Policy
- **Brute-force lock (`utils/loginGuard.js`)**: Tracks failed login attempts in memory keyed by normalized identifier (email or normalized `+91` phone). After `MAX_LOGIN_ATTEMPTS` (`8`), locks login for `LOGIN_LOCKOUT_MS` (`15 minutes`) returning `429 ACCOUNT_LOCKED`.
- **Technician registration closed publicly**: `POST /api/technician/register` returns `403 TECHNICIAN_SIGNUP_DISABLED`. Technicians can only be onboarded and verified by an `admin` via `POST /api/admin/providers` (requires government ID number or uploaded ID proof + `documentsVerified: true`).
- **Privileged password reset protection**: `POST /api/customer/reset-password` explicitly blocks `admin`, `support`, and `technician` roles (`403 PRIVILEGED_RESET_FORBIDDEN`).

---

## 6. Database Layer, Models & Indexes

### MongoDB Configuration (`config/db.js`)
- Pool size: `minPoolSize: 2`, `maxPoolSize: 20`
- Timeouts: `serverSelectionTimeoutMS: 5000`, `socketTimeoutMS: 20000`
- `autoIndex: !isProd` (disabled in production; managed via `scripts/create-indexes.js`)
- Connection listeners log `connected`, `disconnected`, `reconnected`, and `error` events.

### Collections & Schemas

#### 1. `Customer` (`models/customer.js`)
Stores all accounts across roles.
- **Core fields**: `name`, `email` (`unique`, lowercase), `phone` (`unique`, regex `/^(\+91\d{10}|\d{10})$/`), `password` (bcrypt), `role`, `isBlocked` (default `false`), `isApproved` (default `true`).
- **`technicianProfile`**: `skills[]`, `city`, `experienceYears`, `aadhaarNumber`, `panNumber`, `idProofUrl`, `skillCertificateUrl`, `documentsVerified`, `verificationNotes`, `availability` (`monday`–`sunday` booleans).
- **Indexes**: `{ role: 1, isApproved: 1, isBlocked: 1, createdAt: -1 }`, `{ "technicianProfile.city": 1, role: 1 }`, `{ createdAt: -1 }`.

#### 2. `Service` (`models/Service.js`)
Appliance service catalog.
- **Fields**: `name`, `description`, `price` (`min: 0`), `category` (lowercase), `image`, `imagePublicId`, `etaMinutes` (default `60`), `isActive` (default `true`), `isDeleted` (default `false`), `deletedAt`.
- **Indexes**: `{ isDeleted: 1, isActive: 1, category: 1, name: 1 }`, `{ isDeleted: 1, createdAt: -1 }`.

#### 3. `Booking` (`models/Booking.js`)
Customer service bookings with point-in-time service/price/address snapshots so historical records remain intact even if catalog items change or are soft-deleted.
- **References**: `user` (`Customer`), `service` (`Service`), `technician` (`Customer`).
- **Snapshot & Address**: `serviceName`, `category`, `location`, `address` (`fullName`, `phone`, `addressLine1`, `addressLine2`, `landmark`, `city`, `state`, `pincode`, `googleMapsLink`), `date` (`YYYY-MM-DD`), `time`, `price`.
- **State & Payment**: `paymentMethod` (`upi | card | cash`), `paymentStatus` (`pending | paid | failed`), `status` (`pending | assigned | completed | cancelled`), `technicianAction` (`none | accepted | rejected`), `rating` (`1–5`), `review` (max 500), `internalNotes` (max 1000).
- **Indexes**: `{ status: 1, createdAt: -1 }`, `{ technician: 1, status: 1, createdAt: -1 }`, `{ user: 1, createdAt: -1 }`, `{ date: 1, status: 1 }`, `{ category: 1, createdAt: -1 }`, `{ paymentStatus: 1, createdAt: -1 }`, `{ createdAt: -1 }`.

#### 4. `Product` (`models/product.js`)
Spare parts / catalog products.
- **Fields**: `name`, `description`, `price`, `category`, `stock` (default `0`), `images[]`, `imagePublicId`, `isFeatured`, `isDeleted`, `deletedAt`.
- **Indexes**: `{ isDeleted: 1, category: 1, stock: 1, createdAt: -1 }`, `{ isDeleted: 1, stock: 1 }`.

#### 5. `Ticket` (`models/Ticket.js`)
Customer support tickets.
- **Fields**: `title`, `description`, `category` (`billing | technical | service | feedback | complaint | other`), `priority` (`low | medium | high | urgent`), `status` (`open | in_progress | resolved | closed`), `createdBy`, `assignedTo`, `resolvedBy`, `resolution`, `attachments[]`.
- **Indexes**: `{ createdBy: 1, status: 1 }`, `{ status: 1, priority: 1, createdAt: -1 }`, `{ createdAt: -1 }`.

#### 6. `Notification` (`models/Notification.js`)
Persistent inbox messages backing both REST & Socket.IO delivery.
- **Fields**: `recipient` (`Customer`), `title`, `message`, `type`, `isRead`, `entity` (`kind`: `booking | ticket | technician | user | system`, `id`), `deepLink`, `readAt`, `meta`.
- **Indexes**: `{ recipient: 1, isRead: 1, createdAt: -1 }`.

#### 7. `AuditLog` (`models/AuditLog.js`)
Immutable admin/staff action ledger.
- **Fields**: `actorId`, `actorRole`, `actorName`, `action` (e.g. `booking.assign`, `provider.approval`), `entity` (`booking | service | product | provider | user | ticket | staff | upload`), `entityId`, `before`, `after`, `meta` (`requestId` etc.). Secrets (`password`, `token`, `jwt`, `secret`, `aadhaarNumber`, `panNumber`) are stripped by `utils/audit.js`.
- **Indexes**: `{ createdAt: -1 }`, `{ entity: 1, entityId: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`.

---

## 7. Real-Time Architecture & Notifications (`Socket.IO` + DB-First)

### Socket.IO Server (`services/socketServer.js`)
- **Transport**: `["websocket", "polling"]`, `pingInterval: 25000`, `pingTimeout: 20000`, `maxHttpBufferSize: 10KB`.
- **Handshake Security**: Extracts JWT from `socket.handshake.auth.token` or `Authorization: Bearer ...`, verifies token, and queries `Customer` in MongoDB to reject deleted (`USER_NOT_FOUND`), blocked (`ACCOUNT_BLOCKED`), or unapproved technician (`TECHNICIAN_UNAPPROVED`) sockets before connection opens.
- **Server-Controlled Room Isolation**: Clients **cannot** self-join rooms (`join` events are ignored). On connect, the server assigns rooms strictly from the DB user:
  - Everyone → `user:<userId>`
  - Admin → `role:admin`
  - Support → `role:support`
- **Connection & Flood Guards**:
  - Max **5 concurrent sockets per user** (`MAX_SOCKETS_PER_USER = 5`). Opening a 6th socket emits `session:replaced` and disconnects the oldest socket.
  - Per-socket client event rate limit: max **30 events / 10 seconds**.
  - Force logout: Blocking a customer (`PATCH /api/admin/users/:id/block`) or pausing a technician (`PATCH /api/admin/providers/:id/approval`) calls `forceLogoutUser()`, emitting `session:force-logout` and disconnecting all active sockets for that user.
- **Client-to-Server Socket Events**: Only `notifications:markRead` (ObjectId validated, ownership checked) and `notifications:markAllRead` (with callback `ack`).
- **Horizontal Scaling Hook**: Setting `SOCKET_REDIS_URL` dynamically attaches `@socket.io/redis-adapter` + `redis` pub/sub clients; otherwise falls back to single-instance memory adapter.

### DB-First Notification Flow (`utils/notify.js`)
1. Notifications are **always persisted in MongoDB first** (`Notification.create` or `Notification.insertMany`), then emitted via Socket.IO (`notification:new` + domain sync event) wrapped in `try/catch` so socket errors never break HTTP mutations.
2. **Strict Targeting Rules**:
   - **Booking created** → customer (`user:<custId>`, `booking:updated`) + staff (`role:admin`, `role:support`).
   - **Booking assigned / reassigned** → **only** the newly assigned technician (`user:<techId>`, `booking:assigned`), customer (`booking:updated`), previous technician if reassigned (`booking:unassigned`), and staff rooms.
   - **Technician accepts / rejects / completes** → customer + staff; on reject, technician also receives `booking:unassigned`.
   - **Ticket created / updated / assigned** → ticket owner (`ticket:updated`), assigned staff agent (`ticket:updated`), and staff rooms.
3. **External Channels (`utils/email.js` & `sendSms`)**:
   - Sends HTML emails via `nodemailer` if `EMAIL_USER` and `EMAIL_PASS` are configured (safe `[EMAIL MOCK]` console fallback otherwise).
   - Posts JSON `{ to, message }` to `SMS_WEBHOOK_URL` if set (safe `[SMS MOCK]` console fallback otherwise).

---

## 8. Media & Image Upload Pipeline

### Primary Admin Image Upload (`POST /api/admin/uploads/image`)
- **Access**: `admin` only, guarded by `uploadLimiter` (40 req / 10 min).
- **Validation**: `multer.memoryStorage()` (max `5MB`, 1 file), extension/MIME allowlist (`jpeg`, `jpg`, `png`, `webp`, `avif`), plus **`verifyImageMagicBytes()`** checking file headers (`FF D8 FF`, `89 50 4E 47`, `RIFF....WEBP`, `ftypavif/avis/mif1`) so disguised scripts/executables are rejected with `400 INVALID_IMAGE_CONTENT`.
- **Storage Modes**:
  - **Cloudinary configured**: Streams directly to `cloudinary.uploader.upload_stream` into folder `servigo/services`, `servigo/products`, or `servigo/avatars` with transformation `{ width: 1600, height: 1600, crop: "limit", quality: "auto", fetch_format: "auto" }`.
  - **Cloudinary unset (fallback)**: Writes randomly named file to `backend/uploads/` and returns the same JSON response shape (`{ url, secureUrl, publicId: "", bytes, storage: "local" }`).
- **Cleanup**: Updating a service/product image or soft-deleting a catalog item triggers best-effort `deleteFromCloudinaryBestEffort(publicId)`. *(Note: `productController.getProductById` currently also invokes `deleteFromCloudinaryBestEffort` if `product.imagePublicId` is set—worth keeping in mind during maintenance.)*

### Legacy Upload (`POST /api/admin/upload`)
- Accessible to `admin` & `support` for technician ID proof / certificate PDFs and images (disk storage, 5MB limit, extensions `.jpg/.jpeg/.png/.gif/.webp/.pdf`).

---

## 9. Core Business Logic, State Machines & Analytics

### Booking State Machine (`utils/bookingTransitions.js`)
Enforced server-side alongside atomic `Booking.findOneAndUpdate({ _id, status: currentStatus }, ...)`:
- `pending` → `pending`, `assigned`, `cancelled`
- `assigned` → `assigned`, `completed`, `cancelled`, `pending` (unassigned / rejected by technician)
- `completed` → terminal (`completed` only)
- `cancelled` → terminal (`cancelled` only)

Customers can only transition their **own** `pending` bookings to `cancelled`. Technicians can act (`accept`, `reject`, `complete`) **only** on bookings currently in `assigned` status where `technician === req.user.id`.

### Admin Dashboard & Reports Engine (`services/adminDashboardService.js`)
- **Timezone Awareness**: All date ranges and daily buckets use **IST (`Asia/Kolkata`, UTC+05:30)** helpers (`resolveIstRange`, `computePreviousRange`, `$dateToString` / `$dayOfWeek` / `$hour` with `timezone: "Asia/Kolkata"`).
- **Dashboard (`GET /api/admin/dashboard`)**: Uses MongoDB `$facet` pipelines (`maxTimeMS: 5000`) to return totals, previous-period comparison deltas, aligned daily `timeSeries` (always daily granularity, capped at 365 days), booking status funnel, top 8 categories, payment mode split, weekday×hour demand heatmap, needs-attention counts (`pendingBookings`, `pendingProviders`, `activeTickets`, `lowStockProducts`), unassigned bookings, and technician workload bars.
- **Caching**: Results are cached in memory by `${from}|${to}|${compare}` for `ADMIN_DASHBOARD_CACHE_TTL_MS` (`45000` ms by default) and invalidated (`clearDashboardCache()`) whenever catalog items, bookings, providers, or user blocks change.
- **Streaming CSV Exports**: `/api/admin/bookings/export` and `/api/admin/reports/:type/export` stream MongoDB cursors (`Booking.find(...).cursor()`) directly to the HTTP response to keep memory usage bounded.

---

## 10. Complete API Endpoint Inventory

### Health & Public Catalog
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/`, `/health`, `/api/health` | Public | Liveness check (`status: "ok"`, uptime) |
| `GET` | `/ready`, `/api/ready` | Public | DB readiness probe (`200 ready` / `503 degraded`) |
| `GET` | `/api/services` | Public | List active, non-deleted services (`?category=`) |
| `POST` | `/api/services/seed` | `admin` | One-time sample service seeding (if DB has 0 services) |
| `GET` | `/api/products` | Public | List non-deleted products |
| `GET` | `/api/products/:id` | Public | Get single non-deleted product by ID |

### Authentication & Customer Account
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public (`authLimiter`) | Legacy email + password login |
| `POST` | `/api/customer/register` | Public (`authLimiter`) | Create `customer` account (`+91` phone normalized) |
| `POST` | `/api/technician/register` | Public | Disabled (`403 TECHNICIAN_SIGNUP_DISABLED`) |
| `POST` | `/api/customer/login` | Public (`authLimiter`) | Primary email/phone + password login (`7d` JWT) |
| `POST` | `/api/customer/reset-password` | Public (`resetLimiter`) | Customer password reset by phone (blocks staff/tech roles) |
| `GET` | `/api/customer/me` | Authenticated | Return sanitized user + normalized role from DB |
| `GET` | `/api/customer/profile` | Authenticated | Basic `{ userId, role }` check |

### Customer Bookings, Tickets & Notifications
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/bookings` | Authenticated | Create booking (rejects past dates, sets `paid` for UPI/Card, notifies user & staff) |
| `GET` | `/api/bookings/me` | Authenticated | Customer's own bookings (up to 100) |
| `PATCH` | `/api/bookings/:id/review` | Authenticated | Submit 1–5 rating + review on own `completed` booking |
| `PATCH` | `/api/bookings/:id/status` | Auth / Staff | Customer cancels own `pending` booking; staff uses transition rules |
| `POST` | `/api/tickets` | Authenticated | Raise support ticket (notifies customer & staff) |
| `GET` | `/api/tickets/my-tickets` | Authenticated | Customer's own tickets |
| `GET` | `/api/tickets/:id` | Authenticated | Customer's single ticket detail |
| `GET` | `/api/notifications/me` | Authenticated | Legacy latest 30 notifications array |
| `GET` | `/api/notifications` | Authenticated | Standardized paginated notifications (`?page&limit&unread`) + `unreadCount` |
| `GET` | `/api/notifications/unread-count` | Authenticated | Unread badge count `{ count }` |
| `PATCH` | `/api/notifications/read-all` | Authenticated | Mark all user notifications read |
| `PATCH` | `/api/notifications/:id/read` | Authenticated | Mark single owned notification read |

### Technician Portal (`/api/technician/*`)
*All routes require `auth` + `requireRole("technician")`.*
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/technician/dashboard` | Technician profile, active/completed stats, assigned & history jobs |
| `PATCH` | `/api/technician/services` | Update `technicianProfile.skills[]` |
| `PATCH` | `/api/technician/availability` | Update weekly day availability booleans |
| `PATCH` | `/api/technician/bookings/:id/action` | Atomic `accept`, `reject` (returns job to `pending`), or `complete` on assigned booking |

### Admin & Support Desk (`/api/admin/*` & `/api/tickets-admin/*`)
*Staff = `admin` or `support`; Admin-only routes are explicitly marked.*

| Method | Path | Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/admin/uploads/image` | `admin` | Hardened image upload to Cloudinary (or `/uploads` fallback) |
| `POST` | `/api/admin/upload` | Staff | Legacy disk upload for technician PDFs / images |
| `GET` | `/api/admin/analytics` | `admin` | Legacy overall counts & paid revenue summary |
| `GET` | `/api/admin/dashboard` | `admin` | Unified IST dashboard metrics, comparison, heatmap, workload (`45s` cached) |
| `GET` | `/api/admin/reports/:type` | `admin` | Deep report data (`revenue`, `bookings`, `quality`, `technicians`) |
| `GET` | `/api/admin/reports/:type/export` | `admin` | Streamed CSV export for report window |
| `GET` | `/api/admin/activity` | `admin` | Merged recent feed (bookings, users, tickets, key audits) |
| `GET` | `/api/admin/audit` | `admin` | Paginated `AuditLog` explorer (`?entity&action`) |
| `GET` | `/api/admin/search` | `admin` | Global bounded cross-entity search (`?q=`, max 5 per entity, `searchLimiter`) |
| `GET` | `/api/admin/services` | Staff | List services (supports pagination, search, category, `active`, `includeDeleted`) |
| `POST / PUT / PATCH / DELETE` | `/api/admin/services...` | `admin` | Create, update (+ Cloudinary cleanup), toggle active, soft delete, `:id/restore` |
| `GET` | `/api/admin/products` | `admin` | Paginated products + `lowStockCount` (`stock <= 5`) + `:id/restore` |
| `POST / PUT / DELETE` | `/api/products/add`, `/api/products/:id` | `admin` | Create, update, soft-delete product (+ audit + Cloudinary cleanup) |
| `GET` | `/api/admin/bookings` | Staff | Bookings list (legacy array or paginated + status counts; filterable by date/status/tech/search) |
| `GET` | `/api/admin/bookings/export` | Staff | Streamed filtered bookings CSV export |
| `GET` | `/api/admin/bookings/:id` | Staff | Booking detail + booking `AuditLog` timeline |
| `PATCH` | `/api/admin/bookings/:id/notes` | Staff | Update `internalNotes` |
| `PATCH` | `/api/admin/bookings/:id/status` | Staff | Atomic transition update + notifications + email |
| `PATCH` | `/api/admin/bookings/:id/assign` | Staff | Atomic technician assignment/reassignment + SMS/email/socket targeting |
| `POST` | `/api/admin/bookings/bulk` | Staff | Batch `assign` or `status` for up to 50 booking IDs with per-item results |
| `GET` | `/api/admin/providers` | Staff | Technicians list (`status`: `all/approved/pending/suspended`, counts) |
| `GET` | `/api/admin/providers/:id` | `admin` | Technician 360 profile + job stats & recent jobs |
| `POST` | `/api/admin/providers` | `admin` | Verified technician onboarding (requires ID + `documentsVerified: true`) |
| `PATCH` | `/api/admin/providers/:id/approval` | `admin` | Approve or pause technician (triggers socket approval/force-logout) |
| `GET` | `/api/admin/users` | Staff | Users list filtered by role/blocked/search |
| `GET` | `/api/admin/users/:id/360` | Staff | Customer 360 view (orders, lifetime spend, tickets) |
| `PATCH` | `/api/admin/users/:id/block` | `admin` | Block/unblock user (force-logs out blocked user's sockets) |
| `POST` | `/api/admin/staff/support` | `admin` | Create new `support` agent account |
| `GET` | `/api/admin/support/customers/search` | Staff | Quick caller lookup by phone/email (max 10) |
| `GET` | `/api/admin/support/customers/profile` | Staff | Caller profile + booking history |
| `POST` | `/api/admin/support/bookings/caller` | Staff | Phone desk booking (auto-creates customer record if new caller) |
| `GET` | `/api/admin/tickets`, `/api/tickets-admin/all` | Staff | Paginated ticket inbox with status/priority/search filters |
| `PATCH` | `/api/tickets-admin/:id/status` | Staff | Update ticket status & resolution note |
| `PATCH` | `/api/tickets-admin/:id/assign` | Staff | Assign ticket to staff agent (`assignedTo`) |

---

## 11. Operational Scripts, Configuration & Tests

### Environment Variables (`.env.example` & `config/env.js`)
- **Required**: `MONGO_URI` (`mongodb://` or `mongodb+srv://`), `JWT_SECRET` (min 16 chars).
- **Runtime / Security**: `PORT` (default `5000`), `NODE_ENV` (`development | production | test`), `CORS_ORIGINS`, `FRONTEND_URL`, `LOG_LEVEL`, `REQUEST_TIMEOUT_MS` (`25000`), `MAX_LOGIN_ATTEMPTS` (`8`), `LOGIN_LOCKOUT_MS` (`900000`), `RATE_LIMIT_API_MAX`, `ADMIN_DASHBOARD_CACHE_TTL_MS` (`45000`).
- **Optional Integrations**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `SMS_WEBHOOK_URL`, `SOCKET_REDIS_URL`.

### Maintenance & Benchmark Scripts (`backend/scripts/`)
All operational scripts enforce `assertLocalMongoUri(uri, allowOnlineFlag)` so they **refuse to run against non-local MongoDB clusters** unless explicitly passed `--i-approve-online`:
- `npm run indexes` (`scripts/create-indexes.js`): Prints planned schema indexes (`--dry-run`), checks `Customer` for duplicate emails/phones before index sync, then calls `model.createIndexes()` on all 7 models.
- `scripts/migrate-images-to-cloudinary.js`: Dry-run by default; finds `Service` and `Product` records referencing local `/uploads/` images and uploads them to Cloudinary when `--apply` is passed.
- `npm run test:load` (`scripts/load-smoke.js`): Seeds 150 local bookings in `mongodb://127.0.0.1:27017/servigo_load_test` and runs a 15-connection `autocannon` concurrency benchmark against `/api/admin/dashboard` and `/api/admin/bookings`.

### Automated Test Suite (`npm test` via Vitest)
- `tests/admin.api.test.js`: Verifies the full RBAC matrix across roles (`none`, `customer`, `technician`, `support`, `admin`), `/api/services/seed` & privileged password-reset guards, zero password-hash leaks, Zod/upload/NoSQL-injection 4xx handling, booking transition rules & concurrent double-assignment prevention (`409`), soft-delete integrity, IST dashboard/report math, malformed JSON `400`, thrown-route isolation, and DB disconnect `503`.
- `tests/cloudinary.upload.test.js`: Verifies mocked Cloudinary upload, local `/uploads` fallback when keys are omitted, non-admin `403`, magic-byte verification against disguised executables, MIME/5MB limit enforcement, and Cloudinary `publicId` cleanup on updates.
- `tests/socket.notifications.test.js`: Verifies Socket.IO handshake JWT/DB rejections, strict room isolation across booking create → assign → reassign → complete → cancel, spoofing resistance (`socket.emit("join", "role:admin")` ignored), offline DB notification persistence + REST mark-read, socket rate limiting, and immediate `session:force-logout` on account blocking.
