# Changelog

## [1.0.0] - ResolveNow backend portfolio release

### Added

- Controlled complaint lifecycle with valid transitions and immutable status history.
- Transactional complaint assignment with actor history and notification events.
- JWT access tokens, rotating refresh tokens, revocation, and logout.
- Role-based and object-level authorization for complaint access.
- Authenticated Socket.IO rooms for users, conversations, and complaints.
- Secure evidence upload validation and image sanitization.
- Notification outbox worker with retries, failure tracking, and `SKIP LOCKED` processing.
- SLA due dates and escalation notifications.
- PostgreSQL operational indexes and bounded pagination.
- Redis caching, distributed authentication rate limiting, and Socket.IO scaling support.
- Docker Compose services, automated migrations, health probes, metrics, OpenAPI, and smoke tests.
- Architecture, security, performance, and deployment documentation.

### Verification

- 81 backend tests passing across 7 test files.
- 53 frontend tests passing.
- Frontend production build passing.
- Local smoke test passing with PostgreSQL and Redis ready.
