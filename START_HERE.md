# WTF Gyms – Technical Assessment

## Project Overview

This project is a gym class booking and management system built for the WTF Gyms technical assessment.

It supports member bookings, class capacity management, waitlists, front-desk check-ins, no-show processing, and payment webhook validation.

The application uses a containerized architecture with multiple API instances, PostgreSQL, a background worker, and Nginx.

## Technology Stack

- **Backend:** Node.js, TypeScript
- **Frontend:** Vite
- **Database:** PostgreSQL 16
- **Reverse Proxy / Load Balancer:** Nginx
- **Containerization:** Docker Compose
- **Testing:** Vitest

## Main Features

### 1. Class Booking
- Members can book available gym classes.
- Membership validity and booking restrictions are validated.
- Class capacity is enforced.
- Duplicate active bookings are prevented.

### 2. Waitlist Management
- Members are automatically waitlisted when a class is full.
- Waitlist positions are maintained.
- When a confirmed booking is cancelled, the next eligible waitlisted member is promoted automatically.

### 3. Front Desk
- Staff can view class bookings.
- Staff can check members in.
- Check-in timestamps are preserved.

### 4. No-Show Processing
- A background worker processes eligible no-show bookings.
- No-show counts are maintained.

### 5. Reliability and Concurrency
- Two API instances run behind Nginx.
- PostgreSQL stores application data.
- Booking and cancellation operations handle concurrent requests.
- Idempotency prevents duplicate processing of repeated requests.

### 6. Payment Webhook Validation
- Payment webhook inputs are validated.
- Invalid or suspicious payment events are handled safely and can be flagged for manual review.

## Project Architecture

The Docker Compose environment contains:

| Service | Responsibility |
|---|---|
| nginx | Reverse proxy and traffic routing |
| api1 | First backend API instance |
| api2 | Second backend API instance |
| db | PostgreSQL database |
| worker | Background no-show processing |
| tests | Automated test execution |

## Prerequisites

- Docker Desktop
- Docker Compose
- Git (optional)

## Setup Instructions

Open PowerShell in the project root directory.

### 1. Configure environment

Create the local environment file:

```powershell
Copy-Item .env.example .env
```

Update environment values if required.

### 2. Build and start the application

```powershell
docker compose up --build
```

Keep this terminal running while using the application.

### 3. Open the application

Visit:

http://localhost:8080

## Running Automated Tests

Open a separate PowerShell window in the project root and run:

```powershell
docker compose run --rm --build tests
```

The automated test suite covers business rules, booking concurrency, cancellation, waitlist promotion, idempotency, system health, and payment webhook validation.

## Useful Docker Commands

Check service status:

```powershell
docker compose ps
```

View application logs:

```powershell
docker compose logs -f
```

Stop the application:

```powershell
docker compose down
```

Stop and remove containers and volumes (this deletes local database data):

```powershell
docker compose down -v
```

Restart an API instance:

```powershell
docker compose restart api1
```

## Verification Results

The following checks were performed in the local Docker environment:

- Docker services started successfully.
- PostgreSQL became healthy and migrations completed.
- Both API instances became healthy.
- Frontend loaded successfully.
- Automated tests: **28 passed, 0 failed**.
- Member booking and cancellation were manually tested.
- Front-desk check-in was manually tested.
- Waitlist creation and automatic promotion after cancellation were manually tested.
- API failover was manually tested by stopping api1 and confirming the website remained accessible through api2.
- API1 was restarted and all five long-running services returned to healthy status.

## Notes

- Keep `.env` private. Do not commit secrets or credentials.
- `.env.example` should contain only placeholder or non-sensitive configuration values.
- The local application is available at `http://localhost:8080` while Docker services are running.
- Test results above reflect the local environment verification performed during development.