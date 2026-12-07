# 8.4 Technical decisions and assumptions

## Technical decisions

- **One repository, separate API and worker processes.** pnpm keeps the client and server on one lockfile, and Turborepo runs them together locally. The NestJS API handles requests while the worker handles expiration and confirmation emails. The worker can restart or scale independently of the API.
- **React, TypeScript, Vite, and React Query.** React and TypeScript meet the assessment requirements. Vite gives the client a simple development server and build. React Query handles API state, including refreshing an order while its payment or confirmation is pending.
- **PostgreSQL and Prisma.** Orders, stock, coupons, and payments need to stay consistent when requests overlap. Prisma handles typed queries and migrations. PostgreSQL constraints, transactions, and row locks enforce the rules where concurrent requests could oversell stock or repeat a payment or refund. Idempotency keys let the client safely retry the same operation.
- **PostgreSQL also holds the notification jobs.** A successful payment and its confirmation job commit in the same transaction, so a worker outage cannot lose the job. The worker claims jobs with expiring leases and retries failed deliveries. This keeps the local setup to one database and avoids adding a separate queue service.
- **The API owns pricing.** It calculates amounts in integer minor units and saves the line prices, discounts, and VAT with the order. Checkout sends a quote version so a price change between review and creation sends the shopper back to review the new total.

## Business assumptions

- Shoppers can browse as guests. Checkout requires an existing customer email. The customer record sets the delivery country and currency. Products without a price in that currency cannot be ordered, and prices are never converted.
- An order can use one eligible customer coupon. A category coupon applies only to matching items. Coupons are single use. Creating an order reserves the coupon, expiration releases it, and refunding a paid order leaves it used.
- Creating an order reserves and deducts available stock. Payment does not deduct it again. Excess units are allowed only for products that permit backorders. Expiration or a full refund restores only units originally taken from stock.
- VAT is calculated after discounts using the rates configured for the assessment: 20% for GB and 23% for IE. Each line's discount and VAT are rounded separately to the nearest minor unit, with halves rounded up.
- A declined payment leaves the original payment window (configured by `ORDER_EXPIRATION_MINUTES`, default 10 minutes) in place. A full refund returns the recorded paid amount once. The completed and abandoned order counts remain historical after a refund.

## Known limitations

- Customer lookup, order history, order preview, and order creation share an IP-based rate limit: `EMAIL_RATE_LIMIT_MAX_REQUESTS` requests per `EMAIL_RATE_LIMIT_WINDOW_SECONDS` (defaults: 20 per 60 seconds). Invalid requests count toward the limit. Counters are held in each API process and reset on restart; multiple replicas require shared limiter storage or a gateway-enforced limit. Proxy trust is disabled by default. Configure only known proxy addresses/subnets before deployment behind a proxy, so client IPs are resolved without trusting spoofed forwarding headers.

- Email lookup selects a customer without verifying their identity. Public access to order history and order actions would require authentication and ownership checks.
- Email delivery currently writes a simulated email inside a database transaction with a job row lock. A real provider call must run outside the transaction; keep transactions short for lease claims and recording the delivery result, and use provider idempotency or reconciliation to handle delivery followed by a crash before acknowledgement.
- Payments, refunds, and email delivery are simulated. The app does not model physical fulfillment or returns.
- A stopped or busy worker can delay expiration updates and release of stock and coupons. The API still blocks payment after the deadline. Failed confirmation jobs are retained after retries are exhausted, and the app has no admin retry control.
- A page reload clears the cart and the browser's retry keys. If order creation may have succeeded, the shopper can check order history before placing another order. VAT rates are fixed in code, and the catalog is served without pagination.

## 8.6 Production readiness

- Build and serve the React client over HTTPS. Route `/api` to the NestJS API and deploy the worker as a separate process. Use managed PostgreSQL with private access, encrypted connections, and credentials from a secrets manager. See the [proposed production architecture](fena-production-architecture.pdf).
- Run the build and tests in CI, then verify checkout in staging before release. Apply reviewed database migrations as a release step and test database restoration and application rollback.
- Require customer authentication before exposing order data, and check order ownership on reads, payments, and refunds.
- Connect real payment and email providers. Verify payment webhooks, reconcile uncertain charges and refunds, and use provider idempotency where supported. Confirm stock, coupon, refund, and tax rules with the business before taking live orders.
- Use the API health endpoints for service checks and monitor the worker separately. Alert on overdue orders and failed confirmation jobs. Give operators a way to retry failed deliveries and practice recovery from a database backup.
