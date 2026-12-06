import { calculatePricing, normalizeItems } from './pricing.js';
import type { Product } from '../generated/prisma/client.js';

const product: Product = {
  id: 'desk',
  name: 'Desk',
  shortDescription: 'Fixture',
  inStock: 10,
  allowSellingWhenOutOfStock: false,
  category: 'furniture',
  gbpMinor: 1000,
  eurMinor: 1500,
};
const line = [{ productId: product.id, quantity: 2 }];

describe('order pricing', () => {
  it('uses GBP prices and UK VAT', () => {
    expect(calculatePricing(line, [product], 'GBP', 'GB')).toMatchObject({
      subtotalMinor: 2000,
      discountMinor: 0,
      taxMinor: 400,
      totalMinor: 2400,
    });
  });

  it('uses EUR prices and Irish VAT independently of currency', () => {
    expect(calculatePricing(line, [product], 'EUR', 'IE')).toMatchObject({
      subtotalMinor: 3000,
      taxMinor: 690,
      totalMinor: 3690,
    });
    expect(calculatePricing(line, [product], 'GBP', 'IE').taxMinor).toBe(460);
  });

  it('applies discounts before VAT', () => {
    expect(
      calculatePricing(line, [product], 'GBP', 'GB', {
        basisPoints: 1250,
        category: null,
      }),
    ).toMatchObject({
      subtotalMinor: 2000,
      discountMinor: 250,
      taxMinor: 350,
      totalMinor: 2100,
    });
  });

  it('discounts matching categories only', () => {
    const other = { ...product, id: 'other', category: null };
    const result = calculatePricing(
      [...line, { productId: other.id, quantity: 1 }],
      [product, other],
      'GBP',
      'GB',
      { basisPoints: 1000, category: 'furniture' },
    );
    expect(result).toMatchObject({
      subtotalMinor: 3000,
      discountMinor: 200,
      taxMinor: 560,
      totalMinor: 3360,
    });
  });

  it('rounds half-up at line level and combines duplicate lines first', () => {
    const tiny = { ...product, gbpMinor: 5 };
    expect(
      calculatePricing(
        [{ productId: product.id, quantity: 1 }],
        [tiny],
        'GBP',
        'GB',
        { basisPoints: 1000, category: null },
      ),
    ).toMatchObject({ discountMinor: 1, taxMinor: 1, totalMinor: 5 });
    expect(
      calculatePricing(
        [
          { productId: product.id, quantity: 1 },
          { productId: product.id, quantity: 1 },
        ],
        [tiny],
        'GBP',
        'GB',
        { basisPoints: 1000, category: null },
      ),
    ).toMatchObject({ discountMinor: 1, taxMinor: 2, totalMinor: 11 });
  });

  it('supports a full discount', () => {
    expect(
      calculatePricing(line, [product], 'GBP', 'GB', {
        basisPoints: 10000,
        category: null,
      }),
    ).toMatchObject({ discountMinor: 2000, taxMinor: 0, totalMinor: 0 });
  });

  it('rejects coupons without matching items', () => {
    expect(() =>
      calculatePricing(line, [product], 'GBP', 'GB', {
        basisPoints: 1000,
        category: 'electronics',
      }),
    ).toThrow('Coupon does not apply');
  });

  it('rejects missing currency prices and unknown products', () => {
    expect(() =>
      calculatePricing(line, [{ ...product, gbpMinor: null }], 'GBP', 'GB'),
    ).toThrow('has no GBP price');
    expect(() => calculatePricing(line, [], 'GBP', 'GB')).toThrow(
      'do not exist',
    );
  });

  it('rejects insufficient stock but permits explicitly enabled backorders', () => {
    expect(() =>
      calculatePricing(line, [{ ...product, inStock: 0 }], 'GBP', 'GB'),
    ).toThrow('Insufficient stock');
    expect(
      calculatePricing(
        line,
        [{ ...product, inStock: 0, allowSellingWhenOutOfStock: true }],
        'GBP',
        'GB',
      ).totalMinor,
    ).toBe(2400);
  });

  it('rejects monetary and merged quantity overflow', () => {
    expect(() =>
      calculatePricing(
        line,
        [{ ...product, gbpMinor: 2147483647 }],
        'GBP',
        'GB',
      ),
    ).toThrow('supported range');
    expect(() =>
      normalizeItems([
        { productId: 'a', quantity: 2147483647 },
        { productId: 'a', quantity: 1 },
      ]),
    ).toThrow('supported range');
  });

  it.each([0, -1, 1.5, NaN, Infinity])(
    'rejects invalid quantity %s',
    (quantity) => {
      expect(() => normalizeItems([{ productId: 'a', quantity }])).toThrow(
        'positive integers',
      );
    },
  );
});
