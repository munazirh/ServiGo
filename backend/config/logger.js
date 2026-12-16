const crypto = require("node:crypto");
const pino = require("pino");
const pinoHttp = require("pino-http");

const logger = pino({
  level: process.env.NODE_ENV === "test" ? "silent" : process.env.LOG_LEVEL || "info",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.body.password",
      "req.body.newPassword",
      "req.body.token",
      "req.body.resetToken",
      "req.body.otp",
      "req.body.code",
      "req.body.codeHash",
      "req.body.aadhaarNumber",
      "req.body.panNumber",
      "req.body.idProofUrl",
      "req.body.skillCertificateUrl",
      "req.body.razorpay_signature",
      "req.body.signature",
      "req.body.confirmCode",
      "req.body.code",
      "req.headers.x-razorpay-signature",
      "*.password",
      "*.newPassword",
      "*.token",
      "*.resetToken",
      "*.otp",
      "*.code",
      "*.codeHash",
      "*.confirmCode",
      "*.confirmCodeHash",
      "*.signature",
      "*.razorpay_signature",
      "*.vpa",
      "*.key_secret",
      "*.aadhaarNumber",
      "*.panNumber",
      "*.idProofUrl",
      "*.skillCertificateUrl",
      "password",
      "newPassword",
      "token",
      "resetToken",
      "otp",
      "code",
      "codeHash",
      "confirmCode",
      "confirmCodeHash",
      "signature",
      "secret",
      "mongoUri",
      "idProofUrl",
      "skillCertificateUrl",
    ],
    censor: "[REDACTED]",
  },
  base: { service: "servigo-backend" },
});

const requestLogger = pinoHttp({
  logger,
  genReqId(req, res) {
    const incoming = req.headers["x-request-id"];
    const id =
      typeof incoming === "string" && incoming.length > 0 && incoming.length <= 64
        ? incoming
        : crypto.randomUUID();
    res.setHeader("x-request-id", id);
    return id;
  },
  customProps(req) {
    return {
      userId: req.user?.id || undefined,
      role: req.user?.role || undefined,
    };
  },
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        remoteAddress: req.ip,
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      };
    },
  },
});

module.exports = { logger, requestLogger };
