# Razorpay Payments & Billing Setup

ServiGo implements an **integer-paise ledger** backed by Razorpay Standard Checkout, raw-body webhook verification, background stale-payment reconciliation, variable pricing charges, and a verified Cash + Cash Settlement flow.

## 1. Environment Variables (`backend/.env`)

```env
# Required only when online checkout is active (omit or leave blank to disable gracefully)
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...

# Recommended in production / staging so webhooks confirm async bank/UPI captures
RAZORPAY_WEBHOOK_SECRET=...

# Enable only AFTER Razorpay support activates UPI Dynamic QR codes on your merchant account
RAZORPAY_QR_ENABLED=false

# Secret used to sign short-lived customer Pay-Links (min 16 chars; falls back to JWT_SECRET)
PAYMENT_LINK_SECRET=

# Variable pricing & cash verification defaults (integer paise for money)
TECH_AUTO_APPROVE_PAISE=20000
TECH_AUTO_APPROVE_PCT=20
MAX_TECH_DISCOUNT_PAISE=0
CASH_CONFIRM_TIMEOUT_MINUTES=10
REQUIRE_PAID_BEFORE_COMPLETE=true
CASH_CODE_ENABLED=true
PAYMENT_RECONCILE_INTERVAL_MS=60000
```

> **Graceful Degrade**: If `RAZORPAY_KEY_ID` or `RAZORPAY_KEY_SECRET` is missing, ServiGo starts cleanly without crashing, reports `configured: false` on `GET /api/payments/config`, hides/disables online checkout in the UI with a clear message, and keeps Cash on Visit + legacy manual verification working.

## 2. Razorpay Dashboard & Webhook Setup

1. Generate **Test API Keys** in the Razorpay Dashboard (**Account & Settings -> API Keys**). Put **Key ID** & **Key Secret** on the backend only (`RAZORPAY_KEY_ID` is sent to the browser only via authenticated config/order responses; secrets never leave Node).
2. Enable **Automatic Capture** on Orders (`payment_capture: 1` is also sent on order creation).
3. Configure a **Webhook** pointing to:
   - Primary endpoint: `https://<your-backend-host>/api/webhooks/razorpay`
   - Legacy alias: `https://<your-backend-host>/api/payments/razorpay/webhook`
4. Subscribe to events:
   - `payment.captured`
   - `payment.failed`
   - `order.paid`
   - `refund.processed`
   - `refund.created`
   - `qr_code.credited` (optional, if `RAZORPAY_QR_ENABLED=true`)
5. Copy the webhook signing secret into `RAZORPAY_WEBHOOK_SECRET`. ServiGo mounts `/api/webhooks/razorpay` with `express.raw({ type: "application/json" })` **before** `express.json()` so HMAC-SHA256 verification uses exact byte parity and compares signatures via `crypto.timingSafeEqual`.

## 3. Merchant Dynamic UPI QR vs Pay-Link QR Fallback

When a technician requests an on-site QR/link (`POST /api/technician/bookings/:id/payments/online/link`):
- If `RAZORPAY_QR_ENABLED=true`, ServiGo calls Razorpay's single-use fixed-amount UPI QR API (`close_by <= 2h`).
- If `RAZORPAY_QR_ENABLED=false` **or** Razorpay returns a feature-not-activated error, ServiGo seamlessly falls back to a signed Pay-Link URL (`/#/pay/:token`) rendered as a scannable local QR code pointing directly to Razorpay Checkout.

## 4. Database Indexes Rollout

Before running in production (`autoIndex` is OFF in production):

```bash
cd backend
MONGO_URI="<online_uri>" node scripts/ops/create-indexes.js --dry-run
MONGO_URI="<online_uri>" node scripts/ops/create-indexes.js --i-approve-online
```

## 5. Manual Tunnel Check in Local Dev

Use `ngrok` or `cloudflared tunnel --url http://localhost:5000` with **Test keys** only, paste `<tunnel-url>/api/webhooks/razorpay` into Razorpay Test Webhooks, and watch logs for `PAYMENT_SUCCEEDED` + `WebhookEvent` dedupe rows.
