import { setTimeout as delay } from 'node:timers/promises';
import { isTransactionConflict } from '../database/transaction-conflict.js';
import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { databaseTime } from '../database/database-time.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { orderResponse } from '../orders/order-response.js';
import { PaymentOperationDto, SimulatePaymentDto } from './payment.dto.js';

const include = { items: { include: { reservation: true } } } as const;
type OrderWithReservations = Prisma.OrderGetPayload<{
  include: typeof include;
}>;

@Injectable()
export class PaymentsService {
  constructor(private readonly database: PrismaService) {}

  private async transact<T>(
    orderId: string,
    operation: (
      tx: Prisma.TransactionClient,
      order: OrderWithReservations,
    ) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.database.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
          if (rows.length === 0)
            throw new NotFoundException('Order does not exist');
          const order = await tx.order.findUniqueOrThrow({
            where: { id: orderId },
            include,
          });
          return operation(tx, order);
        });
      } catch (error) {
        if (isTransactionConflict(error)) {
          if (attempt < 2) {
            await delay(10 * 2 ** attempt);
            continue;
          }
          throw new ConflictException(
            'Operation conflicted with another request; please retry',
          );
        }
        throw error;
      }
    }
    throw new ConflictException('Operation could not be completed');
  }

  private requireReservations(
    order: OrderWithReservations,
    status: 'RESERVED' | 'CONSUMED',
  ): void {
    if (
      order.items.length === 0 ||
      order.items.some(
        (item) =>
          !item.reservation ||
          item.reservation.status !== status ||
          item.reservation.stockedQuantity +
            item.reservation.backorderedQuantity !==
            item.quantity,
      )
    ) {
      throw new InternalServerErrorException(
        'Order inventory reservations are inconsistent',
      );
    }
  }

  async pay(orderId: string, input: SimulatePaymentDto) {
    return this.transact(orderId, async (tx, order) => {
      const status = input.outcome === 'success' ? 'SUCCEEDED' : 'FAILED';
      const previous = await tx.paymentAttempt.findUnique({
        where: {
          orderId_idempotencyKey: {
            orderId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (previous) {
        if (previous.status !== status)
          throw new ConflictException(
            'Idempotency key was already used with a different payment outcome',
          );
        return {
          order: orderResponse(order, await databaseTime(tx)),
          payment: this.paymentResponse(previous),
        };
      }
      const now = await databaseTime(tx);
      if (
        order.status !== 'PENDING_PAYMENT' ||
        order.paymentStatus !== 'UNPAID'
      )
        throw new ConflictException('Order is not awaiting payment');
      if (now >= order.expiresAt)
        throw new ConflictException('The payment deadline has expired');
      this.requireReservations(order, 'RESERVED');
      const payment = await tx.paymentAttempt.create({
        data: {
          orderId,
          idempotencyKey: input.idempotencyKey,
          status,
          amountMinor: order.totalMinor,
          currency: order.currency,
          createdAt: now,
        },
      });
      if (status === 'FAILED')
        return {
          order: orderResponse(order, await databaseTime(tx)),
          payment: this.paymentResponse(payment),
        };

      const transitioned = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'UNPAID',
          expiresAt: { gt: now },
        },
        data: { status: 'CONFIRMED', paymentStatus: 'PAID', paidAt: now },
      });
      if (transitioned.count !== 1)
        throw new ConflictException('Order is no longer payable');
      await tx.inventoryReservation.updateMany({
        where: { orderItem: { orderId }, status: 'RESERVED' },
        data: { status: 'CONSUMED' },
      });
      await tx.customer.update({
        where: { id: order.customerId },
        data: { completedOrdersCount: { increment: 1 } },
      });
      const updated = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: true },
      });
      const snapshot = orderResponse(updated, now);
      await tx.notificationJob.create({
        data: {
          orderId,
          eventKey: `order-confirmation:${orderId}`,
          payload: JSON.parse(
            JSON.stringify(snapshot),
          ) as Prisma.InputJsonObject,
        },
      });
      return { order: snapshot, payment: this.paymentResponse(payment) };
    });
  }

  async refund(orderId: string, input: PaymentOperationDto) {
    return this.transact(orderId, async (tx, order) => {
      const previous = await tx.refund.findUnique({ where: { orderId } });
      if (previous) {
        if (previous.idempotencyKey !== input.idempotencyKey)
          throw new ConflictException('Order has already been refunded');
        return {
          order: orderResponse(order, await databaseTime(tx)),
          refund: this.refundResponse(previous),
        };
      }
      if (order.status !== 'CONFIRMED' || order.paymentStatus !== 'PAID')
        throw new ConflictException(
          'Only successfully paid orders can be refunded',
        );
      const payment = await tx.paymentAttempt.findFirst({
        where: { orderId, status: 'SUCCEEDED' },
      });
      if (
        !payment ||
        payment.amountMinor !== order.totalMinor ||
        payment.currency !== order.currency
      )
        throw new ConflictException('Order has no matching successful payment');
      this.requireReservations(order, 'CONSUMED');
      const now = await databaseTime(tx);
      const refund = await tx.refund.create({
        data: {
          orderId,
          idempotencyKey: input.idempotencyKey,
          amountMinor: order.totalMinor,
          currency: order.currency,
          createdAt: now,
        },
      });
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: 'REFUNDED',
          paymentStatus: 'REFUNDED',
          refundedAt: now,
        },
      });
      for (const item of [...order.items].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      )) {
        const stockedQuantity = item.reservation!.stockedQuantity;
        if (stockedQuantity > 0)
          await tx.product.update({
            where: { id: item.productId },
            data: { inStock: { increment: stockedQuantity } },
          });
      }
      await tx.inventoryReservation.updateMany({
        where: { orderItem: { orderId }, status: 'CONSUMED' },
        data: { status: 'REFUNDED' },
      });
      const updated = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: true },
      });
      return {
        order: orderResponse(updated, now),
        refund: this.refundResponse(refund),
      };
    });
  }

  private paymentResponse(payment: Prisma.PaymentAttemptGetPayload<object>) {
    return {
      id: payment.id,
      status: payment.status,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      createdAt: payment.createdAt,
    };
  }

  private refundResponse(refund: Prisma.RefundGetPayload<object>) {
    return {
      id: refund.id,
      amountMinor: refund.amountMinor,
      currency: refund.currency,
      createdAt: refund.createdAt,
    };
  }
}
