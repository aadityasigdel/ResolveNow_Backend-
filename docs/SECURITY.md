# ResolveNow Security Design

## Authentication and sessions

- Short-lived JWT access tokens are used for API requests.
- Refresh tokens are stored as SHA-256 hashes, rotated on use, and revocable on logout.
- Login and authentication endpoints use rate limiting; Redis keeps limits consistent across API instances.

## Authorization

- Role-based access control separates citizens, staff/organizations, and administrators.
- Object-level authorization checks ownership before returning private complaints.
- Socket.IO connections authenticate with JWTs and can join only authorized complaint or conversation rooms.

## Input and file safety

- Request validation rejects malformed identifiers, unsupported states, invalid pagination, and unsafe transitions.
- Evidence uploads are size-limited and checked using MIME/file signatures rather than trusting the filename alone.
- Image processing sanitizes uploaded images and protects against decompression-bomb inputs.

## Data integrity and auditability

- Complaint status changes and assignments run inside database transactions with row locking.
- Every lifecycle transition records the actor, previous state, new state, and reason.
- Notification delivery uses an outbox with retries and failure tracking, avoiding inconsistent side effects during transactions.

## Operational controls

- `/health` and `/ready` expose service and dependency readiness.
- Request IDs and structured API timing logs support incident investigation.
- PostgreSQL indexes support operational complaint, assignment, notification, and outbox queries.
- Secrets are supplied through environment variables and excluded from the repository.
- CI audits production dependencies with `npm audit --omit=dev --audit-level=high`.
- Release evidence must include migration output, smoke-test output, readiness status,
  dependency-audit status and the deployed application version.

## Remaining production checklist

- Terminate TLS at the deployment edge and configure secure, same-site cookies if cookies are introduced.
- Store uploads in a private object-storage bucket and issue short-lived signed download URLs.
- Add centralized log retention, alerting, dependency scanning, and scheduled database backups.
- Run an external penetration test before handling real citizen data.

## Release security evidence

Before a production release, attach the following evidence to the release record:

1. `npm run lint` output.
2. `npm test -- --run` output.
3. `npm run security:audit` output.
4. Clean database migration output.
5. `scripts/smoke-test.ps1` output with PostgreSQL and Redis status.
6. Confirmation that production secrets were supplied by the hosting environment.
7. Confirmation that backups and TLS termination are active.
