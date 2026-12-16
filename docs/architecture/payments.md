# ServiGo Payments & Variable Pricing Architecture

## 1. Design Principles

1. **Integer Paise Everywhere**: All money values (`amountPaise`, `totals.*Paise`, `settlements.amountPaise`, `charges[].snapshotPricePaise`) are integer paise (`Math.round(inr * 100)`), eliminating floating-point rounding drift.
2. **Server-Authoritative Totals**: Payable and due amounts are recomputed strictly inside `recomputeBookingTotals(bookingId)` (`backend/services/bookingLedgerService.js`) from `Booking.charges[]` and the `Payment` collection. Client-submitted amounts never authorize online capture amounts.
3. **Two Distinct HMAC Verifications**:
   - **Checkout verification** (`POST /api/payments/:id/verify`): checks `HMAC-SHA256(storedOrderId + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)` using **our database `orderId`** (ignoring any client-supplied `order_id`), moves payment to `verifying`, then confirms capture status via server-side `razorpayGateway.fetchPayment()`.
   - **Webhook verification** (`POST /api/webhooks/razorpay`): verifies `HMAC-SHA256(rawRequestBuffer, RAZORPAY_WEBHOOK_SECRET)` with `crypto.timingSafeEqual`, deduplicates by `WebhookEvent.eventId` (90-day TTL unique index), and verifies currency `"INR"` + exact amount match (`amountReceivedPaise === payment.amountPaise`). Any mismatch routes cleanly to `on_hold` with `needsReview: true`.

## 2. State Machines & Forward-Only Guarantees

```
Payment.status:
  created ──> pending ──> verifying ──> succeeded ──> partially_refunded ──> refunded
                 │            │             ▲                 │
                 ▼            ▼             │                 ▼
           cancelled / failed / superseded ─┴─── (late webhook/recheck credit)
                 │            ▲
                 └──> on_hold ┘ (admin override / resolved capture)
```

- `canTransitionPayment(from, to)` rejects backwards regressions (e.g., an out-of-order `payment.failed` webhook cannot downgrade `succeeded` or `refunded`).
- Captured funds arriving late on a `failed`, `cancelled`, or `superseded` attempt **still credit the booking ledger** (`-> succeeded`) so real money collected is never silently discarded; `Booking.paymentState` transitions to `overpaid` if `paidPaise > payablePaise`.

## 3. Variable Pricing & Threshold Rules

- **Immutable Original Quote**: `Booking` creation seeds an immutable `base_service` line item in `charges[]` + `dueVersion: 1`.
- **Technician Extra Charges & Spare Parts**:
  - Within instant threshold (`max(TECH_AUTO_APPROVE_PAISE, basePaise * TECH_AUTO_APPROVE_PCT / 100)`): auto-applied immediately with customer notification.
  - Above threshold: enters `pending_customer_approval` (does **not** increase `duePaise` or allow `final-amount/confirm` until the customer approves or the line is removed).
- **Technician Discounts**: Gated by `MAX_TECH_DISCOUNT_PAISE` (`0` = admin only).
- **Completion Gate**: When `REQUIRE_PAID_BEFORE_COMPLETE=true` on ledger bookings, technicians cannot complete a job (`409 FINAL_AMOUNT_NOT_CONFIRMED` / `PAYMENT_INCOMPLETE`) until `duePaise === 0` and `finalAmountConfirmedAt` is recorded. Admins may bypass only with an explicit audited `overrideReason` (`>= 5` chars).

## 4. Cash Confirmation & Technician Settlements

- Technician cash entry creates a `Payment` (`method: "cash"`, `status: "verifying"`) with an optional 4-digit customer code (`cash.confirmCodeHash` hashed with SHA-256; plaintext code exposed ONLY to customer/admin viewers, never technician).
- Customer confirms via `"Yes, I paid ₹X"` (`POST /api/bookings/:id/payments/:paymentId/confirm-cash`) OR reads the 4-digit code to the technician (`POST /api/technician/bookings/:id/payments/:paymentId/verify-cash-code`). Disputes route to `on_hold` + `needsReview: true` and alert Support/Admin.
- **Cash in Hand**: `sum(succeeded cash payments collected by technician) - sum(CashSettlement)`.

## 5. Background Reconciliation & Real-Time Events

- `startReconciliationScheduler()` claims stale `pending`/`verifying`/`on_hold` online attempts older than `reconcileStaleSeconds` atomically via `reconcileLeaseUntil`, stops retrying after 24h (`needsReview: true`), and cleans up cleanly on graceful `SIGTERM`/`SIGINT`.
- `emitPaymentRealtime()` emits `payment:updated` and `booking:charges-updated` strictly to `user:<customerId>`, `user:<technicianId>` (if assigned), `role:admin`, and `role:support`.
