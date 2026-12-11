# ServiGo Admin Panel — Backend API Gaps (`backend-needs.md`)

All admin screens currently operate strictly using the existing backend endpoints (client-side filtering, pagination, sorting, date-range aggregation, and analytics derivations). Below are backend endpoints/enhancements recommended when adding server-side scale or new persistence features:

| Feature Area | Needed Endpoint | Why It Matters | Suggested Request / Response Shape |
| --- | --- | --- | --- |
| **Services Delete** | `DELETE /api/admin/services/:id` | Currently `adminRoutes.js` supports `POST /services`, `PUT /services/:id`, and `PATCH /services/:id/toggle` (hide/activate), but has no delete route. UI hides Delete Services button until this exists. | `DELETE /api/admin/services/:id` (admin-only; guard or soft-delete if referenced by historical bookings) -> `200 { message: "Service deleted", id }` |
| **Server-Side Pagination, Search & Sorting** | `GET /api/admin/bookings?page=1&limit=20&status=&q=&from=&to=&techId=&sort=` and `GET /api/admin/users?page=1&limit=20&role=&status=&q=` | Client-side pagination/filtering loads full collections into memory; large booking/user volume needs server pagination & indexed search. | `200 { items: [...], total: number, page: number, limit: number }` |
| **Date-Range Analytics & Period Comparison** | `GET /api/admin/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&compareFrom=&compareTo=` | Currently `/admin/analytics` returns fixed all-time totals only; Dashboard & Reports compute ranged deltas client-side from `/admin/bookings`. | `200 { current: { revenue, bookings, completed, avgOrder, newCustomers }, previous: { ... }, series: [{ date, revenue, bookings }] }` |
| **Booking Internal Notes & Audit Log** | `PATCH /api/admin/bookings/:id/notes` | Admin booking drawer internal operator notes currently cannot persist without a dedicated field/route on `Booking`. | Body `{ note: string }` -> `200 { booking }` |
| **Bulk Booking Actions** | `PATCH /api/admin/bookings/bulk` | Bulk status change or bulk technician assignment currently loops single requests per selected booking ID. | Body `{ ids: string[], action: "assign" \| "status", technicianId?, status? }` -> `200 { updatedCount: number }` |
| **Admin Activity Feed** | `GET /api/admin/activity?limit=25` | Dashboard recent activity feed is synthesized chronologically from bookings/users/tickets timestamps rather than an explicit audit log. | `200 [{ _id, type, actorName, summary, targetId, createdAt }]` |
| **Workspace / Notification Settings** | `GET /api/admin/settings` & `PUT /api/admin/settings` | Admin Account settings preferences, operating hours, warranty days, and helpline configuration currently have no persistence route. | `200 { businessName, operatingCity, helplinePhone, warrantyDays, notifications: { ... } }` |
| **Technician Payouts & Ratings Summary** | `GET /api/admin/providers/:id/summary` | Technician profile drawer currently derives jobs done & completed revenue from bookings list client-side and lacks a consolidated payout/rating ledger. | `200 { jobsDone, completedRevenue, avgRating, reviewCount, recentJobs: [...] }` |
| **Support Agent Management** | `PATCH /api/admin/staff/support/:id` / `DELETE /api/admin/staff/support/:id` | Currently Admin can create support agents (`POST /api/admin/staff/support`) and block/unblock via `/users/:id/block`, but cannot edit or remove staff roles cleanly. | `PATCH` body `{ name, phone, email }` / `DELETE` -> `200 { user }` |

---

## Customer Portal — Backend Gaps

| Feature Area | Needed Endpoint / Schema Change | Why It Matters | Suggested Request / Response Shape |
| :--- | :--- | :--- | :--- |
| **Live In-Visit Booking States** | Extend `Booking.status` enum (`on_the_way`, `in_progress`) + technician status transition route | Currently `Booking.status` supports `pending \| assigned \| completed \| cancelled` (plus `technicianAction`). Customer stepper displays strictly real states (`Booked -> Assigned -> Completed`). | `PATCH /api/technician/bookings/:id/action` `{ action: "en_route" \| "start_work" }` -> emits `booking:updated` |
| **Customer Reschedule Flow** | `PATCH /api/bookings/:id/reschedule` | Currently customers must cancel pending bookings and create a new one; self-serve slot rescheduling improves UX. | Body `{ date, time }` (validates future IST slot on `pending \| assigned` booking) -> `200 { booking }` |
| **Saved Addresses Sync** | `GET / POST / DELETE /api/customer/addresses` | Saved addresses in Customer Account & Booking Wizard currently persist in browser `localStorage` across sessions on that device only. | Array `{ _id, label, fullName, phone, addressLine1, city, state, pincode, isDefault }` |
| **Customer Notification & Account Preferences** | `GET / PATCH /api/customer/preferences` | Alert chime & channel opt-ins currently live per-browser in `localStorage`. | `{ soundEnabled: boolean, smsUpdates: boolean, emailUpdates: boolean }` |

