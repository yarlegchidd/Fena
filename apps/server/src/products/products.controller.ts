import { ApiTags } from '@nestjs/swagger';
import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

import { ApiListProducts } from './docs/api-list-products.decorator.js';

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly database: PrismaService) {}

  @Get()
  @ApiListProducts()
  async list() {
    const products = await this.database.product.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return products.map(({ gbpMinor, eurMinor, ...product }) => ({
      ...product,
      priceList: { gbpMinor, eurMinor },
    }));
  }
}
