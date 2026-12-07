import { ThrottlerGuard } from '@nestjs/throttler';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../src/config/environment.js';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { configureApp } from '../src/http/configure-app.js';

describe('Orders API', () => {
  let app: INestApplication;
  let database: PrismaService;
  let customerId: string;
  let email: string;
  let productId: string;
  let couponId: string;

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
        name: 'Checkout fixture',
        email,
        deliveryCountry: 'GB',
        orderCurrency: 'GBP',
      },
    });
    customerId = customer.id;
    const product = await database.product.create({
      data: {
        name: 'Checkout product',
        shortDescription: 'Fixture',
        inStock: 10,
        gbpMinor: 1000,
        eurMinor: 1500,
        category: 'furniture',
      },
    });
    productId = product.id;
    const coupon = await database.discountCoupon.create({
      data: {
        customerId,
        code: 'FURNITURE10',
        discountPercentage: 10,
        category: 'furniture',
      },
    });
    couponId = coupon.id;
  });

  afterEach(async () => {
    await database.$transaction(async (tx) => {
      const orderWhere = { customerId };
      await tx.notificationJob.deleteMany({ where: { order: orderWhere } });
      await tx.refund.deleteMany({ where: { order: orderWhere } });
      await tx.paymentAttempt.deleteMany({ where: { order: orderWhere } });
      await tx.inventoryReservation.deleteMany({
        where: { orderItem: { order: orderWhere } },
      });
      await tx.orderItem.deleteMany({ where: { order: orderWhere } });
      await tx.order.deleteMany({ where: orderWhere });
      await tx.discountCoupon.deleteMany({ where: { customerId } });
      await tx.customer.delete({ where: { id: customerId } });
      await tx.product.delete({ where: { id: productId } });
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  const payload = (idempotencyKey = randomUUID()) => ({
    email,
    items: [{ productId, quantity: 2 }],
    idempotencyKey,
  });
  const post = (body: object) =>
    request(app.getHttpServer()).post('/api/orders').send(body);

  it('uses the configured payment window for new orders', async () => {
    const config = app.get(ConfigService<Environment, true>);
    const previous = config.get('ORDER_EXPIRATION_MINUTES', { infer: true });
    config.set('ORDER_EXPIRATION_MINUTES', 25);
    try {
      const response = await post(payload()).expect(201);
      expect(
        new Date(response.body.expiresAt).getTime() -
          new Date(response.body.createdAt).getTime(),
      ).toBe(25 * 60_000);
    } finally {
      config.set('ORDER_EXPIRATION_MINUTES', previous);
    }
  });

  it('lists products using the assessment price-list structure', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/products')
      .expect(200);
    expect(response.body).toContainEqual(
      expect.objectContaining({
        id: productId,
        priceList: { gbpMinor: 1000, eurMinor: 1500 },
      }),
    );
  });

  it('previews normalized customer input without reserving stock or coupons', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/orders/preview')
      .send({
        email: ` ${email.toUpperCase()} `,
        items: [{ productId, quantity: 2 }],
        couponCode: 'FURNITURE10',
      })
      .expect(200);
    expect(response.body).toMatchObject({
      customerEmail: email,
      currency: 'GBP',
      subtotalMinor: 2000,
      discountMinor: 200,
      taxMinor: 360,
      totalMinor: 2160,
    });
    expect(await database.order.count({ where: { customerId } })).toBe(0);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(10);
  });

  it('requires a fresh quote before reserving stock when pricing changes', async () => {
    const order = payload();
    const draft = { email: order.email, items: order.items };
    const preview = () =>
      request(app.getHttpServer())
        .post('/api/orders/preview')
        .send(draft)
        .expect(200);
    const first = await preview();
    await database.product.update({
      where: { id: productId },
      data: { gbpMinor: 2000 },
    });

    await post({ ...order, quoteVersion: first.body.quoteVersion }).expect(409);
    expect(await database.order.count({ where: { customerId } })).toBe(0);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(10);

    const updated = await preview();
    const body = { ...order, quoteVersion: updated.body.quoteVersion };
    const created = await post(body).expect(201);
    expect(created.body.totalMinor).toBe(4800);
    await database.product.update({
      where: { id: productId },
      data: { gbpMinor: 3000 },
    });
    expect((await post(body).expect(201)).body).toEqual(created.body);
  });

  it('creates one merged line, reserves inventory, and persists pricing snapshots', async () => {
    const response = await post({
      ...payload(),
      items: [
        { productId, quantity: 1 },
        { productId, quantity: 1 },
      ],
      couponCode: 'FURNITURE10',
    }).expect(201);
    expect(response.body).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'UNPAID',
      subtotalMinor: 2000,
      discountMinor: 200,
      taxMinor: 360,
      totalMinor: 2160,
    });
    expect(response.body.items).toHaveLength(1);
    expect(
      new Date(response.body.expiresAt).getTime() -
        new Date(response.body.createdAt).getTime(),
    ).toBe(600_000);
    const reservation = await database.inventoryReservation.findFirstOrThrow({
      where: { orderItem: { orderId: response.body.id } },
    });
    expect(reservation).toMatchObject({
      stockedQuantity: 2,
      backorderedQuantity: 0,
      status: 'RESERVED',
    });
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(8);
    await database.product.update({
      where: { id: productId },
      data: { gbpMinor: 9999, name: 'Changed' },
    });
    const details = await request(app.getHttpServer())
      .get(`/api/orders/${response.body.id}`)
      .expect(200);
    expect(details.body.items[0]).toMatchObject({
      productName: 'Checkout product',
      unitPriceMinor: 1000,
    });
    expect(details.body).not.toHaveProperty('idempotencyKey');
  });

  it('returns the original order for an equivalent retry without reserving twice', async () => {
    const body = { ...payload(), couponCode: 'FURNITURE10' };
    const first = await post(body).expect(201);
    await database.product.update({
      where: { id: productId },
      data: { inStock: 0, gbpMinor: 9999 },
    });
    const second = await post({
      ...body,
      items: [
        { productId, quantity: 1 },
        { productId, quantity: 1 },
      ],
    }).expect(201);
    expect(second.body).toEqual(first.body);
    expect(await database.order.count({ where: { customerId } })).toBe(1);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(0);
  });

  it('rejects reuse of an idempotency key with a changed order', async () => {
    const body = payload();
    await post(body).expect(201);
    await post({ ...body, items: [{ productId, quantity: 3 }] }).expect(409);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(8);
  });

  it('rejects unknown customers without creating an order', async () => {
    await post({ ...payload(), email: `${randomUUID()}@example.test` }).expect(
      400,
    );
    expect(await database.order.count({ where: { customerId } })).toBe(0);
  });

  it.each([0, -1, 1.5, '2', null])(
    'rejects invalid quantity %j',
    async (quantity) => {
      await post({ ...payload(), items: [{ productId, quantity }] }).expect(
        400,
      );
    },
  );

  it('rejects client-provided prices and empty orders', async () => {
    await post({ ...payload(), totalMinor: 1 }).expect(400);
    await post({ ...payload(), items: [] }).expect(400);
  });

  it.each(['preview', 'create'])(
    'rejects nested item arrays in %s without side effects',
    async (operation) => {
      for (const items of [
        [[]],
        [[{ productId, quantity: 1 }]],
        [{ productId, quantity: 1 }, []],
      ]) {
        const body = { email, items, couponCode: 'FURNITURE10' };
        const response =
          operation === 'preview'
            ? await request(app.getHttpServer())
                .post('/api/orders/preview')
                .send(body)
            : await post({ ...body, idempotencyKey: randomUUID() });
        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({
          statusCode: 400,
          error: 'Bad Request',
        });
      }

      expect(await database.order.count({ where: { customerId } })).toBe(0);
      expect(
        (await database.product.findUniqueOrThrow({ where: { id: productId } }))
          .inStock,
      ).toBe(10);
      expect(
        (
          await database.discountCoupon.findUniqueOrThrow({
            where: { id: couponId },
          })
        ).expired,
      ).toBe(false);
    },
  );

  it('rejects unknown products without changing stock', async () => {
    await post({
      ...payload(),
      items: [
        { productId, quantity: 2 },
        { productId: randomUUID(), quantity: 1 },
      ],
    }).expect(400);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(10);
  });

  it('rejects missing prices and ineligible coupons', async () => {
    await database.product.update({
      where: { id: productId },
      data: { gbpMinor: null },
    });
    await post(payload()).expect(400);
    await database.product.update({
      where: { id: productId },
      data: { gbpMinor: 1000 },
    });
    await post({ ...payload(), couponCode: 'NOT-OWNED' }).expect(400);
    await database.discountCoupon.update({
      where: { id: couponId },
      data: { expired: true },
    });
    await post({ ...payload(), couponCode: 'FURNITURE10' }).expect(400);
  });

  it('rejects a coupon with no matching category', async () => {
    await database.discountCoupon.update({
      where: { id: couponId },
      data: { category: 'electronics' },
    });
    await post({ ...payload(), couponCode: 'FURNITURE10' }).expect(400);
  });

  it('uses the customer currency independently of the delivery-country VAT', async () => {
    await database.customer.update({
      where: { id: customerId },
      data: { deliveryCountry: 'IE', orderCurrency: 'GBP' },
    });
    const response = await post(payload()).expect(201);
    expect(response.body).toMatchObject({
      currency: 'GBP',
      taxMinor: 460,
      totalMinor: 2460,
    });
  });

  it('tracks stocked and backordered quantities separately', async () => {
    await database.product.update({
      where: { id: productId },
      data: { inStock: 1, allowSellingWhenOutOfStock: true },
    });
    const response = await post(payload()).expect(201);
    const reservation = await database.inventoryReservation.findFirstOrThrow({
      where: { orderItem: { orderId: response.body.id } },
    });
    expect(reservation).toMatchObject({
      stockedQuantity: 1,
      backorderedQuantity: 1,
    });
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(0);
  });

  it('rejects insufficient stock atomically', async () => {
    await database.product.update({
      where: { id: productId },
      data: { inStock: 1 },
    });
    await post(payload()).expect(409);
    expect(await database.order.count({ where: { customerId } })).toBe(0);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(1);
  });

  it('does not oversell when concurrent orders compete for the last unit', async () => {
    await database.product.update({
      where: { id: productId },
      data: { inStock: 1 },
    });
    const responses = await Promise.all([
      post({ ...payload(), items: [{ productId, quantity: 1 }] }),
      post({ ...payload(), items: [{ productId, quantity: 1 }] }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(await database.order.count({ where: { customerId } })).toBe(1);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(0);
  });

  it('creates one order for simultaneous identical retries', async () => {
    const body = payload();
    const responses = await Promise.all([post(body), post(body)]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(responses[0].body.id).toBe(responses[1].body.id);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(8);
  });

  it('reserves a coupon once under competing requests and rolls back the losing stock change', async () => {
    const responses = await Promise.all([
      post({ ...payload(), couponCode: 'FURNITURE10' }),
      post({ ...payload(), couponCode: 'FURNITURE10' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(await database.order.count({ where: { customerId } })).toBe(1);
    expect(
      (await database.product.findUniqueOrThrow({ where: { id: productId } }))
        .inStock,
    ).toBe(8);
  });

  it('returns 404 for an unknown order', async () => {
    await request(app.getHttpServer())
      .get(`/api/orders/${randomUUID()}`)
      .expect(404);
  });

  it('looks up customer preferences and coupon availability without management endpoints', async () => {
    const first = await request(app.getHttpServer())
      .get('/api/customers/lookup')
      .query({ email: ` ${email.toUpperCase()} ` })
      .expect(200);
    expect(first.body).toMatchObject({
      email,
      deliveryCountry: 'GB',
      currency: 'GBP',
      coupons: [{ code: 'FURNITURE10', available: true }],
    });
    expect(first.body).not.toHaveProperty('id');
    await post({ ...payload(), couponCode: 'FURNITURE10' }).expect(201);
    const second = await request(app.getHttpServer())
      .get('/api/customers/lookup')
      .query({ email })
      .expect(200);
    expect(second.body.coupons[0].available).toBe(false);
  });

  it('requires a valid existing email for history and lookup', async () => {
    for (const path of ['/api/orders', '/api/customers/lookup']) {
      await request(app.getHttpServer()).get(path).expect(400);
      await request(app.getHttpServer())
        .get(path)
        .query({ email: 'invalid' })
        .expect(400);
      await request(app.getHttpServer())
        .get(path)
        .query({ email: `${randomUUID()}@example.test` })
        .expect(404);
    }
  });

  it('returns empty history and rejects an invalid history cursor', async () => {
    await request(app.getHttpServer())
      .get('/api/orders')
      .query({ email })
      .expect(200)
      .expect({ orders: [], nextCursor: null });
    await request(app.getHttpServer())
      .get('/api/orders')
      .query({ email, cursor: randomUUID() })
      .expect(400);
  });

  it('paginates customer-scoped history in a stable order', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const entries = Array.from({ length: 21 }, (_, index) => ({
      id: randomUUID(),
      customerId,
      idempotencyKey: randomUUID(),
      customerEmail: email,
      deliveryCountry: 'GB' as const,
      currency: 'GBP' as const,
      subtotalMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
      createdAt: new Date(createdAt.getTime() + index),
      expiresAt: new Date(createdAt.getTime() + index + 600_000),
    }));
    await database.order.createMany({ data: entries });
    const first = await request(app.getHttpServer())
      .get('/api/orders')
      .query({ email })
      .expect(200);
    expect(first.body.orders).toHaveLength(20);
    expect(first.body.orders[0].id).toBe(entries[20].id);
    expect(first.body.nextCursor).toBe(entries[1].id);
    const second = await request(app.getHttpServer())
      .get('/api/orders')
      .query({ email, cursor: first.body.nextCursor })
      .expect(200);
    expect(second.body.orders).toHaveLength(1);
    expect(second.body.orders[0].id).toBe(entries[0].id);
    expect(second.body.nextCursor).toBeNull();
    expect(
      first.body.orders.every(
        (order: { customerEmail: string }) => order.customerEmail === email,
      ),
    ).toBe(true);
  });

  it('reports available actions using the server deadline', async () => {
    const created = await post(payload()).expect(201);
    expect(created.body.availableActions).toEqual(['pay']);
    await database.$executeRaw`UPDATE "Order" SET "createdAt" = CURRENT_TIMESTAMP - INTERVAL '11 minutes', "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE "id" = ${created.body.id}`;
    const details = await request(app.getHttpServer())
      .get(`/api/orders/${created.body.id}`)
      .expect(200);
    expect(details.body.availableActions).toEqual([]);
  });

  it('exposes confirmation status and the simulated email without internal job fields', async () => {
    const created = await post(payload()).expect(201);
    await request(app.getHttpServer())
      .get(`/api/orders/${created.body.id}/confirmation`)
      .expect(200)
      .expect({ status: 'NOT_QUEUED', email: null });
    await request(app.getHttpServer())
      .post(`/api/orders/${created.body.id}/payments`)
      .send({ outcome: 'success', idempotencyKey: randomUUID() })
      .expect(200);
    const pending = await request(app.getHttpServer())
      .get(`/api/orders/${created.body.id}/confirmation`)
      .expect(200);
    expect(pending.body).toEqual({ status: 'PENDING', email: null });
    const job = await database.notificationJob.findUniqueOrThrow({
      where: { orderId: created.body.id },
    });
    await database.simulatedEmail.create({
      data: {
        eventKey: job.eventKey,
        recipient: email,
        subject: 'Confirmation',
        body: 'Paid in full',
      },
    });
    await database.notificationJob.update({
      where: { id: job.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    const sent = await request(app.getHttpServer())
      .get(`/api/orders/${created.body.id}/confirmation`)
      .expect(200);
    expect(sent.body).toMatchObject({
      status: 'COMPLETED',
      email: {
        recipient: email,
        subject: 'Confirmation',
        body: 'Paid in full',
      },
    });
    expect(sent.body).not.toHaveProperty('leaseToken');
    expect(sent.body).not.toHaveProperty('payload');
  });
});
