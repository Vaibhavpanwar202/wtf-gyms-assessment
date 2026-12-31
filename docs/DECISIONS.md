# Choices where the brief is silent

- **Idempotency keys** are scoped to the member. A missing key is `400 IDEMPOTENCY_KEY_REQUIRED`. A replay returns the
  original response even if the booking has changed since. A 404 does not use up the key.
- **Counts:** `confirmedCount` on a slot means seats taken (confirmed, checked in and no-show). The roster reports each
  status separately and leaves out cancelled bookings.
- **Boundaries:** cancel is allowed at exactly 60 minutes; check-in at exactly -15 and +20 minutes; no-show after +20.
- **Repeat requests:** cancelling a cancelled booking, or checking in twice, returns 200 with the unchanged booking.
  This lets Nginx safely retry on the other API copy.
- **Extra codes:** `NOT_FOUND` (404), `NOT_CONFIRMED` (409, check-in of a waitlisted or cancelled booking),
  `BAD_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED`. Unknown or missing member id is `FORBIDDEN`.
- **Promotion** does not re-check the plan: it was validated against the slot date when the member joined.
- **Extra endpoints:** `GET /api/gyms` and `GET /api/members` fill the dropdowns.
- **Live messages** are unauthenticated but carry only event type, slot id and member id. Real login should protect them.
- **`.env.example`** holds a local-only database password so the one-line start works. The database is not exposed.
