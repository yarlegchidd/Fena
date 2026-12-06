import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { demoCustomers, demoProducts } from '../prisma/fixtures.js';
import { seedDemoData } from '../prisma/seed-data.js';

describe('customer and product persistence', () => {
  let app: INestApplication;
  let database: PrismaService;

  const customerData = () => ({
    name: 'Assessment customer',
    email: `${randomUUID()}@example.test`,
    deliveryCountry: 'GB' as const,
    orderCurrency: 'EUR' as const,
  });

  async function withRollback(
    work: (transaction: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    const rollback = new Error('Rollback test fixtures');
    try {
      await database.$transaction(async (transaction) => {
        await work(transaction);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }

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

  it('seeds repeatably without duplicating fixtures or resetting application state', async () => {
    await withRollback(async (transaction) => {
      const unrelated = await transaction.customer.create({
        data: customerData(),
      });
      await seedDemoData(transaction);
      const owner = await transaction.customer.findUniqueOrThrow({
        where: { email: 'alex.gb@example.test' },
      });
      await transaction.customer.update({
        where: { id: owner.id },
        data: { completedOrdersCount: 3, abandonedOrdersCount: 2 },
      });
      await transaction.product.update({
        where: { id: 'demo-product-last-chair' },
        data: { inStock: 0 },
      });
      await transaction.discountCoupon.update({
        where: { customerId_code: { customerId: owner.id, code: 'WELCOME10' } },
        data: { expired: true },
      });

      await seedDemoData(transaction);

      expect(
        await transaction.customer.count({
          where: {
            email: { in: demoCustomers.map((customer) => customer.email) },
          },
        }),
      ).toBe(4);
      expect(
        await transaction.product.count({
          where: { id: { in: demoProducts.map((product) => product.id) } },
        }),
      ).toBe(8);
      expect(
        await transaction.discountCoupon.count({
          where: {
            customer: {
              email: { in: demoCustomers.map((customer) => customer.email) },
            },
          },
        }),
      ).toBe(7);
      expect(
        await transaction.customer.findUniqueOrThrow({
          where: { id: owner.id },
        }),
      ).toMatchObject({ completedOrdersCount: 3, abandonedOrdersCount: 2 });
      expect(
        await transaction.product.findUniqueOrThrow({
          where: { id: 'demo-product-last-chair' },
        }),
      ).toMatchObject({ inStock: 0 });
      expect(
        await transaction.discountCoupon.findUniqueOrThrow({
          where: {
            customerId_code: { customerId: owner.id, code: 'WELCOME10' },
          },
        }),
      ).toMatchObject({ expired: true });
      expect(
        await transaction.customer.findUnique({
          where: { id: unrelated.id },
        }),
      ).not.toBeNull();
    });
  });

  it('preserves independent country/currency choices, coupon ownership, and fractional discounts', async () => {
    await withRollback(async (transaction) => {
      const customer = await transaction.customer.create({
        data: {
          ...customerData(),
          discountCoupons: {
            create: {
              code: 'FURNITURE125',
              discountPercentage: '12.50',
              category: 'furniture',
            },
          },
        },
        include: { discountCoupons: true },
      });
      expect(customer).toMatchObject({
        deliveryCountry: 'GB',
        orderCurrency: 'EUR',
        completedOrdersCount: 0,
        abandonedOrdersCount: 0,
      });
      expect(customer.discountCoupons[0]).toMatchObject({
        customerId: customer.id,
        expired: false,
        category: 'furniture',
      });
      expect(customer.discountCoupons[0].discountPercentage.toString()).toBe(
        '12.5',
      );
    });
  });

  it('allows category-free products and coupons and missing currency prices', async () => {
    await withRollback(async (transaction) => {
      const product = await transaction.product.create({
        data: {
          name: 'GBP-only product',
          shortDescription: 'Fixture',
          gbpMinor: 1234,
        },
      });
      expect(product).toMatchObject({
        gbpMinor: 1234,
        eurMinor: null,
        category: null,
        inStock: 0,
        allowSellingWhenOutOfStock: false,
      });
      const customer = await transaction.customer.create({
        data: customerData(),
      });
      const coupon = await transaction.discountCoupon.create({
        data: { customerId: customer.id, code: 'ALL', discountPercentage: 100 },
      });
      expect(coupon.category).toBeNull();
    });
  });

  it('rejects duplicate customer emails', async () => {
    await expect(
      withRollback(async (transaction) => {
        const data = customerData();
        await transaction.customer.create({ data });
        await transaction.customer.create({ data });
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it.each(['', 'UPPER@example.test', ' spaced@example.test '])(
    'rejects non-normalized email %j',
    async (email) => {
      await expect(
        withRollback(async (transaction) => {
          const customer = await transaction.customer.create({
            data: customerData(),
          });
          await transaction.$executeRaw`UPDATE "Customer" SET "email" = ${email} WHERE "id" = ${customer.id}`;
        }),
      ).rejects.toMatchObject({
        code: 'P2010',
        meta: { driverAdapterError: { cause: { code: '23514' } } },
      });
    },
  );

  it.each(['completed', 'abandoned'])(
    'rejects negative %s order counters',
    async (counter) => {
      await expect(
        withRollback(async (transaction) => {
          const customer = await transaction.customer.create({
            data: customerData(),
          });
          if (counter === 'completed') {
            await transaction.$executeRaw`UPDATE "Customer" SET "completedOrdersCount" = -1 WHERE "id" = ${customer.id}`;
          } else {
            await transaction.$executeRaw`UPDATE "Customer" SET "abandonedOrdersCount" = -1 WHERE "id" = ${customer.id}`;
          }
        }),
      ).rejects.toMatchObject({
        code: 'P2010',
        meta: { driverAdapterError: { cause: { code: '23514' } } },
      });
    },
  );

  it('allows the same coupon code for different customers but not twice for one customer', async () => {
    await expect(
      withRollback(async (transaction) => {
        const first = await transaction.customer.create({
          data: customerData(),
        });
        const second = await transaction.customer.create({
          data: customerData(),
        });
        for (const customerId of [first.id, second.id, first.id]) {
          await transaction.discountCoupon.create({
            data: { customerId, code: 'WELCOME', discountPercentage: 10 },
          });
        }
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects coupons without an existing owner', async () => {
    await expect(
      withRollback(async (transaction) => {
        await transaction.discountCoupon.create({
          data: {
            customerId: randomUUID(),
            code: 'ORPHAN',
            discountPercentage: 10,
          },
        });
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it.each([-0.01, 100.01])(
    'rejects invalid discount percentage %s',
    async (percentage) => {
      await expect(
        withRollback(async (transaction) => {
          const customer = await transaction.customer.create({
            data: customerData(),
          });
          await transaction.$executeRaw`INSERT INTO "DiscountCoupon" ("id", "customerId", "code", "discountPercentage") VALUES (${randomUUID()}, ${customer.id}, 'INVALID', ${percentage})`;
        }),
      ).rejects.toMatchObject({
        code: 'P2010',
        meta: { driverAdapterError: { cause: { code: '23514' } } },
      });
    },
  );

  it.each(['stock', 'GBP', 'EUR'])(
    'rejects negative product %s values',
    async (field) => {
      await expect(
        withRollback(async (transaction) => {
          const product = await transaction.product.create({
            data: { name: 'Product', shortDescription: 'Fixture' },
          });
          if (field === 'stock') {
            await transaction.$executeRaw`UPDATE "Product" SET "inStock" = -1 WHERE "id" = ${product.id}`;
          } else if (field === 'GBP') {
            await transaction.$executeRaw`UPDATE "Product" SET "gbpMinor" = -1 WHERE "id" = ${product.id}`;
          } else {
            await transaction.$executeRaw`UPDATE "Product" SET "eurMinor" = -1 WHERE "id" = ${product.id}`;
          }
        }),
      ).rejects.toMatchObject({
        code: 'P2010',
        meta: { driverAdapterError: { cause: { code: '23514' } } },
      });
    },
  );
});
