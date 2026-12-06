import { BadRequestException, ConflictException } from '@nestjs/common';
import type {
  Category,
  Currency,
  DeliveryCountry,
  Product,
} from '../generated/prisma/client.js';
import type { OrderLineDto } from './order.dto.js';

const MAX_AMOUNT = 2147483647n;
export const VAT_BASIS_POINTS: Record<DeliveryCountry, number> = {
  GB: 2000,
  IE: 2300,
};

function bounded(value: bigint): number {
  if (value < 0n || value > MAX_AMOUNT)
    throw new BadRequestException(
      'Order amount or quantity exceeds the supported range',
    );
  return Number(value);
}

function percentage(amount: number, basisPoints: number): number {
  return bounded((BigInt(amount) * BigInt(basisPoints) + 5000n) / 10000n);
}

export function normalizeItems(items: OrderLineDto[]): OrderLineDto[] {
  const quantities = new Map<string, number>();
  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1)
      throw new BadRequestException('Quantities must be positive integers');
    quantities.set(
      item.productId,
      bounded(
        BigInt(quantities.get(item.productId) ?? 0) + BigInt(item.quantity),
      ),
    );
  }
  return [...quantities]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
}

export function calculatePricing(
  items: OrderLineDto[],
  products: Product[],
  currency: Currency,
  country: DeliveryCountry,
  coupon?: { basisPoints: number; category: Category | null },
) {
  const byId = new Map(products.map((product) => [product.id, product]));
  let eligible = false;
  const lines = normalizeItems(items).map(({ productId, quantity }) => {
    const product = byId.get(productId);
    if (!product)
      throw new BadRequestException('One or more products do not exist');
    const unitPriceMinor =
      currency === 'GBP' ? product.gbpMinor : product.eurMinor;
    if (unitPriceMinor === null)
      throw new BadRequestException(
        `Product ${productId} has no ${currency} price`,
      );
    if (!product.allowSellingWhenOutOfStock && product.inStock < quantity)
      throw new ConflictException(
        `Insufficient stock for product ${productId}`,
      );
    const subtotalMinor = bounded(BigInt(unitPriceMinor) * BigInt(quantity));
    const applies =
      coupon &&
      (coupon.category === null || coupon.category === product.category);
    if (applies) eligible = true;
    const discountMinor = applies
      ? percentage(subtotalMinor, coupon.basisPoints)
      : 0;
    const vatRateBasisPoints = VAT_BASIS_POINTS[country];
    const taxMinor = percentage(
      subtotalMinor - discountMinor,
      vatRateBasisPoints,
    );
    const totalMinor = bounded(
      BigInt(subtotalMinor - discountMinor) + BigInt(taxMinor),
    );
    return {
      productId,
      productName: product.name,
      category: product.category,
      unitPriceMinor,
      quantity,
      subtotalMinor,
      discountMinor,
      vatRateBasisPoints,
      taxMinor,
      totalMinor,
    };
  });
  if (coupon && !eligible)
    throw new BadRequestException('Coupon does not apply to any order items');
  const sum = (
    field: 'subtotalMinor' | 'discountMinor' | 'taxMinor' | 'totalMinor',
  ) => bounded(lines.reduce((total, line) => total + BigInt(line[field]), 0n));
  return {
    items: lines,
    subtotalMinor: sum('subtotalMinor'),
    discountMinor: sum('discountMinor'),
    taxMinor: sum('taxMinor'),
    totalMinor: sum('totalMinor'),
  };
}
