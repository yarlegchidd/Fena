import {
  array,
  category,
  country,
  currency,
  dateTime,
  email,
  enumString,
  identifier,
  minorUnits,
  object,
  quantity,
  string,
} from '../../common/docs/api-schema.js';

const coupon = object({
  code: identifier,
  discountPercentage: { type: 'number', minimum: 0, maximum: 100 },
  category,
});

const draft = {
  email: { ...email, example: 'alex.gb@example.test' },
  items: {
    ...array(
      object({
        productId: { ...identifier, example: 'demo-product-desk' },
        quantity,
      }),
    ),
    minItems: 1,
    maxItems: 100,
  },
  couponCode: identifier,
};

export const previewRequest = object(draft, ['email', 'items']);
export const createRequest = object(
  {
    ...draft,
    idempotencyKey: identifier,
    quoteVersion: {
      ...string,
      pattern: '^[a-f0-9]{64}$',
      description:
        'Use the value returned by the latest order preview to reject changed pricing.',
    },
  },
  ['email', 'items', 'idempotencyKey'],
);

const totals = {
  subtotalMinor: minorUnits,
  discountMinor: minorUnits,
  taxMinor: minorUnits,
  totalMinor: minorUnits,
};

const pricedOrder = {
  customerEmail: email,
  deliveryCountry: country,
  currency,
  coupon: { ...coupon, nullable: true },
  items: array(
    object({
      productId: identifier,
      productName: string,
      category,
      unitPriceMinor: minorUnits,
      quantity,
      vatRateBasisPoints: minorUnits,
      ...totals,
    }),
  ),
  ...totals,
};

export const previewResponse = object({ ...pricedOrder, quoteVersion: string });
export const orderResponse = object({
  ...pricedOrder,
  id: identifier,
  status: enumString('PENDING_PAYMENT', 'CONFIRMED', 'EXPIRED', 'REFUNDED'),
  paymentStatus: enumString('UNPAID', 'PAID', 'EXPIRED', 'REFUNDED'),
  availableActions: array(enumString('pay', 'refund')),
  createdAt: dateTime,
  expiresAt: dateTime,
  paidAt: { ...dateTime, nullable: true },
  expiredAt: { ...dateTime, nullable: true },
  refundedAt: { ...dateTime, nullable: true },
});

export const historyResponse = object({
  orders: array(orderResponse),
  nextCursor: { ...identifier, nullable: true },
});

export const confirmationResponse = object({
  status: enumString(
    'NOT_QUEUED',
    'PENDING',
    'PROCESSING',
    'COMPLETED',
    'FAILED',
  ),
  email: {
    ...object({
      recipient: email,
      subject: string,
      body: string,
      sentAt: dateTime,
    }),
    nullable: true,
  },
});
