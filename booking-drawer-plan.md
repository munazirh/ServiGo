# Booking drawer implementation plan

## Component tree
- `BookingsScreen` owns selected booking, status/assignment actions, note draft persistence, CSV export, and opens the shared `Drawer`.
- `Drawer` provides modal semantics, focus trapping/restoration, Escape/backdrop close, dirty guard, and mobile swipe-to-close.
- `BookingDrawerPaymentsPanel` loads the payment summary and owns charges, manual payment, final amount confirmation, recheck, refund, and payment ledger UI.
- `Combobox`, `SelectInput`, `ConfirmDialog`, `GearLoader`, and `TextareaInput` are existing shared controls.

## Data flow and mutations
- Booking list/detail data is passed into `BookingsScreen` as `bookings`; selected row is resolved by ID.
- Booking assignment/status/legacy verification use `shared/services/api` helpers; charge/payment mutations and payment summary use `adminApi` and the central API client.
- Notes persist through `adminApi` from `BookingsScreen`; payment summary is fetched inside `BookingDrawerPaymentsPanel`.
- Existing booking fields include schedule, price/totals/payment state, status, customer, technician, address, and dispatcher note. Payment summary includes totals, charges, payments, and final amount confirmation. No new fields/endpoints were added.
- Audit activity, customer order/spend stats, technician availability/skills/job counts, notification history, and per-step actor timestamps are not supplied to this drawer and are omitted.

## Reuse vs rewrite
- Reuse shared Drawer, ConfirmDialog, Combobox, SelectInput, GearLoader, existing formatters, capability gating, API clients, and current payment summary flow.
- Remove the repeated hero summary and ambiguous payment reset UI; tighten drawer sizing, summary hierarchy, terminal-state status/assignment controls, and footer action.
- Follow-up work for tabs, unified audit timeline, and state-driven action matrix needs those data sources and dedicated fixtures before claiming complete parity.
