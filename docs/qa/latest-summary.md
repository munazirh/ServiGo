# Latest QA Summary

Captured 2026-12-14 for branch `refactor/structure`. This summary contains aggregate results only; generated reports and screenshots have been removed.

- Backend: 40/40 tests passed across 6 files after each completed backend move.
- Frontend TypeScript: passed before source changes.
- Frontend lint: passed with 10 existing warnings.
- API contract check: passed; 63 frontend calls matched to 85 backend routes.
- Playwright: all projects could not complete because the local app and role test credentials were unavailable to the configured runner. No snapshot comparison was obtained.
- Production bundle sizes and Lighthouse: unavailable because Vite build could not read outside the checkout in this sandbox and Lighthouse was not installed.

See [refactor baseline](../../refactor-baseline.md) for initial details and constraints.
