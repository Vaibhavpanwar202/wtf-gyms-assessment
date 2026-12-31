# Project audit (before implementation)

The starting point was the assessment PDF only. There was no existing repository, so there was
no working code, schema, container setup or test to preserve.

| Area | State at start |
|---|---|
| Completed features | None |
| Missing | Booking API, concurrency control, idempotency, waitlist, check-in, no-show worker, both screens, live updates, containers, seed, webhook review, tests, README |
| Bugs / security problems in our code | None (no code). The supplied payment webhook's problems are in `review/REVIEW.md` |
| Unclear in the PDF | Response body shapes beyond the booking fields, idempotency key scope, error codes for cases not listed. Choices are recorded in the README |

For the state after implementation, see "What is verified and what is not" in the README.

## Found and fixed during verification
- Nginx dropped the `Host` header on `/ws`, so the API rejected every browser WebSocket. API tests connect directly and
  did not catch it; the browser run did.
