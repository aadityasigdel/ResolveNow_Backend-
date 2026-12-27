# ResolveNow Backend Architecture

```mermaid
flowchart LR
    Client[React Web Client] --> API[Express REST API]
    Client <-->|Authenticated realtime events| Socket[Socket.IO]
    API --> Auth[JWT and RBAC Middleware]
    Socket --> Auth
    API --> PG[(PostgreSQL)]
    API --> Redis[(Redis)]
    API --> Files[Private Evidence Storage]
    API --> Outbox[Notification Outbox]
    Outbox --> Worker[Background Worker]
    Worker --> Email[Email Provider]
    Worker --> Socket
    Worker --> PG
```

## Request flow

1. The client sends a request with an access token and receives an `x-request-id`.
2. Authentication and role/object authorization run before protected handlers.
3. Complaint lifecycle and assignment changes execute in PostgreSQL transactions.
4. Database changes create outbox events for notifications and realtime updates.
5. A background worker claims pending events with row locks, retries failures, and records delivery state.
6. Redis provides cache, distributed rate limiting, and the Socket.IO adapter for multiple API instances.

## Scaling boundary

The API is stateless apart from PostgreSQL-backed business data. Redis provides shared coordination between API instances, while PostgreSQL remains the source of truth for complaints, assignments, audit history, refresh tokens, and outbox records.
