# Razorpay Payments

ServiGo uses Razorpay Standard Checkout for UPI, cards, netbanking, wallets, EMI, and Pay Later methods enabled on the Razorpay account. The backend creates an INR order from the saved booking price, verifies Checkout's HMAC signature, fetches the payment from Razorpay, and marks the booking paid only after the payment is captured and the amount, currency, and order all match.

## Environment variables

Add these to `backend/.env` for local development and to the backend service environment in Render. Keep the key secret on the backend; only the public key ID is sent to Checkout.

```env
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
```

Use the test key pair for test mode. Replace the key ID and key secret with the live pair only after Razorpay account activation. These two backend keys are enough for checkout and callback verification; a webhook secret is not required.
Enable automatic payment capture in Razorpay so captured payments can be confirmed immediately by ServiGo.

## Optional webhook setup

Checkout works without webhooks. If you later choose to configure them, set a webhook secret in the backend and configure this endpoint in Razorpay for `payment.captured` and `payment.failed`:

```text
https://<your-backend-host>/api/payments/razorpay/webhook
```

The webhook secret must match `RAZORPAY_WEBHOOK_SECRET`. ServiGo verifies the signature against the raw request body before changing a booking. Without that optional secret, webhook events are safely ignored; the customer callback/API verification flow remains active.

## Payment flow

1. The customer selects Razorpay in the booking wizard. The backend saves the booking and creates an order using the server-side service price.
2. Razorpay Checkout lets the customer choose any method enabled for the account.
3. The customer callback is posted to the authenticated verification endpoint. The backend checks the signature and fetches the payment directly from Razorpay before updating the booking.
4. Admin booking details and reports show the verified method, payment ID, and paid status.

The API secret is never sent to the browser. The payment is not treated as paid based on the browser callback alone.
