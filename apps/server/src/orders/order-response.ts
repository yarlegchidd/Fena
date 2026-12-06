import type { Prisma } from '../generated/prisma/client.js';

export function orderResponse(
  order: Prisma.OrderGetPayload<{ include: { items: true } }>,
  now = new Date(),
) {
  return {
    id: order.id,
    status: order.status,
    paymentStatus: order.paymentStatus,
    availableActions: [
      ...(order.status === 'PENDING_PAYMENT' &&
      order.paymentStatus === 'UNPAID' &&
      order.expiresAt > now
        ? ['pay']
        : []),
      ...(order.status === 'CONFIRMED' && order.paymentStatus === 'PAID'
        ? ['refund']
        : []),
    ],
    customerEmail: order.customerEmail,
    deliveryCountry: order.deliveryCountry,
    currency: order.currency,
    coupon:
      order.couponCode === null
        ? null
        : {
            code: order.couponCode,
            discountPercentage: Number(order.couponDiscountPercentage),
            category: order.couponCategory,
          },
    subtotalMinor: order.subtotalMinor,
    discountMinor: order.discountMinor,
    taxMinor: order.taxMinor,
    totalMinor: order.totalMinor,
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt,
    expiredAt: order.expiredAt,
    refundedAt: order.refundedAt,
    items: [...order.items]
      .sort((a, b) => a.productId.localeCompare(b.productId))
      .map((item) => ({
        productId: item.productId,
        productName: item.productName,
        category: item.category,
        unitPriceMinor: item.unitPriceMinor,
        quantity: item.quantity,
        subtotalMinor: item.subtotalMinor,
        discountMinor: item.discountMinor,
        vatRateBasisPoints: item.vatRateBasisPoints,
        taxMinor: item.taxMinor,
        totalMinor: item.totalMinor,
      })),
  };
}
