# Latest QA Summary

Captured 2026-12-14 for branch `refactor/structure`. This summary contains aggregate results only; generated reports and screenshots have been removed.

- Backend: 40/40 tests passed across 6 files after each completed backend move.
- Frontend TypeScript: passed before source changes.
- Frontend lint: passed with 10 existing warnings.
- API contract check: passed; 63 frontend calls matched to 85 backend routes.
- Production build: passed using Vite's ESM runner loader. Per-portal bundle totals: customer 87,906 bytes / 25,528 gzip; technician 48,089 / 13,938; support 308,937 / 82,649; admin 917,940 / 258,332. The customer graph contains no admin/technician code markers.
- Playwright: all projects could not complete because the local app and role test credentials were unavailable to the configured runner. No snapshot comparison was obtained.
- Lighthouse remains unavailable because Lighthouse CLI is not installed.

See [refactor baseline](../../refactor-baseline.md) for initial details and constraints.
