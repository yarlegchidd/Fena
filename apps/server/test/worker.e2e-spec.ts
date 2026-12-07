import { ThrottlerGuard } from '@nestjs/throttler';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import type { Environment } from '../src/config/environment.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { configureApp } from '../src/http/configure-app.js';
import { EmailSimulator } from '../src/notifications/email-simulator.service.js';
import { NotificationProcessor } from '../src/notifications/notification-processor.service.js';
import { ExpirationService } from '../src/worker/expiration.service.js';

describe('durable background processing', () => {
  let app: INestApplication;
  let database: PrismaService;
  let expiration: ExpirationService;
  let processor: NotificationProcessor;
  let emailSimulator: EmailSimulator;
  let config: ConfigService<Environment, true>;
  let originalFailures: number;
  let customerId: string;
  let email: string;
  let productId: string;
  let orderId: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule, DatabaseModule],
      providers: [ExpirationService, NotificationProcessor, EmailSimulator],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    database = app.get(PrismaService);
    expiration = app.get(ExpirationService);
    processor = app.get(NotificationProcessor);
    emailSimulator = app.get(EmailSimulator);
    config = app.get(ConfigService<Environment, true>);
    originalFailures = config.get('EMAIL_SIMULATED_FAILURES', { infer: true });
  });

  beforeEach(async () => {
    config.set('EMAIL_SIMULATED_FAILURES', 0);
    email = `${randomUUID()}@example.test`;
    const customer = await database.customer.create({
      data: {
        name: 'Worker fixture',
        email,
        deliveryCountry: 'GB',
        orderCurrency: 'GBP',
      },
    });
    customerId = customer.id;
    await database.discountCoupon.create({
      data: { customerId, code: 'WORKER10', discountPercentage: 10 },
    });
    const product = await database.product.create({
      data: {
        name: 'Worker product',
        shortDescription: 'Fixture',
        inStock: 10,
        gbpMinor: 1000,
      },
    });
    productId = product.id;
    const response = await request(app.getHttpServer())
      .post('/api/orders')
      .send({
        email,
        items: [{ productId, quantity: 2 }],
        idempotencyKey: randomUUID(),
        couponCode: 'WORKER10',
      })
      .expect(201);
    orderId = response.body.id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    config.set('EMAIL_SIMULATED_FAILURES', originalFailures);
    await database.$transaction(async (tx) => {
      const order = { customerId };
      await tx.notificationJob.deleteMany({ where: { order } });
      await tx.refund.deleteMany({ where: { order } });
      await tx.paymentAttempt.deleteMany({ where: { order } });
      await tx.inventoryReservation.deleteMany({
        where: { orderItem: { order } },
      });
      await tx.orderItem.deleteMany({ where: { order } });
      await tx.order.deleteMany({ where: order });
      await tx.discountCoupon.deleteMany({ where: { customerId } });
      await tx.customer.delete({ where: { id: customerId } });
      await tx.product.delete({ where: { id: productId } });
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  const makeOverdue = () =>
    database.$executeRaw`UPDATE "Order" SET "createdAt" = CURRENT_TIMESTAMP - INTERVAL '11 minutes', "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE "id" = ${orderId}`;
  const pay = () =>
    request(app.getHttpServer())
      .post(`/api/orders/${orderId}/payments`)
      .send({ outcome: 'success', idempotencyKey: randomUUID() });
  const stock = async () =>
    (await database.product.findUniqueOrThrow({ where: { id: productId } }))
      .inStock;
  const job = () =>
    database.notificationJob.findUniqueOrThrow({ where: { orderId } });
  const dueAgain = (id: string) =>
    database.notificationJob.update({
      where: { id },
      data: { nextAttemptAt: new Date(0) },
    });
  const loseLease = (id: string) =>
    database.notificationJob.update({
      where: { id },
      data: { leaseUntil: new Date(0) },
    });

  it('expires overdue orders independently, releases stock/coupon, and counts abandonment once', async () => {
    await makeOverdue();
    expect(await expiration.expire(orderId)).toBe(true);
    expect(await expiration.expire(orderId)).toBe(false);
    expect(await stock()).toBe(10);
    expect(
      await database.order.findUniqueOrThrow({ where: { id: orderId } }),
    ).toMatchObject({ status: 'EXPIRED', paymentStatus: 'EXPIRED' });
    expect(
      await database.customer.findUniqueOrThrow({ where: { id: customerId } }),
    ).toMatchObject({ abandonedOrdersCount: 1, completedOrdersCount: 0 });
    expect(
      await database.inventoryReservation.findFirstOrThrow({
        where: { orderItem: { orderId } },
      }),
    ).toMatchObject({ status: 'RELEASED' });
    await request(app.getHttpServer())
      .post('/api/orders')
      .send({
        email,
        items: [{ productId, quantity: 1 }],
        idempotencyKey: randomUUID(),
        couponCode: 'WORKER10',
      })
      .expect(201);
  });

  it('ignores orders before the deadline and never expires a paid order', async () => {
    expect(await expiration.expire(orderId)).toBe(false);
    await pay().expect(200);
    expect(await expiration.expire(orderId)).toBe(false);
    expect(await stock()).toBe(8);
  });

  it('restores stocked units without creating inventory from backorders', async () => {
    await database.inventoryReservation.updateMany({
      where: { orderItem: { orderId } },
      data: { stockedQuantity: 1, backorderedQuantity: 1 },
    });
    await database.product.update({
      where: { id: productId },
      data: { inStock: 0, allowSellingWhenOutOfStock: true },
    });
    await makeOverdue();
    await expiration.expire(orderId);
    expect(await stock()).toBe(1);
  });

  it('allows only one competing expiration worker to release an order', async () => {
    await makeOverdue();
    const second = new ExpirationService(database);
    const results = await Promise.all([
      expiration.expire(orderId),
      second.expire(orderId),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await stock()).toBe(10);
    expect(
      (await database.customer.findUniqueOrThrow({ where: { id: customerId } }))
        .abandonedOrdersCount,
    ).toBe(1);
  });

  it('resolves payment versus expiration consistently after the deadline', async () => {
    await makeOverdue();
    const [payment, expired] = await Promise.all([
      pay(),
      expiration.expire(orderId),
    ]);
    expect(payment.status).toBe(409);
    if (!expired) await expiration.expire(orderId);
    expect(
      await database.order.findUniqueOrThrow({ where: { id: orderId } }),
    ).toMatchObject({ status: 'EXPIRED', paymentStatus: 'EXPIRED' });
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(0);
    expect(await stock()).toBe(10);
  });

  it('does not let expiration interfere with a payable order', async () => {
    const [payment, expired] = await Promise.all([
      pay(),
      expiration.expire(orderId),
    ]);
    expect(payment.status).toBe(200);
    expect(expired).toBe(false);
    expect(
      (await database.customer.findUniqueOrThrow({ where: { id: customerId } }))
        .completedOrdersCount,
    ).toBe(1);
  });

  it('rolls back expiration when reservation data is inconsistent', async () => {
    await database.inventoryReservation.updateMany({
      where: { orderItem: { orderId } },
      data: { status: 'CONSUMED' },
    });
    await makeOverdue();
    await expect(expiration.expire(orderId)).rejects.toThrow('inconsistent');
    expect(
      (await database.order.findUniqueOrThrow({ where: { id: orderId } }))
        .status,
    ).toBe('PENDING_PAYMENT');
    expect(await stock()).toBe(8);
    expect(
      (await database.customer.findUniqueOrThrow({ where: { id: customerId } }))
        .abandonedOrdersCount,
    ).toBe(0);
  });

  it('stores an inspectable confirmation with order totals and completes its job', async () => {
    await pay().expect(200);
    const pending = await job();
    expect(await processor.processOne(pending.id)).toBe(true);
    expect(await processor.processOne(pending.id)).toBe(false);
    expect(await job()).toMatchObject({
      status: 'COMPLETED',
      attempts: 1,
      leaseToken: null,
      leaseUntil: null,
      lastError: null,
    });
    const message = await database.simulatedEmail.findUniqueOrThrow({
      where: { eventKey: pending.eventKey },
    });
    expect(message.recipient).toBe(email);
    expect(message.body).toContain('Worker product x 2');
    expect(message.body).toContain('Total paid: £21.60');
  });

  it('retries temporary failures durably without changing successful payment', async () => {
    config.set('EMAIL_SIMULATED_FAILURES', 1);
    await pay().expect(200);
    const pending = await job();
    await processor.processOne(pending.id);
    expect(await job()).toMatchObject({
      status: 'PENDING',
      attempts: 1,
      lastError: 'Simulated temporary email delivery failure',
    });
    expect(await processor.processOne(pending.id)).toBe(false);
    expect(
      await database.simulatedEmail.count({
        where: { eventKey: pending.eventKey },
      }),
    ).toBe(0);
    expect(
      (await database.order.findUniqueOrThrow({ where: { id: orderId } }))
        .status,
    ).toBe('CONFIRMED');
    expect(
      (await database.customer.findUniqueOrThrow({ where: { id: customerId } }))
        .completedOrdersCount,
    ).toBe(1);
    await dueAgain(pending.id);
    await new NotificationProcessor(database, emailSimulator).processOne(
      pending.id,
    );
    expect(await job()).toMatchObject({ status: 'COMPLETED', attempts: 2 });
  });

  it('retains exhausted failures for inspection', async () => {
    config.set('EMAIL_SIMULATED_FAILURES', 10);
    await pay().expect(200);
    const pending = await job();
    await database.notificationJob.update({
      where: { id: pending.id },
      data: { maxAttempts: 1 },
    });
    await processor.processOne(pending.id);
    expect(await job()).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      leaseToken: null,
    });
    expect(await processor.processOne(pending.id)).toBe(false);
    expect(
      (await database.order.findUniqueOrThrow({ where: { id: orderId } }))
        .paymentStatus,
    ).toBe('PAID');
  });

  it('prevents two workers from claiming an active lease', async () => {
    await pay().expect(200);
    const pending = await job();
    const claims = await Promise.all([
      processor.claim(pending.id),
      new NotificationProcessor(database, emailSimulator).claim(pending.id),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect((await job()).attempts).toBe(1);
  });

  it('recovers abandoned leases and rejects delivery by the stale owner', async () => {
    await pay().expect(200);
    const pending = await job();
    const stale = (await processor.claim(pending.id))!;
    await loseLease(pending.id);
    const current = (await new NotificationProcessor(
      database,
      emailSimulator,
    ).claim(pending.id))!;
    expect(current.leaseToken).not.toBe(stale.leaseToken);
    expect(await emailSimulator.deliver(stale)).toBe(false);
    expect(await emailSimulator.deliver(current)).toBe(true);
    await loseLease(pending.id);
    await processor.processOne(pending.id);
    expect(await job()).toMatchObject({ status: 'COMPLETED', attempts: 3 });
    expect(
      await database.simulatedEmail.count({
        where: { eventKey: pending.eventKey },
      }),
    ).toBe(1);
  });

  it('deduplicates delivery after a crash before acknowledgement on the final attempt', async () => {
    await pay().expect(200);
    const pending = await job();
    await database.notificationJob.update({
      where: { id: pending.id },
      data: { maxAttempts: 1 },
    });
    const claimed = (await processor.claim(pending.id))!;
    expect(await emailSimulator.deliver(claimed)).toBe(true);
    await loseLease(pending.id);
    await new NotificationProcessor(database, emailSimulator).processOne(
      pending.id,
    );
    expect(await job()).toMatchObject({ status: 'COMPLETED', attempts: 1 });
    expect(
      await database.simulatedEmail.count({
        where: { eventKey: pending.eventKey },
      }),
    ).toBe(1);
  });

  it('fails an undelivered abandoned final attempt without losing the job', async () => {
    await pay().expect(200);
    const pending = await job();
    await database.notificationJob.update({
      where: { id: pending.id },
      data: { maxAttempts: 1 },
    });
    await processor.claim(pending.id);
    await loseLease(pending.id);
    await processor.processOne(pending.id);
    expect(await job()).toMatchObject({ status: 'FAILED', attempts: 1 });
  });

  it('prevents a stale acknowledgement from overwriting a newer lease', async () => {
    await pay().expect(200);
    const pending = await job();
    const deliver = emailSimulator.deliver.bind(emailSimulator);
    let nextToken: string | null = null;
    vi.spyOn(emailSimulator, 'deliver').mockImplementationOnce(
      async (claimed) => {
        const result = await deliver(claimed);
        await loseLease(pending.id);
        nextToken = (await processor.claim(pending.id))!.leaseToken;
        return result;
      },
    );
    await processor.processOne(pending.id);
    expect(await job()).toMatchObject({
      status: 'PROCESSING',
      attempts: 2,
      leaseToken: nextToken,
    });
  });

  it('allows one delivery under competing processors', async () => {
    await pay().expect(200);
    const pending = await job();
    await Promise.all([
      processor.processOne(pending.id),
      new NotificationProcessor(database, emailSimulator).processOne(
        pending.id,
      ),
    ]);
    expect((await job()).status).toBe('COMPLETED');
    expect(
      await database.simulatedEmail.count({
        where: { eventKey: pending.eventKey },
      }),
    ).toBe(1);
  });

  it('retains malformed payload failures without corrupting the order', async () => {
    await pay().expect(200);
    const pending = await job();
    await database.notificationJob.update({
      where: { id: pending.id },
      data: { payload: {}, maxAttempts: 1 },
    });
    await processor.processOne(pending.id);
    expect(await job()).toMatchObject({
      status: 'FAILED',
      lastError: 'Invalid confirmation payload',
    });
    expect(
      (await database.order.findUniqueOrThrow({ where: { id: orderId } }))
        .status,
    ).toBe('CONFIRMED');
  });
});
