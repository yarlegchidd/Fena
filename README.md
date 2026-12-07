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

With `pnpm dev` running, use [Swagger UI](http://localhost:3000/api/docs) to explore and try the API. See also the [OpenAPI JSON](http://localhost:3000/api/docs-json), [API readiness check](http://localhost:3000/api/health/ready), and [assessment requirements](<docs/Fena — Full-Stack Engineering Assessment.pdf>).
