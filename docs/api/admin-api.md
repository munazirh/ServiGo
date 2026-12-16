# ServiGo Admin & Operations API Contract (`docs/api/admin-api.md`)

All `/api/admin/*` and `/api/auth/*` endpoints use unified JSON errors on failure:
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

> **Backward compatibility**: `GET /api/admin/bookings`, `/services`, `/providers`, `/users`, and `/api/bookings/me` return bare arrays when called without `page`, `limit`, or `paginated=true` query parameters, preserving legacy frontend callers.

---

## 1. Health & Readiness
| Method | Path | Auth | Notes |
|---|---|---|---|
| `GET` | `/health` & `/api/health` | Public | Process alive check (`{ status: "ok", uptime }`) — configured as `render.yaml` `healthCheckPath`. |
| `GET` | `/ready` & `/api/ready` | Public | MongoDB connection probe (`200` connected, `503` degraded) — for uptime monitoring. |

## 2. Authentication & Email OTP
- **`POST /api/auth/otp/request`**: `{ email, purpose: "signup_verify" | "password_reset" }`. Always returns uniform `200` (`{ success: true, message: "If this email can receive a code, we sent one.", cooldownSeconds: 60, expiresInSeconds: 600 }`) whether or not the account exists. Enforces 60s cooldown (`429 OTP_COOLDOWN` + `Retry-After`), 5/hr per email, and 20/hr per IP.
- **`POST /api/auth/otp/verify`**: `{ email, purpose, code }` (6 digits, 10m TTL, max 5 attempts).
  - For `signup_verify`: activates `emailVerified = true` and returns `{ message, token, user }`.
  - For `password_reset`: returns single-use `{ verified: true, resetToken, expiresInSeconds: 600 }`.
- **`POST /api/customer/register`**: Creates new customer with `emailVerified: false`, sends `signup_verify` OTP, returns `{ message, requiresEmailVerification: true, email, cooldownSeconds, expiresInSeconds }` (`201`, no JWT until verified).
- **`POST /api/customer/login`**: Supports verified customers/technicians/support/admin and grandfathered accounts (`emailVerified !== false`). Returns `403 EMAIL_NOT_VERIFIED` if an unverified signup attempts login. Rehashes legacy bcrypt hashes (`cost < 12`) to cost `12` transparently.
- **`POST /api/customer/reset-password`**: Requires `{ email, resetToken, newPassword }` (min 8 chars, strong password policy). Legacy `{ phone, newPassword }` payloads return `410 RESET_CONTRACT_DEPRECATED`. Revokes prior JWTs via `passwordChangedAt` + `tokenVersion`, deletes OTPs, and force-logs out active sockets.
- **Deprecated Auth Route**:
  - `GET /api/customer/profile` *(DEPRECATED — use `GET /api/customer/me`)*

## 3. Dashboard, Analytics & Reports (Admin Only)
- **`GET /api/admin/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&compare=true`**
  - Role: `admin` (`403` for support/technician/customer).
  - Returns aggregation totals including **`completedValue`** (`status === "completed"`), **`collectedVerified`** (`paymentStatus === "paid"` & `paymentVerifiedAt != null`), **`markedPaidUnverified`** (legacy `paymentStatus === "paid"` & `paymentVerifiedAt == null`), **`revenue`** (gross non-cancelled order value), `paidRevenue`, `pendingRevenue`, `completed`, `assigned`, `pending`, `cancelled`, `completionRate`, `avgOrderValue`, `newCustomers`, `totalCustomers`, `activeServices`, `approvedTechnicians`, `totalTechnicians`, `previous`, `deltas`, IST `timeSeries`, `statusBreakdown`, `funnel`, `topCategories`, `paymentSplit`, `needsAttention`, `unassignedToday`, `technicianWorkload`, and `demandHeatmap`.
  - Single-flight deduplication + `45s` in-memory cache (`ADMIN_DASHBOARD_CACHE_TTL_MS`), invalidated automatically on catalog/booking/provider mutations.
- **`GET /api/admin/reports/:type?from=&to=&compare=true`** (`type`: `revenue | bookings | quality | technicians`)
- **`GET /api/admin/reports/:type/export?from=&to=`**: Exempt from request timeout; streams CSV with Excel/Sheets formula neutralization (`csvCell`).
- **Deprecated Analytics Route**:
  - `GET /api/admin/analytics` *(DEPRECATED — use `GET /api/admin/dashboard`)*

## 4. Activity Feed, Audit Log & Global Search (Admin Only)
- **`GET /api/admin/activity?limit=25`** (`max 100`): Combined recent bookings, customer signups, tickets, and audit events.
- **`GET /api/admin/audit?page=1&limit=20&entity=&action=`**: Paginated immutable `AuditLog` entries. Secrets, Aadhaar, and private document URLs are redacted.
- **`GET /api/admin/search?q=<min 2 chars>`**: Rate-limited cross-entity prefix/regex search returning up to 5 hits each for `bookings`, `customers`, `technicians`, `services`, and `tickets`.

