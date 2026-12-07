import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';

const createdAt = new Date('2026-01-01T00:00:00.000Z');
const expiresAt = new Date(createdAt.getTime() + 600_000);
const paidAt = new Date(createdAt.getTime() + 60_000);
const checkViolation = {
  code: 'P2010',
  meta: { driverAdapterError: { cause: { code: '23514' } } },
};

describe('Orders database invariants', () => {
  let app: INestApplication;
  let database: PrismaService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    database = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  async function rollback(
    work: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    const sentinel = new Error('Rollback fixtures');
    try {
      await database.$transaction(async (tx) => {
        await work(tx);
        throw sentinel;
      });
    } catch (error) {
      if (error !== sentinel) throw error;
    }
  }

  async function fixture(tx: Prisma.TransactionClient) {
    const customer = await tx.customer.create({
      data: {
        name: 'Order customer',
        email: `${randomUUID()}@example.test`,
        deliveryCountry: 'GB',
        orderCurrency: 'GBP',
      },
    });
    const product = await tx.product.create({
      data: {
        name: 'Original product',
        shortDescription: 'Fixture',
        inStock: 2,
        gbpMinor: 1000,
        category: 'furniture',
      },
    });
    const data = {
      customerId: customer.id,
      idempotencyKey: randomUUID(),
      customerEmail: customer.email,
      deliveryCountry: 'GB' as const,
      currency: 'GBP' as const,
      subtotalMinor: 2000,
      taxMinor: 400,
      totalMinor: 2400,
      createdAt,
      expiresAt,
    };
    const order = await tx.order.create({ data });
    const item = await tx.orderItem.create({
      data: {
        orderId: order.id,
        productId: product.id,
        productName: product.name,
        category: product.category,
        unitPriceMinor: 1000,
        quantity: 2,
        subtotalMinor: 2000,
        vatRateBasisPoints: 2000,
        taxMinor: 400,
        totalMinor: 2400,
        reservation: { create: { stockedQuantity: 1, backorderedQuantity: 1 } },
      },
    });
    return { customer, product, order, item, data };
  }

  it('preserves snapshots when the customer and catalog change', async () => {
    await rollback(async (tx) => {
      const { customer, product, order, item } = await fixture(tx);
      await tx.customer.update({
        where: { id: customer.id },
        data: { email: `${randomUUID()}@example.test`, orderCurrency: 'EUR' },
      });
      await tx.product.update({
        where: { id: product.id },
        data: { name: 'Changed product', gbpMinor: 9999 },
      });
      expect(
        await tx.order.findUniqueOrThrow({ where: { id: order.id } }),
      ).toMatchObject({
        customerEmail: customer.email,
        currency: 'GBP',
        totalMinor: 2400,
        status: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
      });
      expect(
        await tx.orderItem.findUniqueOrThrow({
          where: { id: item.id },
          include: { reservation: true },
        }),
      ).toMatchObject({
        productName: 'Original product',
        unitPriceMinor: 1000,
        reservation: {
          stockedQuantity: 1,
          backorderedQuantity: 1,
          status: 'RESERVED',
        },
      });
    });
  });

  it('prevents duplicate order creation keys for one customer', async () => {
    await expect(
      rollback(async (tx) => {
        const { data } = await fixture(tx);
        await tx.order.create({ data });
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects inconsistent order/payment statuses', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        await tx.$executeRaw`UPDATE "Order" SET "paymentStatus" = 'PAID' WHERE "id" = ${order.id}`;
      }),
    ).rejects.toMatchObject(checkViolation);
  });

  it('rejects payment at the expiration deadline', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        await tx.$executeRaw`UPDATE "Order" SET "status" = 'CONFIRMED', "paymentStatus" = 'PAID', "paidAt" = "expiresAt" WHERE "id" = ${order.id}`;
      }),
    ).rejects.toMatchObject(checkViolation);
  });

  it.each(['0 seconds', '-1 minute'])(
    'rejects expiration at or before creation (%s)',
    async (offset) => {
      await expect(
        rollback(async (tx) => {
          const { order } = await fixture(tx);
          await tx.$executeRaw`UPDATE "Order" SET "expiresAt" = "createdAt" + ${offset}::interval WHERE "id" = ${order.id}`;
        }),
      ).rejects.toMatchObject(checkViolation);
    },
  );

  it.each(['order total', 'item total', 'quantity', 'reservation'])(
    'rejects invalid %s values',
    async (field) => {
      await expect(
        rollback(async (tx) => {
          const { order, item } = await fixture(tx);
          if (field === 'order total')
            await tx.$executeRaw`UPDATE "Order" SET "totalMinor" = 1 WHERE "id" = ${order.id}`;
          else if (field === 'item total')
            await tx.$executeRaw`UPDATE "OrderItem" SET "totalMinor" = 1 WHERE "id" = ${item.id}`;
          else if (field === 'quantity')
            await tx.$executeRaw`UPDATE "OrderItem" SET "quantity" = 0 WHERE "id" = ${item.id}`;
          else
            await tx.$executeRaw`UPDATE "InventoryReservation" SET "stockedQuantity" = -1 WHERE "orderItemId" = ${item.id}`;
        }),
      ).rejects.toMatchObject(checkViolation);
    },
  );

  it('rejects a coupon owned by a different customer', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        const other = await tx.customer.create({
          data: {
            name: 'Other',
            email: `${randomUUID()}@example.test`,
            deliveryCountry: 'IE',
            orderCurrency: 'EUR',
          },
        });
        const coupon = await tx.discountCoupon.create({
          data: {
            customerId: other.id,
            code: 'OTHER10',
            discountPercentage: 10,
          },
        });
        await tx.order.update({
          where: { id: order.id },
          data: {
            couponId: coupon.id,
            couponCode: coupon.code,
            couponDiscountPercentage: coupon.discountPercentage,
          },
        });
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('prevents reserving one coupon for two active orders', async () => {
    await expect(
      rollback(async (tx) => {
        const { order, customer, data } = await fixture(tx);
        const coupon = await tx.discountCoupon.create({
          data: {
            customerId: customer.id,
            code: 'SINGLE10',
            discountPercentage: 10,
          },
        });
        const couponData = {
          couponId: coupon.id,
          couponCode: coupon.code,
          couponDiscountPercentage: coupon.discountPercentage,
        };
        await tx.order.update({ where: { id: order.id }, data: couponData });
        await tx.order.create({
          data: { ...data, ...couponData, idempotencyKey: randomUUID() },
        });
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows coupon reuse after expiration', async () => {
    await rollback(async (tx) => {
      const { order, customer, data } = await fixture(tx);
      const coupon = await tx.discountCoupon.create({
        data: {
          customerId: customer.id,
          code: 'RELEASE10',
          discountPercentage: 10,
        },
      });
      const couponData = {
        couponId: coupon.id,
        couponCode: coupon.code,
        couponDiscountPercentage: coupon.discountPercentage,
      };
      await tx.order.update({
        where: { id: order.id },
        data: {
          ...couponData,
          status: 'EXPIRED',
          paymentStatus: 'EXPIRED',
          expiredAt: expiresAt,
        },
      });
      const next = await tx.order.create({
        data: { ...data, ...couponData, idempotencyKey: randomUUID() },
      });
      expect(next.couponId).toBe(coupon.id);
    });
  });

  it('allows failed attempts but only one successful payment per order', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        for (const status of [
          'FAILED',
          'FAILED',
          'SUCCEEDED',
          'SUCCEEDED',
        ] as const) {
          await tx.paymentAttempt.create({
            data: {
              orderId: order.id,
              idempotencyKey: randomUUID(),
              status,
              amountMinor: order.totalMinor,
              currency: order.currency,
            },
          });
        }
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('prevents duplicate payment attempt keys', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        const data = {
          orderId: order.id,
          idempotencyKey: randomUUID(),
          status: 'FAILED' as const,
          amountMinor: order.totalMinor,
          currency: order.currency,
        };
        await tx.paymentAttempt.create({ data });
        await tx.paymentAttempt.create({ data });
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows the paid/refunded lifecycle and prevents a second refund', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        await tx.order.update({
          where: { id: order.id },
          data: { status: 'CONFIRMED', paymentStatus: 'PAID', paidAt },
        });
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: 'REFUNDED',
            paymentStatus: 'REFUNDED',
            refundedAt: new Date(paidAt.getTime() + 1000),
          },
        });
        for (let i = 0; i < 2; i++)
          await tx.refund.create({
            data: {
              orderId: order.id,
              idempotencyKey: randomUUID(),
              amountMinor: order.totalMinor,
              currency: order.currency,
            },
          });
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('persists a leased notification and its completed state', async () => {
    await rollback(async (tx) => {
      const { order } = await fixture(tx);
      const job = await tx.notificationJob.create({
        data: {
          orderId: order.id,
          eventKey: `confirmation:${order.id}`,
          payload: { email: order.customerEmail, totalMinor: order.totalMinor },
        },
      });
      const claimed = await tx.notificationJob.update({
        where: { id: job.id },
        data: {
          status: 'PROCESSING',
          attempts: { increment: 1 },
          leaseUntil: new Date(Date.now() + 30_000),
          leaseToken: randomUUID(),
        },
      });
      expect(claimed.leaseToken).not.toBeNull();
      const completed = await tx.notificationJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          leaseUntil: null,
          leaseToken: null,
          completedAt: new Date(),
        },
      });
      expect(completed).toMatchObject({
        status: 'COMPLETED',
        attempts: 1,
        leaseToken: null,
      });
    });
  });

  it('prevents duplicate confirmation jobs', async () => {
    await expect(
      rollback(async (tx) => {
        const { order } = await fixture(tx);
        for (let i = 0; i < 2; i++)
          await tx.notificationJob.create({
            data: { orderId: order.id, eventKey: randomUUID(), payload: {} },
          });
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it.each(['lease', 'attempts', 'completion'])(
    'rejects invalid notification %s state',
    async (field) => {
      await expect(
        rollback(async (tx) => {
          const { order } = await fixture(tx);
          const job = await tx.notificationJob.create({
            data: { orderId: order.id, eventKey: randomUUID(), payload: {} },
          });
          if (field === 'lease')
            await tx.$executeRaw`UPDATE "NotificationJob" SET "status" = 'PROCESSING' WHERE "id" = ${job.id}`;
          else if (field === 'attempts')
            await tx.$executeRaw`UPDATE "NotificationJob" SET "attempts" = "maxAttempts" + 1 WHERE "id" = ${job.id}`;
          else
            await tx.$executeRaw`UPDATE "NotificationJob" SET "status" = 'COMPLETED' WHERE "id" = ${job.id}`;
        }),
      ).rejects.toMatchObject(checkViolation);
    },
  );
});
