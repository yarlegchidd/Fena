# Fena application plan

Last reviewed: 2026-12-06.

This is the working plan for the Orders assessment. Update its checklists and decisions as implementation progresses. Proposed decisions below are defaults for implementation, not additional requirements from the assessment.

Source: [Full-Stack Engineering Assessment](<Fena — Full-Stack Engineering Assessment.pdf>), especially sections 5-8.

## Goal and scope

Deliver a locally runnable Orders module for an existing e-commerce application. Customers and products already exist conceptually; our work integrates with their data structures.

The application must support:

- Product browsing and orders with multiple products and positive integer quantities.
- Existing-customer lookup by email; reject unknown customers.
- GBP/EUR pricing, eligible coupons, country-specific standard VAT, and an itemized total.
- Simulated successful and failed payment attempts.
- Automatic expiration of unpaid orders 10 minutes after creation, independently of the browser.
- Asynchronous simulated confirmation emails with durable retries.
- Simulated full refunds of paid orders.
- Order lists, details, statuses, and available actions.
- A functional interface usable on mobile and desktop.

Outside scope: authentication, registration, access management, customer/product management, partial refunds, real payment/email integrations, cloud provisioning, and actual deployment.

## Current baseline

- [x] pnpm workspace with `apps/client` and `apps/server`.
- [x] Turbo root commands for development, build, lint, type checking, and tests.
- [x] Interactive Turbo development interface starts the client and server tasks.
- [x] React, Vite, TypeScript, and ESLint client starter.
- [x] NestJS, TypeScript, ESLint, and Vitest server starter.
- [x] Prisma CLI/client, PostgreSQL adapter/driver, configuration, and validation packages installed.
- [x] Node 24 declared through `.nvmrc` and root package engines.
- [ ] Local PostgreSQL, application database connection, schema, migrations, and seed data.
- [ ] Validated environment configuration and API request validation.
- [ ] Client/API integration and background worker.
- [ ] Business functionality and meaningful feature tests.

Starter checks passed during setup; rerun them after implementation changes. Starter tests do not establish coverage of assessment requirements. Also verify the server production entry script against its actual build output before handoff; the current script references `dist/src/main.js` while the build configuration uses `src` as its root.

## Architecture

Use one monorepo and one modular backend codebase. Run the API and background worker as separate processes sharing PostgreSQL. Keep Prisma and database models on the server. Share explicit API contracts only if a real need emerges.

```mermaid
flowchart LR
    Browser[React client] -->|HTTP JSON| API[NestJS API]
    API -->|Transactions| DB[(PostgreSQL)]
    Worker[Background worker] -->|Claim persisted jobs and expire orders| DB
    Worker --> Email[Local email simulator]
```

Planned ownership:

| Area | Responsibility |
| --- | --- |
| `apps/client` | Product browsing, checkout, order history/details, payment/refund actions |
| Server configuration | Validate environment variables and configure application startup |
| Server database | Prisma lifecycle, migrations, transactions, seed data |
| Customers/products modules | Existing-customer lookup, product reads, stock access; no management UI |
| Orders module | Pricing, coupons, order creation, inventory reservations, lifecycle rules |
| Payments module | Simulated attempts, successful payment, full refunds, duplicate protection |
| Notifications module | Durable confirmation jobs, email rendering, retries, local simulation |
| Worker entry point | Expiration sweeps and notification processing without an HTTP request |

Use Docker Compose for local PostgreSQL with persistent storage and a health check. Node processes run locally for convenient development. Redis is not planned initially; persisted PostgreSQL jobs are sufficient for the assessment.

For the proposed production diagram, show static frontend hosting, load balancing, multiple API instances, independently scalable workers, managed PostgreSQL, and an email provider. Explain those as future infrastructure rather than implemented services.

## Proposed data model

Preserve the business meaning of the supplied customer/product fields while normalizing relationships where useful.

