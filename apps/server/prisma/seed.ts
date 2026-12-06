import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { validateEnvironment } from '../src/config/environment.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { demoCoupons, demoCustomers, demoProducts } from './fixtures.js';
import { seedDemoData } from './seed-data.js';

config({
  path: fileURLToPath(new URL('../../../.env', import.meta.url)),
  quiet: true,
});
const environment = validateEnvironment(process.env);
const database = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: environment.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  }),
});

try {
  await database.$transaction(seedDemoData);
  console.log(
    `Demo seed complete: ${demoCustomers.length} customers, ${demoProducts.length} products, ${demoCoupons.length} coupons ensured. Existing records preserved.`,
  );
  console.log(
    `Demo customer emails: ${demoCustomers.map((customer) => customer.email).join(', ')}`,
  );
} finally {
  await database.$disconnect();
}
