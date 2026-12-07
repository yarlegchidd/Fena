import { ApiEndpoint } from '../../common/docs/api-endpoint.decorator.js';
import {
  currency,
  dateTime,
  enumString,
  identifier,
  minorUnits,
  object,
} from '../../common/docs/api-schema.js';
import { orderResponse } from '../../orders/docs/order.schemas.js';

const orderId = { name: 'orderId', required: true, schema: identifier };
const transaction = {
  id: identifier,
  amountMinor: minorUnits,
  currency,
  createdAt: dateTime,
};
const idempotencyKey = {
  ...identifier,
  description: 'Reuse this key when retrying the same operation.',
};
const errors = { 400: 'Invalid request', 404: 'Order does not exist' };

export const ApiPayOrder = () =>
  ApiEndpoint({
    summary: 'Simulate an order payment',
    description:
      'A simulated decline returns HTTP 200 with payment status FAILED. A successful payment queues an order confirmation.',
    successDescription: 'Order and recorded payment attempt',
    params: [orderId],
    body: object({ idempotencyKey, outcome: enumString('success', 'failure') }),
    response: object({
      order: orderResponse,
      payment: object({
        ...transaction,
        status: enumString('SUCCEEDED', 'FAILED'),
      }),
    }),
    errors: {
      ...errors,
      409: 'Order cannot be paid or the idempotency key conflicts',
    },
  });

export const ApiRefundOrder = () =>
  ApiEndpoint({
    summary: 'Request a simulated full refund',
    successDescription: 'Order and recorded refund',
    params: [orderId],
    body: object({ idempotencyKey }),
    response: object({ order: orderResponse, refund: object(transaction) }),
    errors: {
      ...errors,
      409: 'Order cannot be refunded or the idempotency key conflicts',
    },
  });
