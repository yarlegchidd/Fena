import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ProductsController } from './products.controller.js';

@Module({ imports: [DatabaseModule], controllers: [ProductsController] })
export class ProductsModule {}
