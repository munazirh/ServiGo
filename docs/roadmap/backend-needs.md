# ServiGo — Backend API Status & Remaining Future Needs (`docs/roadmap/backend-needs.md`)

All admin, support, technician, and customer portal screens run end-to-end against real backend endpoints. Notice several previously listed gaps were implemented during the backend hardening phases and are marked **Implemented** below; the remaining items remain clean future enhancements.

---

## Previously Identified Admin Items (Now Implemented)

| Feature Area | Endpoint | Status |
|---|---|---|
| **Services Soft Delete & Restore** | `DELETE /api/admin/services/:id`, `PATCH /api/admin/services/:id/restore` | Implemented |
| **Server-Side Pagination, Search & Sorting** | `GET /api/admin/bookings`, `GET /api/admin/users`, `GET /api/admin/providers`, `GET /api/admin/tickets` | Implemented |
| **Date-Range Dashboard & Period Comparison** | `GET /api/admin/dashboard?from&to&compare=true`, `GET /api/admin/reports/:type` | Implemented |
| **Booking Internal Notes & Audit Log** | `PATCH /api/admin/bookings/:id/notes` (`Booking.internalNotes`, `AuditLog`) | Implemented |
| **Bulk Booking Actions** | `POST /api/admin/bookings/bulk` | Implemented |
| **Admin Activity Feed** | `GET /api/admin/activity` | Implemented |
| **Technician Detail Summary** | `GET /api/admin/providers/:id` & signed KYC docs `GET /api/admin/providers/:id/document-url` | Implemented |
| **UPI Payment Reference & Technician Decline Reason** | `PATCH /api/bookings/:id/payment-reference`, `PATCH /api/technician/bookings/:id/action` (`declineReason`) | Implemented |

---

## Remaining Future Backend Enhancements

| Role / Portal | Feature Area | Needed Endpoint / Schema Change | Suggested Request / Response Shape |
|---|---|---|---|
| **Admin** | Workspace & SLA Settings Persistence | `GET /api/admin/settings` & `PUT /api/admin/settings` | `{ businessName, operatingCity, helplinePhone, warrantyDays, notifications }` (currently `BUSINESS_CONFIG` holds owner-confirmed defaults) |
| **Admin** | Support Agent Profile Edit / Removal | `PATCH /api/admin/staff/support/:id`, `DELETE /api/admin/staff/support/:id` | `PATCH { name, phone, email }` / soft-delete or role revoke -> `200 { user }` |
| **Technician / Customer** | Live In-Visit Tracking States (`on_the_way`, `in_progress`) | Extend `Booking.status` enum + technician transition action | `PATCH /api/technician/bookings/:id/action` `{ action: "en_route" \| "start_work" }` -> emits `booking:updated` |
| **Customer** | Self-Serve Slot Rescheduling | `PATCH /api/bookings/:id/reschedule` | Body `{ date, time }` (validates future IST slot on `pending \| assigned` booking) -> `200 { booking }` |
| **Customer** | Cross-Device Saved Addresses | `GET / POST / DELETE /api/customer/addresses` | Array `{ _id, label, fullName, phone, addressLine1, city, state, pincode, isDefault }` |
| **Customer** | Persistent Notification Preferences | `GET / PATCH /api/customer/preferences` | `{ soundEnabled: boolean, smsUpdates: boolean, emailUpdates: boolean }` |