- **Customer:** unique normalized email, name, delivery country, order currency, completed/abandoned counters.
- **Customer coupon:** code, owner, expired flag, percentage, optional category, optional redemption/reservation association.
- **Product:** name, description, category, stock, out-of-stock selling flag, optional GBP/EUR prices in minor units.
- **Order:** customer, delivery/currency snapshots, lifecycle/payment statuses, monetary totals, creation/expiration/payment/refund timestamps.
- **Order item:** product reference plus immutable name, category, unit price, quantity, discount, tax, and total snapshots.
- **Payment attempt/refund:** operation identifier, order, outcome, amount, timestamps, and idempotency key where applicable.
- **Inventory reservation:** quantity held for an unpaid order and whether it has been released or consumed.
- **Notification job:** unique event key, order, payload, status, attempts, next attempt time, lease, and last error.

Use foreign keys, uniqueness constraints, indexes for due orders/jobs, and database constraints where useful. Monetary arithmetic must use integer minor units with explicit rounding and safe-range checks.

## Business assumptions to settle before implementation

These defaults resolve gaps in the brief. Record any changes here and encode the resulting rules in tests.

| Topic | Proposed rule |
| --- | --- |
| Customer identity | Trim and normalize email for lookup; reject unknown addresses. Email lookup is an assessment mechanism, not authentication. |
| Country and currency | Take both from the existing customer record. Validate supported values independently; do not assume country uniquely determines currency. |
| Missing product price | Reject a line if the product has no price in the customer's currency; do not convert currencies. |
| Quantities | Require positive integers; combine duplicate product lines before validation. |
| Coupon eligibility | One customer-owned, unexpired coupon per order. Category coupons affect matching lines; a null category applies to all lines. Reject coupons with no eligible lines. |
| Coupon reuse | Proposed single-use policy: reserve at order creation, consume on payment, release on expiration, and do not restore after refund. This policy is an assumption, not stated in the brief. |
| Pricing | Compute prices, discounts, VAT, and totals on the server. Save snapshots so later catalog/coupon changes cannot alter an existing order. |
| VAT | Apply standard delivery-country VAT after eligible discounts. Verify rates against official UK/Irish sources before implementation and record the verification date. |
| Rounding | Calculate each line's percentage discount once, then its VAT, rounding each to the nearest minor unit with half values rounded up. Order totals sum the stored line amounts. |
| Inventory | Reserve stock on creation, consume reservations on payment, and release on expiration. Allow backorders only for products explicitly permitting out-of-stock sales. |
| Failed payment | Record the failed attempt and leave the order payable until its original deadline; retries do not reset the deadline. |
| Expiration | Persist `expiresAt = createdAt + 10 minutes`. Reject payment at or after that deadline even if the worker has not yet updated the status. |
| Refund | Permit one full refund after successful payment. Proposed simulation restores fulfilled stock once; it does not imply real-world physical returns. |
| Counters | Increment completed count once on payment and abandoned count once on expiration. Keep both as historical counts after refunds. |
| Notification | Create one confirmation job on successful payment. Failures never reverse payment; repeated processing must be safe. |

Proposed separate statuses: order `PENDING_PAYMENT`, `CONFIRMED`, `EXPIRED`, `REFUNDED`; payment `UNPAID`, `PAID`, `EXPIRED`, `REFUNDED`. Failed attempts have their own records. Enforce allowed status combinations and transitions centrally.

## Reliability rules

- Create the order, reserve inventory/coupon, and persist its items atomically.
- Use conditional database updates or explicit concurrency control; a prior read alone cannot authorize a state transition.
- Prevent concurrent purchases from overselling restricted stock and concurrent checkout from redeeming the same single-use coupon.
- Commit successful payment, order/counter updates, and its notification job in one transaction.
- Serialize payment against expiration and refunds against duplicate refunds. Side effects must occur once.
- Keep simulated email delivery outside payment transactions and API response processing.
- Claim notification jobs with database-backed leases so multiple workers cannot own a job simultaneously. Recover abandoned leases after crashes.
- Retry transient email failures with bounded backoff; retain exhausted jobs for inspection and deliberate retry.
- Sweep overdue orders on startup and periodically afterward. The sweep may introduce a short, documented status-update delay; payment eligibility still ends at the exact deadline.
- Make expiration, stock release, counters, and refund processing safe to repeat.
- State the at-least-once delivery limitation: a crash after email delivery but before job acknowledgement can produce a duplicate unless the delivery sink also deduplicates by event key.

