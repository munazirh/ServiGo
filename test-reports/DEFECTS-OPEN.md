# Open Defects & Pre-Deploy Notes (`DEFECTS-OPEN.md`)

**Open Critical / High / Medium Functional Defects:** **0**  
All 10 defects surfaced during the exhaustive QA pass (**DEFECT-001** through **DEFECT-010**) were fixed, regression-tested locally against `servigo_test`, and committed on `dev`.

---

## Deferred / Environmental Notes (Non-Blocking)

| Ref | Severity | Description | Why Not Changed / Mitigation |
|---|---|---|---|
| **ENV-001** | Info | `GET /api/services` & `CustomerHome` `390x844` CLS measured `0.0871` (< `0.10` Good threshold, vs `0.0003` desktop) due to async category/catalog hydration | Within Google Web Vitals `< 0.1` "Good" budget; static hero `<picture>` itself sets explicit `width`/`height` for `0` image shift. Future enhancement: SSR/ISR skeleton height reservations for catalog cards. |
| **ENV-002** | Info | 10 pre-existing ESLint warnings remain (`react-refresh/only-export-components`, `react-hooks/exhaustive-deps` in legacy files, TanStack Table `useReactTable` React Compiler warning) | Zero ESLint errors; all intentional/library warnings documented and verified behaviorally. |
| **ENV-003** | Info | Register endpoint (`POST /api/customer/register`) strips extra fields like `role: "admin"` via Zod default object parsing and creates a `"customer"` rather than returning HTTP `400` | Preserves backward compatibility with legacy clients that may send `role: "customer"`; `exhaustive.qa.test.js` explicitly asserts DB `role === "customer"` (zero privilege escalation). |
| **ENV-004** | Ops | Production online DB index creation (`npm run indexes -- --i-approve-online`) & Render env secrets verification must be run consciously at release time | `autoIndex` stays OFF in production; run dry-run index diff first before `--i-approve-online`. |
