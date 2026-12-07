import { ConfigService } from '@nestjs/config';
import type { Environment } from '../config/environment.js';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { isTransactionConflict } from '../database/transaction-conflict.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { databaseTime } from '../database/database-time.js';
import { Prisma } from '../generated/prisma/client.js';
import { CreateOrderDto, PreviewOrderDto } from './order.dto.js';
import { calculatePricing, normalizeItems } from './pricing.js';
import { orderResponse } from './order-response.js';
import { OrderHistoryDto } from './order-query.dto.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly database: PrismaService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  private async quote(tx: Prisma.TransactionClient, input: PreviewOrderDto) {
    const customer = await tx.customer.findUnique({
      where: { email: input.email },
    });
    if (!customer)
      throw new BadRequestException('Customer email does not exist');
    const products = await tx.product.findMany({
      where: { id: { in: input.items.map((item) => item.productId) } },
    });
    const coupon =
      input.couponCode === undefined
        ? null
        : await tx.discountCoupon.findUnique({
            where: {
              customerId_code: {
                customerId: customer.id,
                code: input.couponCode,
              },
            },
          });
    if (input.couponCode !== undefined && (!coupon || coupon.expired))
      throw new BadRequestException('Coupon is not eligible for this customer');
    if (
      coupon &&
      (await tx.order.findFirst({
        where: { couponId: coupon.id, status: { not: 'EXPIRED' } },
        select: { id: true },
      }))
    ) {
      throw new ConflictException('Coupon is already reserved or used');
    }
    const pricing = calculatePricing(
      input.items,
      products,
      customer.orderCurrency,
      customer.deliveryCountry,
      coupon
        ? {
            basisPoints: coupon.discountPercentage.mul(100).toNumber(),
            category: coupon.category,
          }
        : undefined,
    );
    const quoteVersion = createHash('sha256')
      .update(
        JSON.stringify([
          customer.deliveryCountry,
          customer.orderCurrency,
          coupon && [
            coupon.code,
            coupon.discountPercentage.toNumber(),
            coupon.category,
          ],
          pricing.items,
        ]),
      )
      .digest('hex');
    return { customer, products, coupon, pricing, quoteVersion };
  }

  async preview(input: PreviewOrderDto) {
    return this.database.$transaction(
      async (tx) => {
        const { customer, coupon, pricing, quoteVersion } = await this.quote(
          tx,
          input,
        );
        return {
          quoteVersion,
          customerEmail: customer.email,
          deliveryCountry: customer.deliveryCountry,
          currency: customer.orderCurrency,
          coupon: coupon
            ? {
                code: coupon.code,
                discountPercentage: coupon.discountPercentage.toNumber(),
                category: coupon.category,
              }
            : null,
          ...pricing,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async create(input: CreateOrderDto) {
    const items = normalizeItems(input.items);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.database.$transaction(
          async (tx) => {
            const existing = await tx.order.findFirst({
              where: {
                customer: { email: input.email },
                idempotencyKey: input.idempotencyKey,
              },
              include: { items: true },
            });
            if (existing) {
              const previous = normalizeItems(existing.items);
              if (
                (input.couponCode ?? null) !== existing.couponCode ||
                JSON.stringify(items) !== JSON.stringify(previous)
              ) {
                throw new ConflictException(
                  'Idempotency key was already used with a different order',
                );
              }
              return orderResponse(existing, await databaseTime(tx));
            }
            const { customer, products, coupon, pricing, quoteVersion } =
              await this.quote(tx, { ...input, items });
            if (
              input.quoteVersion !== undefined &&
              input.quoteVersion !== quoteVersion
            ) {
              throw new ConflictException(
                'Order details changed. Review the updated totals before placing your order.',
              );
            }
            const reservations = new Map<
              string,
              { stockedQuantity: number; backorderedQuantity: number }
            >();
            for (const item of items) {
              const product = products.find(
                (product) => product.id === item.productId,
              )!;
              const stockedQuantity = Math.min(product.inStock, item.quantity);
              if (stockedQuantity > 0) {
                const result = await tx.product.updateMany({
                  where: { id: product.id, inStock: { gte: stockedQuantity } },
                  data: { inStock: { decrement: stockedQuantity } },
                });
                if (result.count !== 1)
                  throw new ConflictException(
                    'Stock changed; please review the order again',
                  );
              }
              reservations.set(item.productId, {
                stockedQuantity,
                backorderedQuantity: item.quantity - stockedQuantity,
              });
            }
            const createdAt = await databaseTime(tx);
            const { items: lines, ...totals } = pricing;
            const order = await tx.order.create({
              data: {
                customerId: customer.id,
                idempotencyKey: input.idempotencyKey,
                customerEmail: customer.email,
                deliveryCountry: customer.deliveryCountry,
                currency: customer.orderCurrency,
                couponId: coupon?.id,
                couponCode: coupon?.code,
                couponDiscountPercentage: coupon?.discountPercentage,
                couponCategory: coupon?.category,
                ...totals,
                createdAt,
                expiresAt: new Date(
                  createdAt.getTime() +
                    this.config.get('ORDER_EXPIRATION_MINUTES', {
                      infer: true,
                    }) *
                      60_000,
                ),
                items: {
                  create: lines.map((line) => ({
                    ...line,
                    reservation: { create: reservations.get(line.productId)! },
                  })),
                },
              },
              include: { items: true },
            });
            return orderResponse(order, createdAt);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (
          isTransactionConflict(error) ||
          (error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002')
        ) {
          if (attempt < 4) {
            await delay(10 * 2 ** attempt);
            continue;
          }
          throw new ConflictException(
            'Order creation conflicted with another request; please retry',
          );
        }
        throw error;
      }
    }
    throw new ConflictException('Order could not be created');
  }

  async details(id: string) {
    const order = await this.database.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order does not exist');
    return orderResponse(order, await databaseTime(this.database));
  }

  async history(query: OrderHistoryDto) {
    return this.database.$transaction(
      async (tx) => {
        const customer = await tx.customer.findUnique({
          where: { email: query.email },
          select: { id: true },
        });
        if (!customer)
          throw new NotFoundException('Customer email does not exist');
        const cursor = query.cursor
          ? await tx.order.findFirst({
              where: { id: query.cursor, customerId: customer.id },
              select: { id: true, createdAt: true },
            })
          : null;
        if (query.cursor && !cursor)
          throw new BadRequestException('Invalid order history cursor');
        const orders = await tx.order.findMany({
          where: {
            customerId: customer.id,
            ...(cursor
              ? {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
          include: { items: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 21,
        });
        const now = await databaseTime(tx);
        const page = orders.slice(0, 20);
        return {
          orders: page.map((order) => orderResponse(order, now)),
          nextCursor: orders.length > 20 ? page[page.length - 1].id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async confirmation(id: string) {
    if (
      !(await this.database.order.findUnique({
        where: { id },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Order does not exist');
    const job = await this.database.notificationJob.findUnique({
      where: { orderId: id },
      include: { simulatedEmail: true },
    });
    return {
      status: job?.status ?? 'NOT_QUEUED',
      email: job?.simulatedEmail
        ? {
            recipient: job.simulatedEmail.recipient,
            subject: job.simulatedEmail.subject,
            body: job.simulatedEmail.body,
            sentAt: job.simulatedEmail.sentAt,
          }
        : null,
    };
  }
}
