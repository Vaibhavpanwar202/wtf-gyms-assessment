# WTF Gyms — Slot Booking System

A full-stack gym slot booking application designed to manage member reservations, front-desk check-ins, waitlists, and real-time booking updates.

The system uses a horizontally scalable API architecture with PostgreSQL-backed transaction safety to prevent duplicate bookings and slot overbooking across multiple API instances.

## Features

- **Member Booking:** View available gym slots and reserve a spot.
- **Front-Desk Check-in:** Check in members against their active bookings.
- **Waitlist Management:** Automatically promote the next eligible member when a booking is cancelled.
- **No-show Handling:** Background worker processes no-show bookings.
- **Real-time Updates:** WebSocket-based updates keep the application synchronized.
- **API Redundancy:** Two API instances run behind Nginx for load balancing and failover.
- **Idempotent Requests:** Prevent duplicate operations when clients retry requests.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| Real-time Communication | WebSockets, PostgreSQL LISTEN/NOTIFY |
| Reverse Proxy | Nginx |
| Containerization | Docker, Docker Compose |
| Testing | Automated test suite with PostgreSQL |

## System Architecture

```text
             Browser
                |
              Nginx
                |
          +-----+-----+
          |           |
        API 1       API 2
          |           |
          +-----+-----+
                |
            PostgreSQL
                |
          Background Worker
```

- Nginx serves the frontend and distributes API traffic.
- Both API instances communicate with PostgreSQL.
- PostgreSQL handles persistent data and cross-instance event notifications.
- The background worker processes no-show bookings.

## Data Integrity and Concurrency

The booking system is designed to handle concurrent requests safely.

- **Transaction Safety:** Slot-level row locking using `SELECT ... FOR UPDATE` prevents concurrent operations from overbooking a slot.
- **Database Constraints:** Unique and exclusion constraints protect booking and waitlist integrity.
- **Idempotency:** Repeated requests with the same idempotency key return the stored result instead of creating duplicate operations.
- **Atomic Waitlist Promotion:** Cancellation and waitlist promotion are handled within a database transaction.
- **Cross-instance Updates:** PostgreSQL notifications allow API instances to broadcast committed changes through WebSockets.

## Getting Started

### Prerequisites

- Docker
- Docker Compose

### Run the Application

Clone the repository:

```bash
git clone https://github.com/Vaibhavpanwar202/wtf-gyms-assessment.git
cd wtf-gyms-assessment
```

Create the environment file:

```bash
cp .env.example .env
```

Build and start the application:

```bash
docker compose up --build
```

Open the application:

- Member interface: http://localhost:8080
- Front-desk interface: http://localhost:8080/#desk

### Run Automated Tests

```bash
docker compose run --rm --build tests
```

The test suite covers booking rules, concurrency handling, and webhook behavior.

### Reset and Reseed Data

```bash
docker compose run --rm migrate node dist/seed.js --reset
```

**Note:** This resets booking data and reseeds the database with fresh slot times.

## Verification

The following checks were performed:

- All 28 automated tests passed.
- Docker Compose services started and reported healthy.
- Member booking and front-desk check-in were manually verified.
- Waitlist creation and cancellation were verified.
- Automatic waitlist promotion was verified.
- API failover was checked by stopping one API instance while keeping the application accessible.

## Future Improvements

- Authentication and role-based access control.
- API rate limiting.
- Pagination for booking records.
- Monitoring and application metrics.
- Automated CI pipeline.

## Repository Structure

The repository contains the frontend, backend services, database migrations, automated tests, Docker configuration, and project documentation.

---

**WTF Gyms Slot Booking System**  
Full-stack technical assessment project.