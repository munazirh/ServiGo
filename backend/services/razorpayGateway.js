const crypto = require("crypto");
const Razorpay = require("razorpay");
const QRCode = require("qrcode");
const { isRazorpayConfigured, isWebhookConfigured, isQrEnabled } = require("../config/payments");
const { AppError } = require("../middleware/resilience");

const GATEWAY_TIMEOUT_MS = 12000;
let customGatewayAdapter = null;

function setRazorpayGatewayAdapter(adapter) {
  customGatewayAdapter = adapter || null;
}

function resetRazorpayGatewayAdapter() {
  customGatewayAdapter = null;
}

function getRazorpayClient() {
  if (!isRazorpayConfigured()) {
    throw new AppError(
      503,
      "ONLINE_PAYMENT_DISABLED",
      "Online payment is currently unavailable. Please pay via cash on visit or try again later."
    );
  }
  return new Razorpay({
    key_id: String(process.env.RAZORPAY_KEY_ID || "").trim(),
    key_secret: String(process.env.RAZORPAY_KEY_SECRET || "").trim(),
  });
}

function withTimeout(promise, label = "Razorpay request", ms = GATEWAY_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AppError(504, "GATEWAY_TIMEOUT", `${label} timed out. Please re-check status.`));
    }, ms);
    Promise.resolve(promise).then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function normalizeGatewayError(err, fallbackMsg = "Payment gateway request failed.") {
  if (err instanceof AppError) return err;
  const description =
    err?.error?.description ||
    err?.description ||
    err?.message ||
    fallbackMsg;
  const statusCode = Number(err?.statusCode || err?.status || 502);
  const safeStatus = statusCode >= 400 && statusCode < 500 ? 400 : 502;
  return new AppError(safeStatus, "RAZORPAY_GATEWAY_ERROR", String(description));
}

