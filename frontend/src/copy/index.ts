import { BUSINESS_CONFIG } from "../config/business";

/**
 * Centralized UI copy, placeholders, helper texts, and error messages.
 * Structured cleanly so future localization (e.g. Hindi) requires only a dictionary swap.
 */
export const COPY = {
  placeholders: {
    loginIdentifier: "Email address or 10-digit mobile number",
    passwordEnter: "Enter your password",
    passwordMin8: "Minimum 8 characters",
    passwordConfirm: "Re-enter password",
    fullName: "Your full name",
    mobile10: "10-digit mobile number",
    emailSample: "you@servigo.me",
    agentEmailSample: "agent@servigo.me",
    techEmailSample: "technician@servigo.me",
    addressLine: "House no, street, landmark",
    addressWithArea: `House no, street, landmark, ${BUSINESS_CONFIG.city}`,
    issueNotes: "Describe the appliance issue, e.g. cooling low or water leak",
    upiReference: "12-digit UPI Ref / UTR (optional, 8-30 chars)",
    cancelReason: "Optional reason, e.g. rescheduling visit",
    reviewFeedback: "Share your experience with the technician",
    ticketSubject: "e.g. Technician arrival time update",
    ticketDetails: "Share details so our support team can assist quickly",
    faqSearch: "Search support topics, billing, or bookings",
    catalogSearch: "Search appliance services...",
    brandFilter: "Filter brands or appliances...",
    globalCommandSearch: "Search bookings, customers, technicians, services, or run action...",
    bookingTableSearch: "Search ID, service, customer, phone...",
    techSearch: "Search name, city, skill, phone...",
    peopleSearch: "Search name, phone, email...",
    ticketSearch: "Search subject or customer...",
    ticketResolution: "Write internal or customer-facing resolution note...",
    imageUrl: "Paste https://... or /assets/... image URL",
    skillsCsv: "e.g. AC Repair, Fridge, Geyser",
  },
  rotatingHomeSearchPrompts: [
    "Search Split AC servicing or gas check...",
    "Search refrigerator cooling or compressor care...",
    "Search front-load washing machine repair...",
    "Search RO purifier filter replacement...",
    "Search geyser or microwave inspection...",
  ],
  helpers: {
    passwordPolicy: "Use at least 8 characters. Avoid common words or your email/mobile number.",
    phone10Digits: "Enter a 10-digit Indian mobile number (+91 added automatically).",
    upiReference:
      "If you paid by UPI, enter your 8-30 character transaction ID / UTR. Our team verifies and confirms your payment.",
    upiAfterBooking:
      "Our team checks your UPI transaction ID and confirms payment on your booking.",
  },
  customerPaymentStatus: {
    paid: "Paid",
    cash: "Pay on visit",
    confirming: "Payment being confirmed",
  },
  errors: {
    reconnecting: "Reconnecting to ServiGo...",
    wakingServer: "Waking up ServiGo servers. This can take up to a minute after idle time.",
    networkOffline: "You appear to be offline. Showing saved information until connected.",
    genericRetry: "Something went wrong. Please retry.",
    unexpectedUi: "A screen section hit an unexpected issue. Tap retry to recover.",
  },
} as const;
