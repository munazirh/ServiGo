# ServiGo Payments, Variable Pricing & Settlements API

All endpoints return the standard `{ success: false, code, message, requestId }` envelope on errors. Unless marked **Public**, routes require `Authorization: Bearer <jwt>`.

## 1. Configuration & Booking Payment Summary

| Method & Path | Roles | Description |
|---|---|---|
| `GET /api/payments/config` | Any authenticated | Returns `{ configured, keyId, webhookConfigured, qrEnabled, rules }` |
| `GET /api/bookings/:id/payment-summary` | Owner customer, assigned technician, admin, support | Full itemized `charges[]`, integer-paise `totals`, masked `payments[]`, `nextAction`, `paymentState` |
| `GET /api/payments/:id` | Booking participant / staff | Single payment details + `bookingSummary` (`history` included for staff only) |

## 2. Online Checkout, Verification & Webhooks

| Method & Path | Roles | Description |
|---|---|---|
| `POST /api/bookings/:id/payments/online` | Owner customer, assigned tech, admin | Idempotent (`Idempotency-Key`) order creation; supersedes stale `created`/`pending` attempts |
| `POST /api/payments/:id/verify` | Owner customer, assigned tech, admin | Verifies Checkout HMAC against stored DB `orderId`, fetches Razorpay status, handles mismatch `on_hold` |
| `POST /api/payments/:id/cancel` | Owner customer, assigned tech, admin | Marks `created`/`pending` attempt `cancelled` |
| `POST /api/payments/:id/fail` | Owner customer, assigned tech, admin | Marks `created`/`pending` attempt `failed` |
| `POST /api/payments/:id/recheck` | Booking participant / staff | Re-queries Razorpay Orders/Payments API (powers `"I paid, check status"` button) |
| `POST /api/webhooks/razorpay` | **Public** (HMAC signed) | Raw-body verified Razorpay webhook (`payment.captured`, `payment.failed`, `order.paid`, `refund.processed`) with `WebhookEvent` dedupe |

## 3. Variable Pricing & Final Amount

| Method & Path | Roles | Description |
|---|---|---|
| `POST /api/bookings/:id/charges` | Admin, assigned technician | Adds `extra_service`, `part`, `custom`, `discount`, or `adjustment` with mandatory `reason` (auto-applies within threshold or awaits customer approval) |
| `POST /api/bookings/:id/charges/:chargeId/respond` | Owner customer, admin | Body `{ decision: "approve" \| "decline", note? }`; updates totals and notifies technician/staff |
| `DELETE /api/bookings/:id/charges/:chargeId` | Admin, assigned tech (own non-base lines) | Soft-marks charge `removed` (immutable `base_service` returns `400 BASE_CHARGE_IMMUTABLE`) |
| `POST /api/bookings/:id/final-amount/confirm` | Admin, assigned technician | Confirms no `pending_customer_approval` charges remain and stamps `finalAmountConfirmedAt` |

## 4. Cash Verification, Pay-Links & Settlements

| Method & Path | Roles | Description |
|---|---|---|
| `POST /api/bookings/:id/payments/:paymentId/confirm-cash` | Owner customer, admin | `{ decision: "confirm" \| "dispute", note? }` |
| `POST /api/technician/bookings/:id/payments/cash` | Assigned technician | Records doorstep cash (`verifying`) + issues 4-digit customer code |
| `POST /api/technician/bookings/:id/payments/:paymentId/verify-cash-code` | Assigned technician | Verifies 4-digit code `{ code }` to mark cash `succeeded` |
| `POST /api/technician/bookings/:id/payments/online/link` | Assigned technician | Creates Razorpay order + signed JWT Pay-Link + scannable QR DataURL |
| `GET /api/technician/cash-summary` | Technician | `{ collectedPaise, settledPaise, cashInHandPaise, settlements, recentCash }` |
| `GET /api/pay-links/:token` | **Public** | Masked booking & order info for signed pay-link |
| `POST /api/pay-links/:token/verify` | **Public** | Verifies Checkout HMAC for pay-link checkout |
| `POST /api/pay-links/:token/fail` | **Public** | Records pay-link checkout dismissal/failure |

## 5. Admin & Support Ledger Management

| Method & Path | Roles | Description |
|---|---|---|
| `GET /api/admin/payments` | Admin, Support | Filterable paginated ledger (`status`, `method`, `needsReview`, `search`, `from`, `to`) |
| `GET /api/admin/payments/export` | Admin | Formula-safe streamed CSV export |
| `GET /api/admin/payments/reconciliation` | Admin, Support | Gateway readiness, `flagged` (`needsReview` / `on_hold`), `pendingOnline`, recent `WebhookEvent` rows |
| `POST /api/admin/payments/:id/recheck` | Admin, Support | Server-side Razorpay recheck |
| `POST /api/admin/payments/:id/refund` | Admin | Full/partial Razorpay or manual/cash refund with mandatory `reason` |
| `POST /api/admin/payments/:id/override` | Admin | Audited manual override `{ decision, reason >= 5 chars }` |
| `POST /api/admin/bookings/:id/payments/manual` | Admin | Records offline verified UPI/bank/cash receipt cleanly into `Payment` ledger |
| `GET /api/admin/technicians/cash-ledger` | Admin, Support | Per-technician collected, settled & cash-in-hand balances |
| `POST /api/admin/technicians/:id/cash-settlements` | Admin | Records cash handover settlement `{ amountPaise \| amountInr, note, date }` |
