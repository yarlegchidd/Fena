import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import {
  Controller,
  Get,
  NotFoundException,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { CustomerEmailDto } from '../orders/order-query.dto.js';

import { ApiLookupCustomer } from './docs/api-lookup-customer.decorator.js';

@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly database: PrismaService) {}

  @Get('lookup')
  @UseGuards(ThrottlerGuard)
  @ApiLookupCustomer()
  async lookup(@Query() query: CustomerEmailDto) {
    const customer = await this.database.customer.findUnique({
      where: { email: query.email },
      include: {
        discountCoupons: {
          orderBy: { code: 'asc' },
          include: {
            orders: {
              where: { status: { not: 'EXPIRED' } },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    });
    if (!customer) throw new NotFoundException('Customer email does not exist');
    return {
      name: customer.name,
      email: customer.email,
      deliveryCountry: customer.deliveryCountry,
      currency: customer.orderCurrency,
      coupons: customer.discountCoupons.map((coupon) => ({
        code: coupon.code,
        discountPercentage: coupon.discountPercentage.toNumber(),
        category: coupon.category,
        available: !coupon.expired && coupon.orders.length === 0,
        unavailableReason: coupon.expired
          ? 'EXPIRED'
          : coupon.orders.length > 0
            ? 'RESERVED_OR_USED'
            : null,
      })),
    };
  }
}
