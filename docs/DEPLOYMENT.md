# ResolveNow Deployment Runbook

## Pre-deployment

1. Confirm the release branch and review the migration files.
2. Configure secrets through the deployment environment, never through source control.
3. Confirm PostgreSQL backups and Redis availability.
4. Run the backend test suite and build the container image.

## Database rollout

Apply migrations in numeric order with `npm run migrate`. Verify the output and check `/ready` afterward.

## Service verification

Run `npm start`, then execute `powershell -ExecutionPolicy Bypass -File .\\scripts\\smoke-test.ps1`.

The release is healthy when the smoke test reports API health `ok`, PostgreSQL `ready`, Redis `ready` or intentionally unavailable, metrics available, and OpenAPI available.

## Rollback approach

- Stop promotion if `/ready` fails or error rates increase.
- Revert the application image to the previous known-good version.
- Preserve the database migration unless a reviewed down-migration exists; avoid destructive rollback scripts in an incident.
- Inspect request IDs, API logs, outbox failures, and database health before retrying deployment.

## Post-deployment checks

- Test login, refresh, logout, complaint creation, assignment, lifecycle transition, and history retrieval.
- Confirm Redis-backed rate limiting and realtime events when running multiple API instances.
- Check outbox queue depth and failed notification attempts.
- Record release version, migration version, smoke-test output, and operational notes.
