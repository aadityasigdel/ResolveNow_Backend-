# ResolveNow — Backend Portfolio Case Study

## Summary

ResolveNow is a full-stack complaint-management platform that enables citizens to submit and track complaints while organizations and administrators manage assignment, review, resolution, moderation, notifications, and reporting.

## Backend architecture

- Node.js and Express REST API
- PostgreSQL relational database
- JWT access tokens with rotating refresh tokens
- Socket.IO authenticated realtime communication
- Cloudinary-backed image evidence uploads
- Transactional complaint lifecycle and assignment workflows
- Notification outbox worker with retry handling
- React/Vite frontend deployed independently from the API

Supporting engineering documentation:

- [Architecture](docs/ARCHITECTURE.md)
- [Security design](docs/SECURITY.md)
- [Performance plan](docs/PERFORMANCE.md)
- [Deployment runbook](docs/DEPLOYMENT.md)

## Engineering highlights

- Designed a controlled complaint state machine with valid transitions and immutable status history.
- Implemented row-level locking and database transactions for status changes and complaint assignments.
- Added object-level authorization so users cannot access another user's private complaint records by changing an ID.
- Secured Socket.IO connections and authorized complaint/conversation rooms.
- Added MIME signature validation, image sanitization, decompression-bomb protection, and upload size limits.
- Implemented refresh-token rotation, revocation, logout, and short-lived access tokens.
- Added an outbox pattern with `SKIP LOCKED`, retry counts, failure tracking, and asynchronous notification processing.
- Added pagination bounds, health/readiness probes, OpenAPI documentation, CI automation, Redis caching, distributed rate limiting, cross-instance Socket.IO scaling, SLA escalation workers, Docker Compose, and automated migrations.
- Documented release verification, rollback handling, operational checks, and measurable performance targets.

## Validation

- 81 backend tests passing across 7 test files, plus 53 frontend tests passing.
- Coverage includes authorization, lifecycle transitions, assignment, upload security, API behavior, and rollback paths.
- Frontend production build passes successfully.
- Local deployment smoke test passes with PostgreSQL and Redis reporting `ready`, metrics responding, and OpenAPI documentation available.

## Demonstration commands

```powershell
# Start infrastructure
docker compose up redis -d

# Apply database migrations
npm run migrate

# Start the API
npm start

# Verify the running service from another PowerShell window
powershell -ExecutionPolicy Bypass -File .\scripts\smoke-test.ps1
```

Expected verification: health `ok`, PostgreSQL `ready`, Redis `ready`, metrics available, OpenAPI available, and `Smoke test passed`.

## Resume bullets

- Built and deployed a role-based complaint-management platform using Node.js, Express, PostgreSQL, React, and Socket.IO.
- Designed transactional complaint lifecycle and assignment workflows with row locking, immutable audit history, and rollback-safe notification events.
- Implemented JWT authentication with 15-minute access tokens, rotating 30-day refresh tokens, revocation, and automatic frontend token refresh.
- Secured object-level API access and authenticated realtime rooms, preventing cross-user complaint and conversation data exposure.
- Added secure image upload processing, pagination, health probes, OpenAPI documentation, CI checks, and 81 automated backend tests.

## Interview talking points

1. Why status transitions are validated centrally instead of allowing arbitrary database updates.
2. Why email/socket notifications are represented by an outbox event rather than being part of the database transaction.
3. How `FOR UPDATE` and `SKIP LOCKED` prevent conflicting lifecycle changes and duplicate worker processing.
4. How object-level authorization protects against insecure direct object references.
5. How refresh-token rotation limits the impact of token theft and replay.
