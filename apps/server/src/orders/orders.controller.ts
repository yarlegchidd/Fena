import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CreateOrderDto, PreviewOrderDto } from './order.dto.js';
import { OrdersService } from './orders.service.js';
import { OrderHistoryDto } from './order-query.dto.js';

import {
  ApiOrderHistory,
  ApiOrderConfirmation,
  ApiOrderPreview,
  ApiCreateOrder,
  ApiOrderDetails,
} from './docs/order-endpoints.decorator.js';

@ApiTags('Orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @UseGuards(ThrottlerGuard)
  @ApiOrderHistory()
  history(@Query() query: OrderHistoryDto) {
    return this.orders.history(query);
  }

  @Get(':id/confirmation')
  @ApiOrderConfirmation()
  confirmation(@Param('id') id: string) {
    return this.orders.confirmation(id);
  }

  @Post('preview')
  @UseGuards(ThrottlerGuard)
  @ApiOrderPreview()
  @HttpCode(200)
  preview(@Body() input: PreviewOrderDto) {
    return this.orders.preview(input);
  }

  @Post()
  @UseGuards(ThrottlerGuard)
  @ApiCreateOrder()
  create(@Body() input: CreateOrderDto) {
    return this.orders.create(input);
  }

  @Get(':id')
  @ApiOrderDetails()
  details(@Param('id') id: string) {
    return this.orders.details(id);
  }
}
