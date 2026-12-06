import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly database: PrismaService) {}

  @Get()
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
