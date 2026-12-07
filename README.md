# Running locally

Requires Node.js 24, pnpm 10.22.0, and Docker with Compose running. If you use nvm, run `nvm use` first.

From the repository root:

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm db:up
pnpm --filter server prisma:deploy
pnpm --filter server prisma:seed
pnpm dev
```

Copy `.env` only on first setup. If you change database credentials or the port, update `DATABASE_URL` to match.

Open [localhost:5173](http://localhost:5173). `pnpm dev` starts the client, API, and background worker together. Use `alex.gb@example.test` (GBP) or `casey.ie@example.test` (EUR) to try the seeded data. Payments, refunds, and emails are simulated; confirmation emails can be viewed in the order details.

Stop development with `Ctrl+C`. On subsequent runs, use `pnpm db:up` and `pnpm dev`.

## Useful commands

| Command | Purpose |
| --- | --- |
| `pnpm build` | Build client and server |
| `pnpm lint` | Check lint rules |
| `pnpm typecheck` | Check TypeScript types |
| `pnpm test` | Run unit and UI tests |
| `pnpm test:e2e` | Run database/API integration tests |
| `pnpm db:down` | Stop/remove the database container; preserve data |

Integration tests require a migrated PostgreSQL database. Prefer a dedicated test database configured through `DATABASE_URL`; stop development processes using that database before testing.

With `pnpm dev` running, use [Swagger UI](http://localhost:3000/api/docs) to explore and try the API. See also the [OpenAPI JSON](http://localhost:3000/api/docs-json) and [API readiness check](http://localhost:3000/api/health/ready).

## Project documentation

- [Technical decisions, assumptions, limitations, and production readiness](docs/technical-decisions.md)
- [AI-assisted development](docs/ai-assisted-development.md)
- [Proposed production architecture diagram](docs/fena-production-architecture.pdf)

## Demonstrating simulated components

Use the local development database for these demos. Payments and refunds do not move money, and confirmation emails are stored locally rather than sent.

### Email retries

1. Set `EMAIL_SIMULATED_FAILURES=2` in the root `.env`, then restart `pnpm dev` so the worker reads the setting.
2. Create a new order and choose **Pay order** to simulate a successful payment. Each new confirmation job fails its first two delivery attempts, then succeeds on its third attempt. Retries are scheduled after one and two seconds, plus worker processing time.
3. Open the order details to view the stored confirmation email once delivery completes. To inspect retries, run this command in another terminal from the repository root, replacing `<ORDER_ID>` with the order ID:

```bash
docker compose exec -T postgres sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<'SQL'
SELECT "status", "attempts", "maxAttempts", "nextAttemptAt", "lastError"
FROM "NotificationJob"
WHERE "orderId" = '<ORDER_ID>';
SQL
```

During retries, the job is `PENDING` or `PROCESSING`; after success, it is `COMPLETED` with `attempts = 3` and no `lastError`. Delivery has a maximum of five attempts. Set `EMAIL_SIMULATED_FAILURES=0` and restart development when finished.

### Order expiration without waiting ten minutes

1. Set `ORDER_EXPIRATION_MINUTES=1` in the root `.env`, then restart `pnpm dev`. The setting applies to new orders; existing orders keep their saved deadlines.
2. Create a new order and leave it unpaid. Use an in-stock product and an eligible coupon to demonstrate their release.
3. Wait one minute plus a few seconds for the worker, then refresh the order details. The order becomes `EXPIRED`, payment is unavailable, reserved stock is restored, the coupon is reusable, and the customer's abandoned-order count increases once. Refresh products and reselect the customer if their displayed stock or coupon information is stale.
4. Set `ORDER_EXPIRATION_MINUTES=10` and restart development when finished to restore the default payment window.

To expire an existing unpaid order immediately instead, keep `pnpm dev` running and run the following against the local database from the repository root, replacing `<ORDER_ID>` with that order's ID:

```bash
docker compose exec -T postgres sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<'SQL'
UPDATE "Order"
SET "createdAt" = CURRENT_TIMESTAMP - INTERVAL '11 minutes',
    "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute'
WHERE "id" = '<ORDER_ID>'
  AND "status" = 'PENDING_PAYMENT'
  AND "paymentStatus" = 'UNPAID'
RETURNING "id", "status", "createdAt", "expiresAt";
SQL
```

The database requires `expiresAt > createdAt`; it does not enforce a fixed ten-minute window. This demo moves both timestamps into the past while preserving that constraint. The command should update one row; zero rows means the ID is incorrect or the order is no longer pending and unpaid.

Allow a few seconds for the worker, then refresh the order details to verify expiration and the release of stock and the coupon.
