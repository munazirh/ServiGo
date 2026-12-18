import type { BookingItem } from "../../types";
import { createRazorpayOrder, verifyRazorpayPayment } from "./api";

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: { name: string; email: string; contact: string };
  theme: { color: string };
  handler: (response: RazorpayResponse) => void;
  modal: { ondismiss: () => void };
}

interface RazorpayCheckout {
  open: () => void;
  on: (event: "payment.failed", callback: (response: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayCheckout;
  }
}

function loadRazorpayCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    const script = existing || document.createElement("script");
    script.addEventListener("load", () => (window.Razorpay ? resolve() : reject(new Error("Razorpay checkout could not start."))), { once: true });
    script.addEventListener("error", () => reject(new Error("Could not load Razorpay checkout. Check your connection and retry.")), { once: true });
    if (!existing) {
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

/**
 * Razorpay's hosted checkout is normally viewport-sized on mobile. If an
 * embedded webview reports a narrow checkout iframe, expand only that hosted
 * iframe to the visual viewport so the payment options remain usable.
 */
function fitRazorpayFrameToMobileViewport(): () => void {
  if (typeof window === "undefined" || window.innerWidth >= 768) {
    return () => {};
  }

  const applyViewportFit = () => {
    const vw = Math.round(window.visualViewport?.width || window.innerWidth);
    const vh = Math.round(window.visualViewport?.height || window.innerHeight);

    const container = document.querySelector<HTMLElement>(".razorpay-container");
    if (container) {
      container.style.position = "fixed";
      container.style.inset = "0px";
      container.style.width = `${vw}px`;
      container.style.maxWidth = "100vw";
      container.style.height = `${vh}px`;
      container.style.overflowX = "hidden";
    }

    const frame = document.querySelector<HTMLIFrameElement>(
      "iframe.razorpay-checkout-frame"
    );
    if (!frame) return;

    frame.style.position = "fixed";
    frame.style.left = "0px";
    frame.style.right = "0px";
    frame.style.top = "0px";
    frame.style.width = `${vw}px`;
    frame.style.minWidth = `${vw}px`;
    frame.style.maxWidth = `${vw}px`;
    frame.style.height = `${vh}px`;
    frame.style.margin = "0";
    frame.style.transform = "none";
    frame.style.boxSizing = "border-box";
  };

  applyViewportFit();
  const observer = new MutationObserver(() => applyViewportFit());
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["style", "class"],
  });
  window.addEventListener("resize", applyViewportFit);

  return () => {
    observer.disconnect();
    window.removeEventListener("resize", applyViewportFit);
  };
}

export async function payBookingWithRazorpay(
  booking: BookingItem,
  onOrderPrepared?: (orderId: string) => void
): Promise<BookingItem> {
  const order = await createRazorpayOrder(booking._id);
  onOrderPrepared?.(order.orderId);
  await loadRazorpayCheckout();
  if (!window.Razorpay) throw new Error("Razorpay checkout could not start. Please retry.");

  return new Promise((resolve, reject) => {
    let settled = false;
    let stopViewportFit = () => {};
    const cleanupFit = () => {
      stopViewportFit();
      stopViewportFit = () => {};
    };
    const fail = (reason: Error) => {
      if (settled) return;
      settled = true;
      cleanupFit();
      reject(reason);
    };
    const checkout = new window.Razorpay!({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: "ServiGo",
      description: `${booking.serviceName} booking`,
      order_id: order.orderId,
      prefill: {
        name: booking.address?.fullName || "",
        email: typeof booking.user === "object" ? booking.user.email || "" : "",
        contact: booking.address?.phone || (typeof booking.user === "object" ? booking.user.phone || "" : ""),
      },
      theme: { color: "#147a55" },
      handler: (response) => {
        void verifyRazorpayPayment(booking._id, response)
          .then(({ booking: verified }) => {
            if (settled) return;
            settled = true;
            cleanupFit();
            resolve(verified);
          })
          .catch((error: unknown) => fail(error instanceof Error ? error : new Error("Payment verification failed. Refresh your bookings to check status.")));
      },
      modal: {
        ondismiss: () => fail(new Error("Payment was cancelled. Your booking is saved as awaiting payment; you can retry from booking details.")),
      },
    });
    checkout.on("payment.failed", (response) => {
      fail(new Error(response.error?.description || "Payment failed. Your booking is saved as awaiting payment; please retry."));
    });
    checkout.open();
    stopViewportFit = fitRazorpayFrameToMobileViewport();
  });
}

export async function openRazorpayCheckoutSheet(input: {
  keyId: string;
  orderId: string;
  amountPaise: number;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
}): Promise<
  | {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }
  | { cancelled: true; reason: string }
> {
  await loadRazorpayCheckout();
  if (!window.Razorpay) {
    throw new Error("Razorpay checkout script could not start. Please retry.");
  }

  return new Promise((resolve) => {
    let settled = false;
    let stopViewportFit = () => {};
    const cleanupFit = () => {
      stopViewportFit();
      stopViewportFit = () => {};
    };
    const checkout = new window.Razorpay!({
      key: input.keyId,
      amount: input.amountPaise,
      currency: "INR",
      name: "ServiGo",
      description: input.description,
      order_id: input.orderId,
      prefill: {
        name: input.prefill?.name || "",
        email: input.prefill?.email || "",
        contact: input.prefill?.contact || "",
      },
      theme: { color: "#0a6c5b" },
      handler: (response: {
        razorpay_order_id?: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        if (settled) return;
        settled = true;
        cleanupFit();
        resolve({
          razorpay_order_id: response.razorpay_order_id || input.orderId,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          cleanupFit();
          resolve({ cancelled: true, reason: "Checkout dismissed before completion." });
        },
      },
    });
    checkout.on?.("payment.failed", (evt: { error?: { description?: string } }) => {
      if (settled) return;
      settled = true;
      cleanupFit();
      resolve({
        cancelled: true,
        reason: evt?.error?.description || "Payment was declined at Razorpay.",
      });
    });
    checkout.open();
    stopViewportFit = fitRazorpayFrameToMobileViewport();
  });
}
