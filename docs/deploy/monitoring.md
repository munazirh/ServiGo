# ServiGo Production Monitoring, Health & Alerting Guide

This guide covers recommended uptime probes, database alerts, hosting settings, and PII-scrubbed error tracking for ServiGo.

---

## 1. HTTP Liveness & Readiness Probes

| Endpoint | Purpose | Expected Response | Recommended Monitor |
| :--- | :--- | :--- | :--- |
| `GET /health` | Process liveness (does not query MongoDB) | `200 { "status": "ok", "uptime": ... }` | Render `healthCheckPath: /health` + external uptime ping (Better Stack / UptimeRobot every 60s) |
| `GET /ready` | Dependency readiness (checks `mongoose.connection.readyState === 1`) | `200 { "status": "ready", "db": "connected" }` or `503 { "status": "degraded", "db": "disconnected" }` | Dedicated monitor every 60s; **alert immediately on 2 consecutive `503` responses** |

> **Why separate `/health` and `/ready`?** Render restarts a service when `healthCheckPath` fails repeatedly. Pointing `render.yaml` to `/health` avoids cascading process restart loops during brief MongoDB Atlas network elections while `/ready` alerts operators to database connectivity problems.

---

## 2. Hosting & Instance Configuration (Render)

- **Use an Always-On Render instance (`Starter` or higher) for production**:
  - Render Free Tier spins down after inactivity (~15 min), causing multi-second cold starts, WebSocket disconnections, and loss of the in-memory `adminDashboardService` 45s cache and `socket.io` connection state.
  - Ensure `UV_THREADPOOL_SIZE=16` (configured in `render.yaml` and defaulted at top of `backend/index.js`) so concurrent cost-12 `bcrypt` logins run cleanly on worker threads without blocking the Node.js event loop.
  - Set `TRUST_PROXY=1` on Render (single reverse proxy hop in front of Node) so per-IP rate limiting and `loginGuard` see the real client IP.

---

## 3. MongoDB Atlas Alerts

Configure these alerts inside **MongoDB Atlas -> Project -> Alerts**:
1. **Connections % of Limit > 75%** for 5 minutes (pool starvation or connection leak check).
2. **Normalized System CPU / Process CPU > 80%** for 5 minutes.
3. **Query Targeting (`Scanned Objects / Returned`) > 1000** for 10 minutes (missing index regression).
4. **Replication Lag > 10s** or **No Primary Elected** (cluster failover visibility).
5. **Disk Space Free < 20%** on the cluster tier.

---

## 4. Optional Sentry Error Tracking (PII-Scrubbed)

Sentry is **disabled by default** and activates only when `SENTRY_DSN` (backend) or `VITE_SENTRY_DSN` (frontend) is configured.

- **Backend**: Configured in [backend/config/sentry.js](../../backend/config/sentry.js) with `sendDefaultPii: false`, scrubbing all request headers (`authorization`, `cookie`, `x-forwarded-for`), body fields (`password`, `token`, `otp`, `code`, `phone`, `email`, `address`, `aadhaarNumber`, `panNumber`), exception messages, and breadcrumbs before leaving the server. Captures unexpected HTTP `500` errors alongside `requestId`.
- **Frontend**: Configured in [frontend/src/utils/sentry.ts](../../frontend/src/utils/sentry.ts) with `sendDefaultPii: false`, `PortalErrorBoundary` capture, and regex/key scrubbing for emails, Indian phone numbers, JWTs, addresses, and OTP/Aadhaar fields.

### Suggested Alert Rules in Sentry
- **High-priority Slack/Email alert**: New issue in `environment: production` affecting `status: 500` or > 5 users in 5 minutes.
- **Spike alert**: Error event rate > 20 events / 5 minutes.
