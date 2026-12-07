import { ThrottlerGuard } from '@nestjs/throttler';
import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { configureApp } from '../src/http/configure-app.js';

describe('Payment and refund operations', () => {
  let app: INestApplication;
  let database: PrismaService;
  let customerId: string;
  let email: string;
  let productId: string;
  let orderId: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    database = app.get(PrismaService);
  });

  beforeEach(async () => {
    email = `${randomUUID()}@example.test`;
    const customer = await database.customer.create({
      data: {
        name: 'Payment fixture',
        email,
        deliveryCountry: 'GB',
        orderCurrency: 'GBP',
      },
    });
    customerId = customer.id;
    await database.discountCoupon.create({
      data: { customerId, code: 'OWN10', discountPercentage: 10 },
    });
    const product = await database.product.create({
      data: {
        name: 'Payment product',
        shortDescription: 'Fixture',
        inStock: 10,
        gbpMinor: 1000,
        eurMinor: 1500,
        category: 'furniture',
      },
    });
    productId = product.id;
    const response = await request(app.getHttpServer())
      .post('/api/orders')
      .send({
        email,
        items: [{ productId, quantity: 2 }],
        idempotencyKey: randomUUID(),
        couponCode: 'OWN10',
      })
      .expect(201);
    orderId = response.body.id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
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

  const pay = (outcome = 'success', idempotencyKey = randomUUID()) =>
    request(app.getHttpServer())
      .post(`/api/orders/${orderId}/payments`)
      .send({ outcome, idempotencyKey });
  const refund = (idempotencyKey = randomUUID()) =>
    request(app.getHttpServer())
      .post(`/api/orders/${orderId}/refunds`)
      .send({ idempotencyKey });
  const stock = async () =>
    (await database.product.findUniqueOrThrow({ where: { id: productId } }))
      .inStock;
  const customer = () =>
    database.customer.findUniqueOrThrow({ where: { id: customerId } });

  it('completes payment, consumes reservations, counts once, and durably queues a confirmation', async () => {
    const response = await pay().expect(200);
    expect(response.body.order).toMatchObject({
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      totalMinor: 2160,
    });
    expect(response.body.payment).toMatchObject({
      status: 'SUCCEEDED',
      amountMinor: 2160,
      currency: 'GBP',
    });
    expect(response.body.payment).not.toHaveProperty('idempotencyKey');
    expect(await stock()).toBe(8);
    expect(await customer()).toMatchObject({
      completedOrdersCount: 1,
      abandonedOrdersCount: 0,
    });
    expect(
      await database.inventoryReservation.findFirstOrThrow({
        where: { orderItem: { orderId } },
      }),
    ).toMatchObject({ status: 'CONSUMED', stockedQuantity: 2 });
    const job = await database.notificationJob.findUniqueOrThrow({
      where: { orderId },
    });
    expect(job).toMatchObject({
      status: 'PENDING',
      attempts: 0,
      payload: {
        id: orderId,
        customerEmail: email,
        totalMinor: 2160,
        status: 'CONFIRMED',
      },
    });
  });

  it('records failure without extending the deadline and permits a new successful attempt', async () => {
    const before = await database.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    const key = randomUUID();
    const failed = await pay('failure', key).expect(200);
    expect(failed.body).toMatchObject({
      order: { status: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' },
      payment: { status: 'FAILED' },
    });
    expect((await customer()).completedOrdersCount).toBe(0);
    expect(await database.notificationJob.count({ where: { orderId } })).toBe(
      0,
    );
    const retry = await pay('failure', key).expect(200);
    expect(retry.body.payment.id).toBe(failed.body.payment.id);
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(1);
    expect(await stock()).toBe(8);
    const paid = await pay().expect(200);
    expect(paid.body.order.expiresAt).toBe(before.expiresAt.toISOString());
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(2);
  });

  it('rejects changed outcomes for an existing payment key', async () => {
    const key = randomUUID();
    await pay('failure', key).expect(200);
    await pay('success', key).expect(409);
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(1);
    expect((await customer()).completedOrdersCount).toBe(0);
  });

  it('rejects overdue payment independently of worker status', async () => {
    await database.$executeRaw`UPDATE "Order" SET "createdAt" = CURRENT_TIMESTAMP - INTERVAL '11 minutes', "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE "id" = ${orderId}`;
    await pay().expect(409);
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(0);
    expect((await customer()).completedOrdersCount).toBe(0);
  });

  it('rejects success and failure attempts on explicitly expired orders', async () => {
    await database.$executeRaw`UPDATE "Order" SET "createdAt" = CURRENT_TIMESTAMP - INTERVAL '11 minutes', "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute', "expiredAt" = CURRENT_TIMESTAMP, "status" = 'EXPIRED', "paymentStatus" = 'EXPIRED' WHERE "id" = ${orderId}`;
    await pay().expect(409);
    await pay('failure').expect(409);
  });

  it('deduplicates simultaneous successful payment retries', async () => {
    const key = randomUUID();
    const responses = await Promise.all([
      pay('success', key),
      pay('success', key),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(responses[0].body.payment.id).toBe(responses[1].body.payment.id);
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(1);
    expect(await database.notificationJob.count({ where: { orderId } })).toBe(
      1,
    );
    expect((await customer()).completedOrdersCount).toBe(1);
  });

  it('accepts only one competing payment with different keys', async () => {
    const responses = await Promise.all([pay(), pay()]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(1);
    expect((await customer()).completedOrdersCount).toBe(1);
  });

  it('rolls back payment if its durable notification cannot be recorded', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await database.notificationJob.create({
      data: { orderId, eventKey: `existing:${orderId}`, payload: {} },
    });
    await pay().expect(500);
    expect(
      await database.order.findUniqueOrThrow({ where: { id: orderId } }),
    ).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'UNPAID',
      paidAt: null,
    });
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(0);
    expect((await customer()).completedOrdersCount).toBe(0);
    expect(
      await database.inventoryReservation.findFirstOrThrow({
        where: { orderItem: { orderId } },
      }),
    ).toMatchObject({ status: 'RESERVED' });
  });

  it('rejects refunds before successful payment', async () => {
    await refund().expect(409);
    await pay('failure').expect(200);
    await refund().expect(409);
    expect(await database.refund.count({ where: { orderId } })).toBe(0);
  });

  it('refunds the paid snapshot, restores stock once, and preserves historical counters', async () => {
    await pay().expect(200);
    await database.product.update({
      where: { id: productId },
      data: { gbpMinor: 9999 },
    });
    const key = randomUUID();
    const response = await refund(key).expect(200);
    expect(response.body).toMatchObject({
      order: {
        status: 'REFUNDED',
        paymentStatus: 'REFUNDED',
        totalMinor: 2160,
      },
      refund: { amountMinor: 2160, currency: 'GBP' },
    });
    expect(await stock()).toBe(10);
    expect(await customer()).toMatchObject({
      completedOrdersCount: 1,
      abandonedOrdersCount: 0,
    });
    const repeated = await refund(key).expect(200);
    expect(repeated.body.refund.id).toBe(response.body.refund.id);
    expect(await stock()).toBe(10);
    expect(await database.refund.count({ where: { orderId } })).toBe(1);
    expect(
      await database.inventoryReservation.findFirstOrThrow({
        where: { orderItem: { orderId } },
      }),
    ).toMatchObject({ status: 'REFUNDED' });
    await refund().expect(409);
  });

  it('does not turn refunded backorders into stock', async () => {
    await database.$transaction(async (tx) => {
      await tx.inventoryReservation.updateMany({
        where: { orderItem: { orderId } },
        data: { stockedQuantity: 1, backorderedQuantity: 1 },
      });
      await tx.product.update({
        where: { id: productId },
        data: { inStock: 0, allowSellingWhenOutOfStock: true },
      });
    });
    await pay().expect(200);
    await refund().expect(200);
    expect(await stock()).toBe(1);
  });

  it('deduplicates concurrent refunds with the same key', async () => {
    await pay().expect(200);
    const key = randomUUID();
    const responses = await Promise.all([refund(key), refund(key)]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(responses[0].body.refund.id).toBe(responses[1].body.refund.id);
    expect(await stock()).toBe(10);
    expect(await database.refund.count({ where: { orderId } })).toBe(1);
  });

  it('allows one refund under competing distinct requests', async () => {
    await pay().expect(200);
    const responses = await Promise.all([refund(), refund()]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect(await stock()).toBe(10);
  });

  it('preserves the original payment result after refund without paying again', async () => {
    const key = randomUUID();
    const first = await pay('success', key).expect(200);
    await refund().expect(200);
    const retry = await pay('success', key).expect(200);
    expect(retry.body.payment.id).toBe(first.body.payment.id);
    expect(retry.body.order.status).toBe('REFUNDED');
    await pay().expect(409);
    expect((await customer()).completedOrdersCount).toBe(1);
  });

  it('does not restore coupon eligibility after a refund', async () => {
    await pay().expect(200);
    await refund().expect(200);
    await request(app.getHttpServer())
      .post('/api/orders')
      .send({
        email,
        items: [{ productId, quantity: 1 }],
        idempotencyKey: randomUUID(),
        couponCode: 'OWN10',
      })
      .expect(409);
  });

  it('rejects unsupported payloads and client-selected amounts', async () => {
    const endpoint = `/api/orders/${orderId}/payments`;
    for (const body of [
      { outcome: 'success' },
      { idempotencyKey: '', outcome: 'success' },
      { idempotencyKey: randomUUID(), outcome: 'unknown' },
      { idempotencyKey: randomUUID(), outcome: 'success', amountMinor: 1 },
    ]) {
      await request(app.getHttpServer()).post(endpoint).send(body).expect(400);
    }
    await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/refunds`)
      .send({ idempotencyKey: randomUUID(), amountMinor: 1 })
      .expect(400);
    expect(await database.paymentAttempt.count({ where: { orderId } })).toBe(0);
  });

  it('returns 404 for unknown orders', async () => {
    await request(app.getHttpServer())
      .post(`/api/orders/${randomUUID()}/payments`)
      .send({ idempotencyKey: randomUUID(), outcome: 'success' })
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/orders/${randomUUID()}/refunds`)
      .send({ idempotencyKey: randomUUID() })
      .expect(404);
  });

  it('uses database time for payment actions even if the application clock is ahead', async () => {
    const key = randomUUID();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2040-01-01T00:00:00.000Z'));
    try {
      const first = await pay('failure', key).expect(200);
      expect(first.body.order.availableActions).toEqual(['pay']);
      const retry = await pay('failure', key).expect(200);
      expect(retry.body.order.availableActions).toEqual(['pay']);
      expect(retry.body.payment.id).toBe(first.body.payment.id);
    } finally {
      vi.useRealTimers();
    }
  });
});
