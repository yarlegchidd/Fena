import { confirmationEmail } from './confirmation-email.js';

const payload = {
  id: 'order-1',
  customerEmail: 'customer@example.test',
  currency: 'GBP',
  subtotalMinor: 2000,
  discountMinor: 200,
  taxMinor: 360,
  totalMinor: 2160,
  items: [
    {
      productName: 'Desk',
      quantity: 2,
      subtotalMinor: 2000,
      discountMinor: 200,
      taxMinor: 360,
      totalMinor: 2160,
    },
  ],
};

describe('confirmation rendering', () => {
  it('renders order items, discounts, VAT, and the paid total', () => {
    const message = confirmationEmail('order-1', payload);
    expect(message.recipient).toBe('customer@example.test');
    expect(message.body).toContain('Desk x 2');
    expect(message.body).toContain('Discount: £2.00');
    expect(message.body).toContain('VAT: £3.60');
    expect(message.body).toContain('Total paid: £21.60');
  });

  it('formats the snapshotted order currency', () => {
    expect(
      confirmationEmail('order-1', { ...payload, currency: 'EUR' }).body,
    ).toContain('€21.60');
  });

  it.each([
    {},
    { ...payload, customerEmail: 'invalid' },
    { ...payload, id: 'different' },
    { ...payload, items: [] },
    { ...payload, totalMinor: -1 },
  ])('rejects invalid payload %j', (input) => {
    expect(() => confirmationEmail('order-1', input)).toThrow(
      'Invalid confirmation',
    );
  });
});
