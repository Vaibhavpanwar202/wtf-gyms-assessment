# WTF Gyms — Slot Booking System

A full-stack gym booking application for managing slot reservations, member check-ins, waitlists, and real-time updates.

Built with a focus on concurrency safety, reliable booking operations, and API availability.

## Implemented Features

- Member slot browsing and booking.
- Front-desk member check-in.
- Waitlist creation and automatic promotion after cancellation.
- Background no-show processing.
- Real-time updates using WebSockets.
- Idempotent booking operations.
- Two API instances behind Nginx for load balancing and failover.
- PostgreSQL-backed transaction and concurrency handling.

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Node.js, Express, TypeScript
- **Database:** PostgreSQL
- **Real-time:** WebSockets, PostgreSQL LISTEN/NOTIFY
- **Infrastructure:** Docker Compose, Nginx
- **Testing:** Automated tests

## Run Locally

**Requirements:** Docker and Docker Compose.

Clone the repository:

```bash
git clone https://github.com/Vaibhavpanwar202/wtf-gyms-assessment.git
cd wtf-gyms-assessment
```

Create the environment file:

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**Linux / macOS:**

```bash
cp .env.example .env
```

Start the application:

```bash
docker compose up --build
```

Open the application:

- **Member interface:** http://localhost:8080
- **Front-desk interface:** http://localhost:8080/#desk

## Tests

Run the automated test suite:

```bash
docker compose run --rm --build tests
```

**Latest verified result:** 28 tests passed across 3 test files.

Coverage includes booking rules, concurrency handling, and webhook behavior.

## Architecture Notes

- Nginx routes traffic to two API instances.
- PostgreSQL stores application data and coordinates cross-instance events.
- Database transactions and row-level locking protect concurrent booking operations.
- A background worker handles no-show processing.

## Known Gaps / Not Yet Implemented

The following improvements are outside the current implementation:

- User authentication and role-based access control.
- API rate limiting.
- Pagination for booking records.
- Production monitoring and application metrics.
- Automated CI pipeline.

## Project Status

Core booking, check-in, waitlist, real-time update, and API failover workflows have been implemented and manually verified.

The automated test suite passed all 28 tests in the latest local run.

This is a technical assessment project, not a production-hardened deployment.
## Reset seed data

```bash
docker compose run --rm migrate node dist/seed.js --reset
```
