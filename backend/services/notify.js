const Notification = require("../models/Notification");
const Customer = require("../models/customer");
const http = require("http");
const https = require("https");
const { getIO, disconnectUserSockets } = require("../services/socketServer");
const { logger } = require("../config/logger");
const {
  sendEmail,
  getBookingConfirmationEmail,
  getTechnicianAssignedEmail,
  getBookingCompletedEmail,
  getBookingCancelledEmail,
} = require("../utils/email");

function buildStandardNotificationPayload(doc) {
  return {
    id: String(doc._id),
    _id: String(doc._id),
    type: doc.type || "info",
    title: doc.title,
    message: doc.message,
    isRead: Boolean(doc.isRead),
    entity: doc.entity || { kind: "system", id: "" },
    deepLink: doc.deepLink || "",
    meta: doc.meta || {},
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function safeEmit(room, eventName, payload) {
  try {
    const io = getIO();
    if (!io || !room || !eventName) return;
    io.to(room).emit(eventName, payload);
  } catch (err) {
    logger.warn({ room, eventName, err: err?.message }, "Socket emit skipped due to error");
  }
}

async function createPortalNotification({
  recipientId,
  title,
  message,
  type = "info",
  entity,
  deepLink = "",
  meta = {},
}) {
  try {
    const doc = await Notification.create({
      recipient: recipientId,
      title,
      message,
      type,
      entity: entity || {
        kind: meta?.bookingId ? "booking" : meta?.ticketId ? "ticket" : "system",
        id: String(meta?.bookingId || meta?.ticketId || ""),
      },
      deepLink,
      meta,
    });

    safeEmit(`user:${String(recipientId)}`, "notification:new", buildStandardNotificationPayload(doc));
    return doc;
  } catch (err) {
    logger.warn({ recipientId: String(recipientId || ""), err: err?.message }, "createPortalNotification failed safely");
    return null;
  }
}

async function notifyUser({
  recipientId,
  title,
  message,
  type = "info",
  entity = { kind: "system", id: "" },
  deepLink = "",
  meta = {},
  socketEvent,
  socketPayload,
}) {
  if (!recipientId) return null;
  try {
    const doc = await createPortalNotification({
      recipientId,
      title,
      message,
      type,
      entity,
      deepLink,
      meta,
    });
    if (socketEvent) {
      safeEmit(`user:${String(recipientId)}`, socketEvent, socketPayload || { entity, meta });
    }
    return doc;
  } catch (err) {
    logger.warn({ recipientId: String(recipientId), err: err?.message }, "notifyUser failed safely");
    return null;
  }
}

async function notifyRoles({
  roles = ["admin", "support"],
  title,
  message,
  type = "info",
  entity = { kind: "system", id: "" },
  deepLink = "",
  meta = {},
  excludeUserId,
  domainEvent,
  domainPayload,
}) {
  try {
    const staffUsers = await Customer.find({
      role: { $in: roles },
      isBlocked: { $ne: true },
    })
      .select("_id role")
      .lean();

    const targets = staffUsers.filter(
      (u) => !excludeUserId || String(u._id) !== String(excludeUserId)
    );

    if (targets.length > 0 && title && message) {
      const docs = await Notification.insertMany(
        targets.map((u) => ({
          recipient: u._id,
          title,
          message,
          type,
          entity,
          deepLink,
          meta,
        })),
        { ordered: false }
      );
      for (const doc of docs) {
        safeEmit(
          `user:${String(doc.recipient)}`,
          "notification:new",
          buildStandardNotificationPayload(doc)
        );
      }
    }

    if (domainEvent) {
      for (const r of roles) {
        safeEmit(`role:${r}`, domainEvent, domainPayload || { entity, meta });
      }
    }
  } catch (err) {
    logger.warn({ roles, domainEvent, err: err?.message }, "notifyRoles failed safely");
  }
}

function forceLogoutUser(userId, reason) {
  disconnectUserSockets(userId, reason);
}

// SMS integration hook:
// 1) Set SMS_WEBHOOK_URL in env to integrate your provider endpoint.
// 2) If not configured, it logs message (safe local fallback).
async function sendSms({ phone, text }) {
  try {
    if (!phone || !text) return;

    if (!process.env.SMS_WEBHOOK_URL) {
      console.log(`[SMS MOCK] to ${phone}: ${text}`);
      return;
    }

    const payload = JSON.stringify({
      to: phone,
      message: text
    });

    await new Promise((resolve, reject) => {
      const url = new URL(process.env.SMS_WEBHOOK_URL);
      const client = url.protocol === "https:" ? https : http;

      const req = client.request(
        {
          hostname: url.hostname,
          port: url.port || (url.protocol === "https:" ? 443 : 80),
          path: `${url.pathname}${url.search || ""}`,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload)
          }
        },
        (res) => {
          res.on("data", () => {});
          res.on("end", resolve);
        }
      );

      req.on("error", reject);
      req.write(payload);
      req.end();
    });
  } catch (error) {
    console.error("SMS send error:", error.message);
  }
}

