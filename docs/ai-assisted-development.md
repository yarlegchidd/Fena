# 8.7 AI-assisted development

These are examples from my conversations with AI. The prompts are questions I asked while planning, comparing options, or reviewing the app.

### Researching the stack

> is it good idea to use monorepo looking at the test scenario, or normal two repos for back/server?

I used the discussion to weigh NestJS and Prisma against the needs of the order workflow and compare a monorepo with separate repositories. I chose one workspace so the client, API, and worker could be run and reviewed together. PostgreSQL transactions fit the parts of checkout where orders, stock, and coupons must stay consistent.

### Working through implementation behaviour

> Ok, reggarding our flow, how our payments should fail?

We worked through what a decline should do before changing the UI. The order stays unpaid, the original deadline stays in place, and the shopper can retry. AI helped turn that into a primary **Pay order** button, a separate muted control to trigger a decline, and a test that checks the shopper can still pay after a decline. AI also helped with the repetitive work of writing Swagger decorators and request and response schemas.

