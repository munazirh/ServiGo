# ServiGo Local QA, Load & Verification Guide (`docs/qa/qa-testing.md`)

All automated QA suites are strictly bound to local MongoDB (`mongodb://127.0.0.1:27017/servigo_test`) and refuse remote URIs.

## Prerequisites
- Local MongoDB running at `127.0.0.1:27017`.
- `.env.test` in repo root containing non-production credentials (`TEST_ADMIN_PASSWORD`, `TEST_SUPPORT_PASSWORD`, `TEST_TECH_PASSWORD`, `TEST_CUSTOMER_PASSWORD`, `MONGO_URI=mongodb://127.0.0.1:27017/servigo_test`).

## Commands

```powershell
# 1. Reseed local QA fixtures (refuses non-local URIs)
cd backend
node scripts/seed-test-fixtures.js

# 2. Run all 6 backend integration/security suites (sequential against servigo_test)
npm test

# 3. Run local HTTP + 500-Socket + 2,000-row benchmark (outputs test-reports/load-results.json)
node scripts/load/exhaustive-load.js

# 4. Run frontend contract check, typecheck, lint & production build
cd ../frontend
npm run check:contracts
npm run typecheck
npm run lint
npm run build
```

## Loader Showcase
Open `docs/loader-preview.html` directly in any browser to inspect all `GearLoader` sizes (`sm`, `md`, `lg`), dark-surface auto-invert mode, done-check state, and reduced-motion behavior.
