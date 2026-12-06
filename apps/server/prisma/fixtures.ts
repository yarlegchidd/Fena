import type { Prisma } from '../src/generated/prisma/client.js';

export const demoCustomers = [
  {
    id: 'demo-customer-gb',
    name: 'Alex Morgan (Demo)',
    email: 'alex.gb@example.test',
    deliveryCountry: 'GB',
    orderCurrency: 'GBP',
  },
  {
    id: 'demo-customer-ie',
    name: 'Casey Murphy (Demo)',
    email: 'casey.ie@example.test',
    deliveryCountry: 'IE',
    orderCurrency: 'EUR',
  },
  {
    id: 'demo-customer-gb-eur',
    name: 'Sam Taylor (Demo)',
    email: 'sam.gb@example.test',
    deliveryCountry: 'GB',
    orderCurrency: 'EUR',
  },
  {
    id: 'demo-customer-ie-gbp',
    name: 'Riley Kelly (Demo)',
    email: 'riley.ie@example.test',
    deliveryCountry: 'IE',
    orderCurrency: 'GBP',
  },
] satisfies Prisma.CustomerCreateManyInput[];

export const demoProducts = [
  {
    id: 'demo-product-desk',
    name: 'Oak desk (Demo)',
    shortDescription: 'Furniture available in both currencies.',
    category: 'furniture',
    inStock: 10,
    gbpMinor: 12999,
    eurMinor: 14999,
  },
  {
    id: 'demo-product-headphones',
    name: 'Headphones (Demo)',
    shortDescription: 'Electronics available in both currencies.',
    category: 'electronics',
    inStock: 20,
    gbpMinor: 4999,
    eurMinor: 5999,
  },
  {
    id: 'demo-product-notebook',
    name: 'Notebook (Demo)',
    shortDescription: 'Uncategorized product for global coupon checks.',
    category: null,
    inStock: 30,
    gbpMinor: 333,
    eurMinor: 399,
  },
  {
    id: 'demo-product-last-chair',
    name: 'Last chair (Demo)',
    shortDescription: 'One remaining unit for stock competition checks.',
    category: 'furniture',
    inStock: 1,
    gbpMinor: 7999,
    eurMinor: 9499,
  },
  {
    id: 'demo-product-unavailable-monitor',
    name: 'Unavailable monitor (Demo)',
    shortDescription: 'Out of stock; backorders are disabled.',
    category: 'electronics',
    inStock: 0,
    allowSellingWhenOutOfStock: false,
    gbpMinor: 19999,
    eurMinor: 22999,
  },
  {
    id: 'demo-product-backorder-sofa',
    name: 'Backorder sofa (Demo)',
    shortDescription: 'Out of stock; backorders are allowed.',
    category: 'furniture',
    inStock: 0,
    allowSellingWhenOutOfStock: true,
    gbpMinor: 59999,
    eurMinor: 69999,
  },
  {
    id: 'demo-product-gbp-lamp',
    name: 'GBP-only lamp (Demo)',
    shortDescription: 'No EUR price is available.',
    category: 'furniture',
    inStock: 5,
    gbpMinor: 2499,
    eurMinor: null,
  },
  {
    id: 'demo-product-eur-keyboard',
    name: 'EUR-only keyboard (Demo)',
    shortDescription: 'No GBP price is available.',
    category: 'electronics',
    inStock: 5,
    gbpMinor: null,
    eurMinor: 4599,
  },
] satisfies Prisma.ProductCreateManyInput[];

export const demoCoupons = [
  {
    customerEmail: 'alex.gb@example.test',
    data: {
      id: 'demo-coupon-alex-welcome',
      code: 'WELCOME10',
      discountPercentage: 10,
      category: null,
    },
  },
  {
    customerEmail: 'alex.gb@example.test',
    data: {
      id: 'demo-coupon-alex-furniture',
      code: 'FURNITURE125',
      discountPercentage: '12.50',
      category: 'furniture',
    },
  },
  {
    customerEmail: 'alex.gb@example.test',
    data: {
      id: 'demo-coupon-alex-electronics',
      code: 'ELECTRONICS15',
      discountPercentage: 15,
      category: 'electronics',
    },
  },
  {
    customerEmail: 'alex.gb@example.test',
    data: {
      id: 'demo-coupon-alex-expired',
      code: 'EXPIRED20',
      discountPercentage: 20,
      expired: true,
      category: null,
    },
  },
  {
    customerEmail: 'casey.ie@example.test',
    data: {
      id: 'demo-coupon-casey-welcome',
      code: 'WELCOME10',
      discountPercentage: 10,
      category: null,
    },
  },
  {
    customerEmail: 'casey.ie@example.test',
    data: {
      id: 'demo-coupon-casey-electronics',
      code: 'CASEY25',
      discountPercentage: 25,
      category: 'electronics',
    },
  },
  {
    customerEmail: 'sam.gb@example.test',
    data: {
      id: 'demo-coupon-sam-global',
      code: 'SAM5',
      discountPercentage: 5,
      category: null,
    },
  },
] satisfies Array<{
  customerEmail: string;
  data: Prisma.DiscountCouponCreateWithoutCustomerInput;
}>;
