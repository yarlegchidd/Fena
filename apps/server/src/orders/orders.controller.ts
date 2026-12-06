import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CreateOrderDto, PreviewOrderDto } from './order.dto.js';
import { OrdersService } from './orders.service.js';
import { OrderHistoryDto } from './order-query.dto.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  history(@Query() query: OrderHistoryDto) {
    return this.orders.history(query);
  }

  @Get(':id/confirmation')
  confirmation(@Param('id') id: string) {
    return this.orders.confirmation(id);
  }

  @Post('preview')
  @HttpCode(200)
  preview(@Body() input: PreviewOrderDto) {
    return this.orders.preview(input);
  }

  @Post()
  create(@Body() input: CreateOrderDto) {
    return this.orders.create(input);
  }

  @Get(':id')
  details(@Param('id') id: string) {
    return this.orders.details(id);
  }
}
