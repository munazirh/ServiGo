# ServiGo Local Load, Scale & Socket Benchmark Report

**Target:** Local Express 5 + Socket.IO server against local MongoDB `127.0.0.1:27017/servigo_test`  
**Benchmark Script:** `backend/scripts/load/exhaustive-load.js` (generated `test-reports/load-results.json`)  
**MongoDB Slow-Query Profiler (`slowms >= 100`):** **0 slow queries recorded across all scenarios**

---

## Latency, Throughput & Error Summary

| Scenario | Requests | Mean RPS | p50 (ms) | p95 (ms) | p99 (ms) | Non-2xx | Errors | RSS / Heap (MB) | Notes |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| `READ /api/services` | 12,472 | 1,559 | 17 | 29 | 32 | 0 | 0 | 362.4 / 168.8 | 30 conc, 8s |
| `READ /api/products` | 10,226 | 1,278 | 21 | 33 | 36 | 0 | 0 | 341.1 / 108.4 | 30 conc, 8s |
| `READ /api/bookings/me` | 3,422 | 428 | 68 | 95 | 106 | 0 | 0 | 354.1 / 166.7 | Paginated `page=1&limit=20` |
| `READ /api/notifications/me` | 9,539 | 1,192 | 24 | 32 | 35 | 0 | 0 | 357.2 / 117.1 | 30 conc, 8s |
| `READ /api/admin/dashboard` | 10,360 | 1,295 | 12 | 27 | 121 | 0 | 0 | 363.5 / 144.0 | Single-flight cache verified |
| `READ /api/admin/bookings (filtered)` | 2,395 | 299 | 83 | 102 | 110 | 0 | 0 | 325.1 / 144.0 | Status + search index scan |
| `READ /api/admin/search` | 12,205 | 1,526 | 14 | 52 | 56 | 11,705 | 0 | 360.0 / 90.8 | Expected: `searchLimiter` caps 500 req/min (`429`) |
| `READ /api/admin/reports/revenue` | 8,307 | 1,038 | 17 | 30 | 33 | 0 | 0 | 367.6 / 175.8 | 20 conc, 8s |
| `STREAM /api/admin/bookings/export` | 1,460 | 243 | 36 | 63 | 75 | 0 | 0 | 344.2 / 148.7 | `heapDeltaMb: -27.15` (streaming flat memory) |
| `WRITE Login Burst (cost 12, 20 conc)` | 40 | 13 | 1,210 | 1,269 | 1,291 | 0 | 0 | 344.7 / 151.1 | `bcrypt` cost 12 native C++ binding |
| `WRITE Login Burst (cost 12, 50 conc)` | 100 | 33 | 66 | 1,511 | 1,540 | 52 | 0 | 344.8 / 63.5 | Overload gate `MAX_CONCURRENT_BCRYPT=24` returned clean `503 AUTH_BUSY` for burst >24 |
| `WRITE Booking Idempotent Dedupe` | 4,876 | 975 | 15 | 19 | 21 | 0 | 0 | 345.3 / 84.5 | **1** row created across 4,876 concurrent requests |
| `RACE Concurrent Booking Assign (15 conc)` | 15 | 75 | 0 | 0 | 0 | 14 | 0 | — | Atomic `findOneAndUpdate`: **1** succeeded, **14** conflicted (`409`) |
| `FLOOD OTP Cooldown Rate Limit (8 seq)` | 8 | 40 | 0 | 0 | 0 | 7 | 0 | — | Statuses `200,429,429,429,429,429,429,429` |
| `MIXED 200 Concurrent Connections` | 6,597 | 550 | 258 | 926 | 1,160 | 0 | 0 | 527.6 / 146.6 | 12s mixed catalog + bookings + admin + tech |
| `SOAK Steady Admin/API Load` | 6,139 | 307 | 381 | 459 | 669 | 0 | 0 | 481.9 / 262.8 | 20s sustained at 120 conc, zero errors |
| `SCALE 2,000 Bookings Paginated Read` | 1,823 | 304 | 79 | 117 | 132 | 0 | 0 | 457.3 / 242.2 | Over 2,000 live booking documents |
| `SCALE 2,000 Bookings Streaming CSV Export` | 256 | 51 | 186 | 321 | 329 | 0 | 0 | 459.1 / 256.6 | Clean streamed download over 2,000 rows |
| `SOCKETS 500 Concurrent + Reconnect Storm` | 500 | 500 | — | — | — | 0 | 0 | `+32.65 MB` delta | **500/500** concurrent connected across 120 distinct users (`MAX_SOCKETS_PER_USER=5`), `fanoutReceived=1`, reconnect storm **100/100** |

---

## Key Bottleneck Findings & Production Recommendations

1. **Bcrypt Cost 12 CPU Ceiling:** Native `bcrypt` handles 20 concurrent logins with `0` errors (`p95 = 1,269ms`, bounded by CPU cores). Above 24 parallel logins (`50 conc`), `withConcurrencyGate` intentionally rejects excess bursts with HTTP `503 AUTH_BUSY` + `Retry-After` so the Node event loop stays responsive for API reads and bookings (`0%` error rate on concurrent reads).
2. **Search & OTP Rate Limiters Verified Under Load:** `/api/admin/search` (`500 req/min` cap) and `/api/auth/otp/request` (`60s` email cooldown) enforced `429` cleanly without crashing or dropping legitimate traffic.
3. **Production Hosting Sizing:**
   - **Render Web Service:** Recommend upgrading from Free (sleeps on idle -> ~30s cold start, handled gracefully by `AppBootLoader` messaging and 503 auto-retry) to at least **Starter / Standard (512 MB–2 GB RAM, Always-On)** when serving active daily traffic.
   - **Multi-Instance Scaling:** If scaling beyond 1 Render instance, configure `SOCKET_REDIS_URL` (`@socket.io/redis-adapter`) and move `adminDashboardService` cache to Redis (noted in `docs/deploy/monitoring.md`).
