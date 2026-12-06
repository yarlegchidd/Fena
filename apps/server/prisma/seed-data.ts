import type { Prisma } from '../src/generated/prisma/client.js';
import { demoCoupons, demoCustomers, demoProducts } from './fixtures.js';

export async function seedDemoData(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  const customerIds = new Map<string, string>();

  for (const data of demoCustomers) {
    const customer = await transaction.customer.upsert({
      where: { email: data.email },
      create: data,
      update: {},
    });
    customerIds.set(customer.email, customer.id);
  }

  for (const data of demoProducts) {
    await transaction.product.upsert({
      where: { id: data.id },
      create: data,
      update: {},
    });
  }

  for (const { customerEmail, data } of demoCoupons) {
    const customerId = customerIds.get(customerEmail);
    if (!customerId) throw new Error('Demo coupon owner is missing');

    await transaction.discountCoupon.upsert({
      where: { customerId_code: { customerId, code: data.code } },
      create: { ...data, customerId },
      update: {},
    });
  }
}
