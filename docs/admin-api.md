# ServiGo Admin & Operations API Contract (`docs/admin-api.md`)

All `/api/admin/*` endpoints use unified JSON errors on failure:
```json
{
  "success": false,
  "code": "ERROR_CODE",
  "message": "Human readable explanation",
  "requestId": "uuid"
}
```
Paginated list endpoints return:
```json
{
  "data": [],
  "page": 1,
  "limit": 20,
  "total": 42,
  "totalPages": 3
}
```

> **Backward compatibility**: `GET /api/admin/bookings`, `/services`, `/providers`, and `/users` return bare arrays when called without `page`, `limit`, or `paginated=true` query parameters, preserving legacy frontend callers.

---

## 1. Health & Readiness
| Method | Path | Auth | Notes |
|---|---|---|---|
| `GET` | `/health` & `/api/health` | Public | Process alive check (`{ status: "ok", uptime }`) |
| `GET` | `/ready` & `/api/ready` | Public | MongoDB connection probe (`200` connected, `503` degraded) |

## 2. Dashboard, Analytics & Reports (Admin Only)
- **`GET /api/admin/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&compare=true`**
  - Role: `admin` (`403` for support/technician/customer).
  - Returns aggregation totals (`bookings`, `revenue`, `paidRevenue`, `pendingRevenue`, `completed`, `assigned`, `pending`, `cancelled`, `completionRate`, `avgOrderValue`, `newCustomers`, `totalCustomers`, `activeServices`, `approvedTechnicians`, `totalTechnicians`), `previous`, `deltas`, IST `timeSeries`, `statusBreakdown`, `funnel`, `topCategories`, `paymentSplit`, `needsAttention`, `unassignedToday`, `technicianWorkload`, and `demandHeatmap`.
  - Cached in memory per date range key for `45s` (`ADMIN_DASHBOARD_CACHE_TTL_MS`), invalidated automatically on booking/service/provider/product mutations.

- **`GET /api/admin/reports/:type?from=&to=&compare=true`**
  - Role: `admin`
  - `:type` enum: `revenue` | `bookings` | `quality` | `technicians`

- **`GET /api/admin/reports/:type/export?from=&to=`**
  - Role: `admin`
  - Streams `text/csv` directly from Mongo cursor (`Content-Disposition: attachment`).

## 3. Activity Feed, Audit Log & Global Search (Admin Only)
- **`GET /api/admin/activity?limit=25`** (`max 100`): Combined recent bookings, customer signups, tickets, and audit events.
- **`GET /api/admin/audit?page=1&limit=20&entity=&action=`**: Paginated immutable `AuditLog` entries (`actorId`, `actorRole`, `actorName`, `action`, `entity`, `entityId`, `before`, `after`, `meta.requestId`, `createdAt`). Secrets and PII hashes are never stored.
- **`GET /api/admin/search?q=<min 2 chars>`**: Rate-limited cross-entity prefix/regex search returning up to 5 hits each for `bookings`, `customers`, `technicians`, `services`, and `tickets`.

## 4. Bookings (`admin` + `support`)
- **`GET /api/admin/bookings?page=1&limit=20&status=&technician=&customer=&from=&to=&search=&sort=&order=`**
  - Paginated response includes `counts: { pending, assigned, completed, cancelled }`.
- **`GET /api/admin/bookings/export?status=&technician=&from=&to=&search=`**: Streamed CSV export respecting active filters.
- **`GET /api/admin/bookings/:id`**: Returns `{ booking, audits }` with `user`, `service` (including soft-deleted `isDeleted` flag), and `technician`.
- **`PATCH /api/admin/bookings/:id/notes`**: Body `{ internalNotes }` (max 1000 chars). Audited.
- **`PATCH /api/admin/bookings/:id/status`**: Body `{ status, reason? }`. Validates allowed transitions (`pending -> assigned|cancelled`, `assigned -> completed|cancelled|pending`; `completed` and `cancelled` are terminal) and updates atomically (`409` on concurrent edit).
- **`PATCH /api/admin/bookings/:id/assign`**: Body `{ technicianId }`. Validates approved/unblocked technician and applies atomic optimistic concurrency (`409 CONCURRENT_ASSIGNMENT` on race).
- **`POST /api/admin/bookings/bulk`**: Body `{ ids: string[] (1..50), action: "assign"|"status", technicianId?, status? }`. Returns `{ processed, succeeded, failed, results }`.

## 5. Services & Products (`admin`, soft delete enabled)
- **`GET /api/admin/services?page=1&limit=20&category=&active=&search=`**: Lists active & paused non-deleted services. `GET /services` read is allowed for `support`; mutations require `admin`.
- **`POST /api/admin/services`**: `{ name, description, category, price, etaMinutes?, image? }` -> `201 ServiceItem`.
- **`PUT /api/admin/services/:id`**: Partial update of explicit validated fields (`404` if soft-deleted).
- **`PATCH /api/admin/services/:id/toggle`**: Toggles `isActive`.
- **`DELETE /api/admin/services/:id`**: Soft-deletes (`isDeleted: true`, `isActive: false`, `deletedAt`) so existing bookings referencing the service continue resolving cleanly.
- **`PATCH /api/admin/services/:id/restore`**: Restores soft-deleted service.
- **`GET /api/admin/products?page=1&limit=20&lowStock=true|false&category=&search=`**: `admin` only, returns `lowStockCount` alongside paginated items.
- **`POST /api/products/add`**, **`PUT /api/products/:id`**, **`DELETE /api/products/:id`** (soft delete), **`PATCH /api/admin/products/:id/restore`**: Validated CRUD + audit logging.

## 6. Technicians, Customers 360 & Support Staff
- **`GET /api/admin/providers?page=1&limit=20&status=all|approved|pending|suspended&search=`** (`admin` + `support`)
- **`GET /api/admin/providers/:id`**: Detailed provider profile + computed job stats & recent jobs (`admin` only).
- **`POST /api/admin/providers`**: Onboards verified technician with document validation (`admin` only).
- **`PATCH /api/admin/providers/:id/approval`**: `{ isApproved: boolean }` (`admin` only, sanitized response).
- **`GET /api/admin/users?page=1&limit=20&role=&blocked=&search=`** (`admin` + `support`, passwords stripped).
- **`GET /api/admin/users/:id/360`**: Customer profile + `{ totalOrders, lifetimeSpend, lastBookingDate, totalTickets }` + `bookings` + `tickets` (`admin` + `support`).
- **`PATCH /api/admin/users/:id/block`**: `{ isBlocked: boolean }` (`admin` only, rejects blocking admins).
- **`POST /api/admin/staff/support`**: Creates `support` staff agent (`admin` only).

## 7. Support Tickets & Hardened Upload
- **`GET /api/admin/tickets?page=1&limit=20&status=&priority=&search=`** (`admin` + `support`)
- **`POST /api/admin/upload`**: Accepts `multipart/form-data` field `image` (`jpeg/jpg/png/gif/webp/pdf`, <=5MB). Stores with server-generated random filename and serves `/uploads/*` with `X-Content-Type-Options: nosniff`.
