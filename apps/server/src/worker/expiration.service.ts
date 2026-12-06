import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { databaseTime } from '../database/database-time.js';

@Injectable()
export class ExpirationService {
  private readonly logger = new Logger(ExpirationService.name);
  constructor(private readonly database: PrismaService) {}

  async expire(orderId: string): Promise<boolean> {
    return this.database.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "status" = 'PENDING_PAYMENT' AND "paymentStatus" = 'UNPAID' AND "expiresAt" <= clock_timestamp() FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return false;
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: { include: { reservation: true } } },
      });
      if (
        order.items.length === 0 ||
        order.items.some(
          (item) =>
            !item.reservation ||
            item.reservation.status !== 'RESERVED' ||
            item.reservation.stockedQuantity +
              item.reservation.backorderedQuantity !==
              item.quantity,
        )
      ) {
        throw new Error(
          'Cannot expire an order with inconsistent inventory reservations',
        );
      }
      const now = await databaseTime(tx);
      await tx.order.update({
        where: { id: orderId },
        data: { status: 'EXPIRED', paymentStatus: 'EXPIRED', expiredAt: now },
      });
      for (const item of [...order.items].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      )) {
        const quantity = item.reservation!.stockedQuantity;
        if (quantity > 0)
          await tx.product.update({
            where: { id: item.productId },
            data: { inStock: { increment: quantity } },
          });
      }
      await tx.inventoryReservation.updateMany({
        where: { orderItem: { orderId }, status: 'RESERVED' },
        data: { status: 'RELEASED' },
      });
      await tx.customer.update({
        where: { id: order.customerId },
        data: { abandonedOrdersCount: { increment: 1 } },
      });
      return true;
    });
  }

  async processBatch(): Promise<void> {
    const due = await this.database.$queryRaw<
      Array<{ id: string }>
    >`SELECT "id" FROM "Order" WHERE "status" = 'PENDING_PAYMENT' AND "paymentStatus" = 'UNPAID' AND "expiresAt" <= clock_timestamp() ORDER BY "expiresAt", "id" LIMIT 20`;
    for (const order of due) {
      try {
        await this.expire(order.id);
      } catch (error) {
        this.logger.error(
          `Expiration failed for order ${order.id}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
  }
}
