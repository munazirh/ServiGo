# Booking drawer redesign report

## Changes
- Removed the repeated booking hero card and replaced it with a compact four-cell summary.
- Set desktop drawer width to 640px, kept the existing mobile sheet behavior, and made its header sticky.
- Prevented status and technician changes from terminal booking states; only forward status transitions are presented.
- Removed the ambiguous Verify/Reset row; verification time remains informational.
- Replaced the footer Close action with a single export action; the drawer close control remains in the header.
- Added a warning for completed bookings whose scheduled date is in the future.

## Data and decisions
No API fields or endpoints added. Customer 360 stats, audit timeline, notification history, step actors/timestamps, and staff capability context are unavailable in the current screen data, so these are not fabricated. Existing `BookingDrawerPaymentsPanel` remains responsible for payment totals, charges, transactions, refund and final amount actions.

## Screenshots
Not captured: no browser screenshot workflow was run. Use mocked/local data and mask names, phone numbers, addresses, and payment references before saving screenshots.

## Verification
Pending local typecheck and lint; no database access performed.
