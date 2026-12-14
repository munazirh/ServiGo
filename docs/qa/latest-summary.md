# Latest QA Summary

Captured 2026-12-14 for branch `refactor/structure`. This summary contains aggregate results only; generated reports and screenshots have been removed.

- Backend: 40/40 tests passed across 6 files after each completed backend move.
- Frontend TypeScript: passed after the admin search, hero, and CI changes.
- Frontend lint: passed with 10 existing warnings; backend ESLint passed with 10 warnings.
- API contract check: passed; 63 frontend calls matched to 85 backend routes.
- Backend: 40/40 tests passed across 6 files after the latest changes.
- Production build and bundle guard: passed. Customer 87,906 bytes raw; technician 48,089; support 309,271; admin 918,274. Support/admin each grew by 334 intentional bytes for the stable clear control. Customer bundle still has no admin/technician markers.
- Playwright smoke: guest customer home passed (1/1) against the production preview. The full run discovered 189 tests: 3 passed, 13 failed, 25 skipped, and 148 did not run. Role setup did not reach authenticated admin state in this local fixture; responsive checks also reported blocked network resource requests, and the existing 360px visual snapshot differed. No updated snapshots were written.
- Lighthouse remains unavailable because Lighthouse CLI is not installed.

The admin search caret regression test was added to the authenticated admin UI suite, but could not run here because the local admin role setup did not reach the admin workspace.

See [refactor baseline](../roadmap/refactor-baseline.md) for initial details and constraints.