## Implementation sequence

### 1. Local infrastructure and configuration

- [ ] Add PostgreSQL Compose configuration and environment examples without secrets.
- [ ] Wire validated configuration, Prisma lifecycle, and a database health check.
- [ ] Configure API validation and a Vite API proxy or explicit development CORS policy.
- [ ] Verify build output paths and add the worker development command to root orchestration when ready.

Exit condition: a fresh environment can start the database, API, and client with a working database health check.

### 2. Schema, seed data, and domain rules

- [ ] Finalize assumptions, statuses, and transaction boundaries.
- [ ] Create schema, initial migration, and repeatable development seeding.
- [ ] Locate any separately supplied seed dataset. Only the PDF is currently present; if none exists, create clearly identified representative fixtures.
- [ ] Include both countries/currencies, category/global/expired coupons, missing prices, and stock/backorder cases.
- [ ] Implement and test pure pricing and eligibility calculations.

Exit condition: data survives restarts and pricing has deterministic tested results.

### 3. Orders API

- [ ] Product listing and existing-customer lookup as needed for checkout.
- [ ] Server-calculated order preview, creation, listing, and details.
- [ ] Atomic inventory/coupon reservation and price snapshots.
- [ ] Consistent validation errors and duplicate-request handling.

Exit condition: valid orders persist correctly; invalid or competing requests cannot corrupt stock or totals.

### 4. Payments, refunds, and background work

- [ ] Simulated success/failure attempts and full refunds.
- [ ] Durable notification jobs, worker process, retries, and inspectable local email output.
- [ ] Automatic expiration and reservation release, including restart recovery.
- [ ] Atomic transitions and counter updates under duplicate/concurrent requests.

Exit condition: the entire lifecycle works with the browser closed, across process restarts, and during simulated email failures.

### 5. Client workflows

- [ ] Product browser with quantity selection and customer email entry.
- [ ] Coupon entry and itemized server-calculated order review.
- [ ] Payment outcome controls, order list/details, and refund action.
- [ ] Loading, empty, validation, error, and success states.
- [ ] Responsive layout and accessible labels/keyboard interaction.
- [ ] Refresh statuses from the API; any displayed countdown is informational only.

Exit condition: a reviewer can demonstrate every required workflow through the UI.

### 6. Verification and handoff

- [ ] Pricing tests: both currencies/countries, coupon categories, invalid coupons, rounding, missing prices.
- [ ] API/database tests: unknown customer, invalid quantities, stock rules, snapshots, duplicate operations.
- [ ] Concurrency tests: final-stock competition, coupon competition, payment versus expiration, repeated refunds.
- [ ] Worker tests: browser-independent expiration, startup catch-up, failed delivery/retry, lease recovery, duplicate jobs.
- [ ] Browser smoke coverage or a documented manual walkthrough of the complete user journey.
- [ ] Run builds, linting, type checks, unit/integration tests, and HTTP tests.
- [ ] Test setup from a clean install and fresh database; verify process shutdown and restart.
- [ ] Prepare concise setup instructions, production architecture diagram, decisions, limitations, and readiness notes.
- [ ] Include a truthful AI-use summary with representative non-sensitive interactions.
- [ ] Provide the GitHub repository link; no cloud deployment is required.

## Working commands

Available now, from the repository root:

```bash
nvm use
pnpm install
pnpm dev
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter server test:e2e
```

Add database setup/migration/seed and worker commands when their implementations exist. Keep database mutations and database-dependent tests uncached. Update environment inputs for Turbo caching as configuration is introduced.

## Completion criteria

The assessment is complete when a reviewer can follow concise setup instructions, seed the database, run the application locally, exercise all required order flows, observe durable expiration/email behavior, and inspect tests and an architecture explanation. Tool installation and starter screens alone do not satisfy those criteria.
