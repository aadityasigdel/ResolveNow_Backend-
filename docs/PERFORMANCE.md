# ResolveNow Performance Plan

## Repeatable checks

Run readiness latency checks with `npm run perf:smoke`.

Run a lightweight concurrent health check with:

```powershell
node scripts/load-test.js http://localhost:3000 200 20
```

The script reports failures, average latency, p95 latency and maximum latency.
These are diagnostic smoke checks, not capacity guarantees. Use representative
authenticated feed traffic before making production scaling decisions.

## Current optimizations

- PostgreSQL indexes cover complaint status, priority, submission time, assignments, notifications, and outbox processing.
- Complaint list responses use bounded pagination and short-lived Redis caching.
- Redis-backed rate limiting and Socket.IO adapters support multiple API instances.
- Notification delivery is asynchronous through the outbox worker, keeping request latency independent of email delivery.
- Database transactions lock only the complaint rows required for lifecycle and assignment changes.

## Measurement targets

Measure these separately in a staging environment with realistic data:

| Area | Measurement |
| --- | --- |
| API latency | p50, p95, and p99 response time by endpoint |
| Throughput | Requests per second at steady load |
| Database | Query duration, slow queries, connection-pool saturation |
| Cache | Hit ratio and Redis latency |
| Workers | Outbox queue depth, processing time, and retry rate |
| Reliability | Error rate and timeout rate under load |

## Recommended scenarios

1. Read-heavy complaint listing with filters and pagination.
2. Concurrent complaint creation with image metadata validation.
3. Simultaneous lifecycle transitions on the same complaint.
4. Notification outbox processing with multiple workers.
5. Authenticated Socket.IO reconnects and targeted room updates.

## Reporting rule

Record the dataset size, hardware, Node.js version, concurrency, test duration, and database configuration with every benchmark. Report p95 latency and error rate alongside throughput; an average alone is not a reliable performance claim.
