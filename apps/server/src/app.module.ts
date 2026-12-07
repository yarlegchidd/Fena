import { Module } from '@nestjs/common';
import { ApplicationConfigModule } from './config/application-config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { RateLimitingModule } from './http/rate-limiting.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ProductsModule } from './products/products.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { CustomersModule } from './customers/customers.module.js';

@Module({
  imports: [
    ApplicationConfigModule,
    RateLimitingModule,
    DatabaseModule,
    HealthModule,
    OrdersModule,
    ProductsModule,
    PaymentsModule,
    CustomersModule,
  ],
})
export class AppModule {}
