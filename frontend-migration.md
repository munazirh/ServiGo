# Frontend Migration Notes (`frontend-migration.md`)

As requested, no frontend code was modified during backend hardening. Once ready to wire the Admin UI to server-side pagination and aggregations, replace the following client-side computations in `frontend/src/admin/`:

1. **Dashboard Overview (`DashboardScreen.tsx`)**
   - Current: Fetches full `/admin/bookings`, `/admin/users`, `/admin/providers`, `/admin/services`, `/products`, and `/tickets-admin/all`, then buckets/computes revenue, deltas, donut, funnel, heatmap, and workload in `useMemo`.
   - Upgrade: Call `GET /api/admin/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&compare=true`. Read `totals`, `deltas`, `timeSeries`, `statusBreakdown`, `funnel`, `topCategories`, `paymentSplit`, `needsAttention`, `unassignedToday`, `technicianWorkload`, and `demandHeatmap` directly from the cached backend aggregation response.

2. **Command Palette (`CommandPalette.tsx`) & Activity Feed**
   - Current: Filters loaded in-memory arrays client-side.
   - Upgrade: Query `GET /api/admin/search?q=<query>` (debounced 250ms, min 2 chars) and `GET /api/admin/activity?limit=20`.

3. **Bookings Table, Notes, Bulk Actions & CSV Export (`BookingsScreen.tsx`)**
   - Current: Client-side `@tanstack/react-table` pagination/filtering, session-only `internalNotes`, sequential per-row API loop on bulk assign/status, client Blob CSV builder.
   - Upgrade: Pass `?page&limit&status&technician&from&to&search&sort&order` to `GET /api/admin/bookings`; load timeline & audits via `GET /api/admin/bookings/:id`; persist dispatcher notes via `PATCH /api/admin/bookings/:id/notes`; dispatch bulk edits in one request via `POST /api/admin/bookings/bulk`; trigger streamed downloads from `GET /api/admin/bookings/export`.

4. **Services Soft Delete (`CatalogScreens.tsx`)**
   - Current: Delete button intentionally hidden for Services until backend support landed.
   - Upgrade: Enable `Delete` button with `ConfirmDialog` calling `DELETE /api/admin/services/:id` (soft delete).

5. **Customers 360 & Provider Detail (`PeopleScreens.tsx`, `TechniciansScreen.tsx`)**
   - Current: Matches customer bookings/tickets and technician stats from preloaded lists.
   - Upgrade: Load lazy per-drawer details from `GET /api/admin/users/:id/360` and `GET /api/admin/providers/:id`.

6. **Deep Reports (`ReportsScreen.tsx`)**
   - Current: Recomputes charts in browser from `/admin/bookings`.
   - Upgrade: Fetch `GET /api/admin/reports/{revenue|bookings|quality|technicians}?from=&to=&compare=true` per active tab and stream CSVs from `GET /api/admin/reports/:type/export`.
