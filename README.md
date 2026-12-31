# WTF Gyms slot booking

```sh
cp .env.example .env && docker compose up --build        # app: http://localhost:8080  (front desk: /#desk)
docker compose run --rm --build tests                    # all tests, in a separate wtf_test database
docker compose run --rm migrate node dist/seed.js --reset   # wipe bookings and reseed with fresh slot times
```

`docker compose down` keeps data (only `down -v` deletes it). Slot times are fixed at first seed, so reset before a demo.

**Architecture.** Browser → Nginx (serves the React build, balances) → `api1`, `api2` (Express, TypeScript) → PostgreSQL.
A `worker` marks no-shows every 10s. A one-shot `migrate` service runs migrations and the seed before the APIs start,
under advisory locks. React/Vite/Tailwind, `pg` with plain SQL (the locking stays visible), and `ws`.

**No overbooking.** Every booking, cancellation, check-in and no-show first locks the slot row (`SELECT … FOR UPDATE`),
so changes to one slot happen one at a time across all processes. Backed by a unique index (one active booking per member
and slot) and a deferrable exclusion constraint (unique waitlist positions).

**Idempotency.** In the booking transaction, `(member, key)` is inserted first. A simultaneous duplicate blocks on that
row, then returns the stored status and body. Same key with another slot: 422. Refusals are stored and replayed too.

**Waitlist promotion.** Cancel, promote the front of the queue while a seat is free, and shift positions, all in one
transaction under the slot lock.

**Live updates.** The writing transaction calls `pg_notify`, delivered only on commit. Both APIs `LISTEN` and push ids
over WebSocket; screens then re-read the state. Screens also re-read on every reconnect.

**What is verified.** 28 tests on real PostgreSQL 16 with two API instances; removing the slot lock makes four of them fail.
A browser run against two API processes, two workers and Nginx covered live updates, double-click, a lost response,
360px width, keyboard booking, stopping each API, and reconnection.

**Unfinished or unverified.** Docker was not available where this was built, so **the images and Compose file have never
been built or run**, including the data-survives-restart check, the pinned image tags, and Nginx's `resolve` option
(the local Nginx was older). No browser tests are committed. Idempotency keys are never purged.

**Next.** Run the Compose checks on a clean machine and add them to CI; real login; expire old idempotency keys;
rate limiting; pagination; metrics.

Choices where the brief was silent: [docs/DECISIONS.md](docs/DECISIONS.md). Webhook review: [review/](review/REVIEW.md).