## 5. Bookings & Payments (`admin` + `support` + customer)
- **`POST /api/bookings`**: Supports `Idempotency-Key` header (unique per user+key with 24h TTL; same key+different body returns `409 IDEMPOTENCY_CONFLICT`). Price comes strictly from active server `Service.price`, and **`paymentStatus` always starts `"pending"`**.
- **`GET /api/bookings/me?page=1&limit=20`**: Customer's bookings with optional pagination.
- **`PATCH /api/admin/bookings/:id/payment`** *(Staff: `admin` + `support`)*: Body `{ paymentStatus: "paid"|"pending"|"failed", paymentMethod?, paymentNote? }`. Records `paymentVerifiedBy`, `paymentVerifiedAt`, and `paymentVerificationMethod: "staff_verified"`, writes `AuditLog`, clears dashboard cache, and notifies customer/staff rooms.
- **`PATCH /api/technician/bookings/:id/action`**: Supports `{ action: "accept"|"reject"|"complete", cashCollected?: boolean }`. Setting `cashCollected: true` on a `cash` booking transitions `paymentStatus` to `"paid"` with `paymentVerificationMethod: "cash_collected"`.
- **`GET /api/admin/bookings`**, **`GET /api/admin/bookings/export`** (timeout-exempt streamed CSV with formula neutralization), **`GET /api/admin/bookings/:id`**, **`PATCH /api/admin/bookings/:id/notes`**, **`PATCH /api/admin/bookings/:id/status`**, **`PATCH /api/admin/bookings/:id/assign`**, **`POST /api/admin/bookings/bulk`**.

## 6. Services & Products (`admin`, soft delete enabled)
- **`GET /api/admin/services?page=1&limit=20&category=&active=&search=`**, **`POST /api/admin/services`**, **`PUT /api/admin/services/:id`**, **`PATCH /api/admin/services/:id/toggle`**, **`DELETE /api/admin/services/:id`**, **`PATCH /api/admin/services/:id/restore`**.
- **`GET /api/admin/products?page=1&limit=20&lowStock=true|false&category=&search=`**, **`PUT /api/products/:id`**, **`DELETE /api/products/:id`**, **`PATCH /api/admin/products/:id/restore`**.
- **Deprecated Product Route**:
  - `POST /api/products/add` *(DEPRECATED — prefer standardized `/api/products` naming in future major versions; retained for compatibility)*

## 7. Technicians (Private Docs & Aadhaar Masking), Customers 360 & Staff
- **`GET /api/admin/providers?page=1&limit=20&status=all|approved|pending|suspended&search=`** (`admin` + `support`) & **`GET /api/admin/providers/:id`** (`admin`): Masks Aadhaar (`XXXX-XXXX-1234`) and strips raw document URLs, returning `{ hasIdProof, hasSkillCertificate, hasDocument }`.
- **`POST /api/admin/uploads/document?docType=id_proof|certificate`** (`admin` only): Uploads private ID proofs/certificates to Cloudinary `authenticated` storage (or non-public `private_uploads` in dev/test; `503 IMAGE_STORAGE_NOT_CONFIGURED` if Cloudinary is unset in production).
- **`GET /api/admin/providers/:id/document-url?doc=idProof|certificate`** (`admin` only): Generates a short-lived signed URL (`120s` TTL) for private/legacy technician verification documents and audits access.
- **`POST /api/admin/providers`**, **`PATCH /api/admin/providers/:id/approval`**, **`GET /api/admin/users`**, **`GET /api/admin/users/:id/360`**, **`PATCH /api/admin/users/:id/block`**, **`POST /api/admin/staff/support`**.

## 8. Support Tickets & Image Upload
- **`GET /api/admin/tickets?page=1&limit=20&status=&priority=&search=`** (`admin` + `support`)
- **`POST /api/admin/uploads/image?kind=services|products|avatars`** (`admin` only): Streams images via Cloudinary (`503 IMAGE_STORAGE_NOT_CONFIGURED` in production when unconfigured; local `/uploads` fallback strictly in development/test).
- **Deprecated Ticket & Upload Routes**:
  - `GET /api/tickets-admin/all` *(DEPRECATED — use `GET /api/admin/tickets`)*
  - `POST /api/admin/upload` *(DEPRECATED — use `POST /api/admin/uploads/image` for public catalog media or `POST /api/admin/uploads/document` for technician verification files)*

## 9. Payments Ledger, Variable Pricing & Technician Settlements
See [docs/api/payments-api.md](./payments-api.md) for the complete request/response contract:
- **`GET /api/admin/payments`**, **`GET /api/admin/payments/export`**, **`GET /api/admin/payments/reconciliation`**, **`GET /api/admin/payments/:id`**, **`POST /api/admin/payments/:id/recheck`** (`admin` + `support`)
- **`POST /api/admin/payments/:id/refund`**, **`POST /api/admin/payments/:id/override`**, **`POST /api/admin/bookings/:id/payments/manual`** (`admin` only)
- **`GET /api/admin/technicians/cash-ledger`** (`admin` + `support`) & **`POST /api/admin/technicians/:id/cash-settlements`** (`admin` only)
- **`PATCH /api/admin/bookings/:id/status`**: Ledger bookings enforce paid + `finalAmountConfirmedAt` before marking `completed` unless `overrideReason` (`>= 5` chars) is supplied (audited).