// Send booking confirmation email and SMS
async function sendBookingConfirmation({ customerEmail, customerName, customerPhone, serviceName, date, time, location, price, bookingId }) {
  const emailTemplate = getBookingConfirmationEmail({
    customerName,
    serviceName,
    date,
    time,
    location,
    price,
    bookingId: bookingId.toString()
  });
  
  const emailPromise = sendEmail({
    to: customerEmail,
    subject: emailTemplate.subject,
    html: emailTemplate.html,
    text: emailTemplate.text
  });

  const smsText = `ServiGo: Your ${serviceName} booking is confirmed for ${date} at ${time}. Location: ${location}. Price: ₹${price}. Thank you!`;
  const smsPromise = sendSms({ phone: customerPhone, text: smsText });

  await Promise.all([emailPromise, smsPromise]);
}

// Send technician assigned email and SMS
async function sendTechnicianAssigned({ customerEmail, customerName, customerPhone, serviceName, technicianName, technicianPhone, date, time, location, bookingId }) {
  const emailTemplate = getTechnicianAssignedEmail({
    customerName,
    serviceName,
    technicianName,
    technicianPhone,
    date,
    time,
    location,
    bookingId: bookingId.toString()
  });

  const emailPromise = sendEmail({
    to: customerEmail,
    subject: emailTemplate.subject,
    html: emailTemplate.html,
    text: emailTemplate.text
  });

  const smsText = `ServiGo: Technician ${technicianName} (${technicianPhone}) assigned for your ${serviceName}. Contact: ${technicianPhone}. Booking ID: ${bookingId}`;
  const smsPromise = sendSms({ phone: customerPhone, text: smsText });

  await Promise.all([emailPromise, smsPromise]);
}

// Send booking completed email and SMS
async function sendBookingCompleted({ customerEmail, customerName, customerPhone, serviceName, price, bookingId, ratingUrl }) {
  const emailTemplate = getBookingCompletedEmail({
    customerName,
    serviceName,
    price,
    bookingId: bookingId.toString(),
    ratingUrl
  });

  const emailPromise = sendEmail({
    to: customerEmail,
    subject: emailTemplate.subject,
    html: emailTemplate.html,
    text: emailTemplate.text
  });

  const smsText = `ServiGo: Your ${serviceName} service is completed. Final Price: ₹${price}. Thank you for choosing ServiGo!`;
  const smsPromise = sendSms({ phone: customerPhone, text: smsText });

  await Promise.all([emailPromise, smsPromise]);
}

// Send booking cancelled email and SMS
async function sendBookingCancelled({ customerEmail, customerName, customerPhone, serviceName, date, time, bookingId, reason }) {
  const emailTemplate = getBookingCancelledEmail({
    customerName,
    serviceName,
    date,
    time,
    bookingId: bookingId.toString(),
    reason
  });

  const emailPromise = sendEmail({
    to: customerEmail,
    subject: emailTemplate.subject,
    html: emailTemplate.html,
    text: emailTemplate.text
  });

  const smsText = `ServiGo: Your ${serviceName} booking (ID: ${bookingId}) for ${date} at ${time} has been cancelled. ${reason ? 'Reason: ' + reason : ''}.`;
  const smsPromise = sendSms({ phone: customerPhone, text: smsText });

  await Promise.all([emailPromise, smsPromise]);
}

module.exports = {
  createPortalNotification,
  notifyUser,
  notifyRoles,
  safeEmit,
  forceLogoutUser,
  buildStandardNotificationPayload,
  sendSms,
  sendBookingConfirmation,
  sendTechnicianAssigned,
  sendBookingCompleted,
  sendBookingCancelled,
};
