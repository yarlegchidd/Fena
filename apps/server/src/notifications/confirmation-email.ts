import { isEmail } from 'class-validator';
import type { Prisma } from '../generated/prisma/client.js';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function amount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 2147483647
  );
}

export function confirmationEmail(orderId: string, payload: Prisma.JsonValue) {
  if (
    !record(payload) ||
    payload.id !== orderId ||
    typeof payload.customerEmail !== 'string' ||
    !isEmail(payload.customerEmail) ||
    !['GBP', 'EUR'].includes(String(payload.currency)) ||
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    !amount(payload.subtotalMinor) ||
    !amount(payload.discountMinor) ||
    !amount(payload.taxMinor) ||
    !amount(payload.totalMinor)
  ) {
    throw new Error('Invalid confirmation payload');
  }
  const format = (value: number) =>
    new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: String(payload.currency),
    }).format(value / 100);
  const lines = payload.items.map((item: unknown) => {
    if (
      !record(item) ||
      typeof item.productName !== 'string' ||
      !amount(item.quantity) ||
      item.quantity < 1 ||
      !amount(item.subtotalMinor) ||
      !amount(item.discountMinor) ||
      !amount(item.taxMinor) ||
      !amount(item.totalMinor)
    )
      throw new Error('Invalid confirmation item');
    return `${item.productName} x ${item.quantity}: ${format(item.subtotalMinor)}, discount ${format(item.discountMinor)}, VAT ${format(item.taxMinor)}, total ${format(item.totalMinor)}`;
  });
  return {
    recipient: payload.customerEmail,
    subject: `Order ${orderId} confirmed`,
    body: [
      `Thank you. Your payment for order ${orderId} was successful.`,
      '',
      ...lines,
      '',
      `Subtotal: ${format(payload.subtotalMinor)}`,
      `Discount: ${format(payload.discountMinor)}`,
      `VAT: ${format(payload.taxMinor)}`,
      `Total paid: ${format(payload.totalMinor)}`,
    ].join('\n'),
  };
}