async function safeGetWithRetry(fn, label) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await withTimeout(fn(), label);
    } catch (err) {
      lastErr = err;
      const status = Number(err?.statusCode || err?.status || 0);
      if (status >= 400 && status < 500 && status !== 429) {
        throw normalizeGatewayError(err, `${label} failed`);
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  throw normalizeGatewayError(lastErr, `${label} failed`);
}

async function createOrder({ amountPaise, currency = "INR", receipt, notes = {} }) {
  const safePaise = Math.round(Number(amountPaise || 0));
  if (!Number.isInteger(safePaise) || safePaise < 100) {
    throw new AppError(400, "INVALID_PAYMENT_AMOUNT", "Minimum online payment amount is ₹1.");
  }

  if (customGatewayAdapter?.createOrder) {
    return withTimeout(
      customGatewayAdapter.createOrder({
        amountPaise: safePaise,
        currency,
        receipt: String(receipt),
        notes,
      }),
      "Razorpay createOrder"
    );
  }

  const client = getRazorpayClient();
  try {
    return await withTimeout(
      client.orders.create({
        amount: safePaise,
        currency,
        receipt: String(receipt).slice(0, 40),
        payment_capture: 1,
        notes,
      }),
      "Razorpay createOrder"
    );
  } catch (err) {
    throw normalizeGatewayError(err, "Could not create Razorpay order");
  }
}

async function fetchPayment(paymentId) {
  if (!paymentId) {
    throw new AppError(400, "PAYMENT_ID_REQUIRED", "Razorpay payment ID is required.");
  }
  if (customGatewayAdapter?.fetchPayment) {
    return safeGetWithRetry(() => customGatewayAdapter.fetchPayment(paymentId), "Razorpay fetchPayment");
  }
  const client = getRazorpayClient();
  return safeGetWithRetry(() => client.payments.fetch(String(paymentId)), "Razorpay fetchPayment");
}

async function fetchOrderPayments(orderId) {
  if (!orderId) {
    throw new AppError(400, "ORDER_ID_REQUIRED", "Razorpay order ID is required.");
  }
  if (customGatewayAdapter?.fetchOrderPayments) {
    return safeGetWithRetry(
      () => customGatewayAdapter.fetchOrderPayments(orderId),
      "Razorpay fetchOrderPayments"
    );
  }
  const client = getRazorpayClient();
  return safeGetWithRetry(
    () => client.orders.fetchPayments(String(orderId)),
    "Razorpay fetchOrderPayments"
  );
}

async function createRefund({ paymentId, amountPaise, notes = {}, speed = "normal" }) {
  const safePaise = Math.round(Number(amountPaise || 0));
  if (!Number.isInteger(safePaise) || safePaise < 100) {
    throw new AppError(400, "INVALID_REFUND_AMOUNT", "Minimum refund amount is ₹1.");
  }
  if (customGatewayAdapter?.createRefund) {
    return withTimeout(
      customGatewayAdapter.createRefund({ paymentId, amountPaise: safePaise, notes, speed }),
      "Razorpay createRefund"
    );
  }
  const client = getRazorpayClient();
  try {
    return await withTimeout(
      client.payments.refund(String(paymentId), {
        amount: safePaise,
        speed,
        notes,
      }),
      "Razorpay createRefund"
    );
  } catch (err) {
    throw normalizeGatewayError(err, "Could not process refund with Razorpay");
  }
}

async function createUpiQr({ amountPaise, name = "ServiGo", description = "", closeByUnix, notes = {} }) {
  if (!isQrEnabled()) {
    return { ok: false, featureNotEnabled: true, reason: "RAZORPAY_QR_DISABLED" };
  }
  const safePaise = Math.round(Number(amountPaise || 0));
  if (customGatewayAdapter?.createUpiQr) {
    try {
      const qr = await withTimeout(
        customGatewayAdapter.createUpiQr({
          amountPaise: safePaise,
          name,
          description,
          closeByUnix,
          notes,
        }),
        "Razorpay createUpiQr"
      );
      return { ok: true, qr };
    } catch (err) {
      return {
        ok: false,
        featureNotEnabled: true,
        reason: err?.error?.description || err?.message || "UPI QR unavailable",
      };
    }
  }
  const client = getRazorpayClient();
  try {
    const maxCloseBy = Math.floor(Date.now() / 1000) + 2 * 60 * 60;
    const boundedCloseBy = Math.min(Number(closeByUnix || maxCloseBy), maxCloseBy);
    const qr = await withTimeout(
      client.qrCode.create({
        type: "upi_qr",
        name: String(name || "ServiGo").slice(0, 80),
        usage: "single_use",
        fixed_amount: true,
        payment_amount: safePaise,
        description: String(description || "ServiGo doorstep service").slice(0, 180),
        close_by: boundedCloseBy,
        notes,
      }),
      "Razorpay createUpiQr"
    );
    return { ok: true, qr };
  } catch (err) {
    return {
      ok: false,
      featureNotEnabled: true,
      reason: err?.error?.description || err?.message || "UPI QR feature not activated on merchant account",
    };
  }
}

async function renderPayLinkQrDataUrl(url) {
  if (!url) return "";
  try {
    return await QRCode.toDataURL(String(url), {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
    });
  } catch {
    return "";
  }
}

function timingSafeHexEqual(a, b) {
  const left = Buffer.from(String(a || "").trim(), "utf8");
  const right = Buffer.from(String(b || "").trim(), "utf8");
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/**
 * Checkout HMAC verification MUST use our DB-stored orderId (never client-supplied orderId).
 */
function verifyCheckoutSignature({ storedOrderId, paymentId, signature, keySecret }) {
  const secret = String(keySecret ?? process.env.RAZORPAY_KEY_SECRET ?? "").trim();
  if (!secret || !storedOrderId || !paymentId || !signature) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${String(storedOrderId)}|${String(paymentId)}`)
    .digest("hex");
  return timingSafeHexEqual(expected, signature);
}

/**
 * Webhook HMAC verification over exact raw request bytes using RAZORPAY_WEBHOOK_SECRET.
 */
function verifyWebhookSignature({ rawBody, signature, webhookSecret }) {
  const secret = String(webhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? "").trim();
  if (!secret || !rawBody || !signature) return false;
  if (!isWebhookConfigured() && !webhookSecret) return false;
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return timingSafeHexEqual(expected, signature);
}

module.exports = {
  setRazorpayGatewayAdapter,
  resetRazorpayGatewayAdapter,
  createOrder,
  fetchPayment,
  fetchOrderPayments,
  createRefund,
  createUpiQr,
  renderPayLinkQrDataUrl,
  verifyCheckoutSignature,
  verifyWebhookSignature,
};
