# Refactor Baseline

Captured 2026-12-14 on branch `refactor/structure`, from the clean `dev` checkout before source changes. Test database target was verified as local `127.0.0.1/servigo_test`; no online database was contacted.

| Check | Baseline result |
| --- | --- |
| Backend `npm test` | PASS: 6 files, 40 tests passed (Vitest 5.1.2). |
| Frontend `tsc --noEmit` | PASS. |
| Frontend lint | PASS with 0 errors and 10 warnings. |
| `npm run check:contracts` | PASS: 63 frontend API calls matched against 85 backend routes; idempotency and central fetch invariants verified. |
| `npm run test:ui` | Attempted on all configured projects (184 tests discovered). Authentication setup failed because the app was not listening at `http://localhost:3000` and the required role credentials were not loaded by the Playwright config. The run was stopped after the setup failures; role dependent tests did not run. No snapshot comparison was obtained. |
| Production build / bundle sizes | After the initial sandbox failure, the Vite config was made ESM-safe and the runner loader was enabled. Baseline build passed before frontend source moves. Per-portal transitive chunks: customer 87,906 bytes / 25,528 gzip; technician 48,089 / 13,938; support 308,937 / 82,649; admin 917,940 / 258,332. The customer graph contains no admin/technician bundle markers. |
| Lighthouse, customer Home + admin Dashboard | Not run: Lighthouse CLI is not installed, and no local app server was available. |

## Additional observations

- Node: `v26.5.1`.
- MongoDB accepted a local TCP connection on port `27017`.
- The largest tracked files by bytes begin with `frontend/public/assets/servigo-technician.png` (1,600,009), service photos (~495–586 KB each), and screenshot artifacts (~341–460 KB each). Full listing is captured during Phase 1.
- Running the initial Playwright attempt updated `test-reports/backend-qa-cases.json` and created `test-reports/pw-exhaustive-latest.json`; both test-generated changes were reverted/removed. The checkout was clean before creating this baseline artifact.
- Lighthouse scores remain unavailable until the local app and Lighthouse CLI can run.
