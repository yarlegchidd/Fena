import { ApiEndpoint } from '../../common/docs/api-endpoint.decorator.js';
import { email, identifier } from '../../common/docs/api-schema.js';
import {
  confirmationResponse,
  createRequest,
  historyResponse,
  orderResponse,
  previewRequest,
  previewResponse,
} from './order.schemas.js';

const orderId = { name: 'id', required: true, schema: identifier };
const orderNotFound = 'Order does not exist';
const invalidOrder = 'Invalid request, customer, product, price, or coupon';
const reservationConflict =
  'Stock is insufficient or the coupon is already reserved or used';

export const ApiOrderHistory = () =>
  ApiEndpoint({
    summary: 'List a customer’s orders',
    description:
      'Returns up to 20 orders. Pass the returned cursor to load the next page.',
    successDescription: 'Order history page',
    response: historyResponse,
    queries: [
      { name: 'email', required: true, schema: email },
      { name: 'cursor', required: false, schema: identifier },
    ],
    errors: {
      400: 'Invalid email or history cursor',
      404: 'Customer does not exist',
      429: 'Too many customer email requests from this IP',
    },
  });

export const ApiOrderConfirmation = () =>
  ApiEndpoint({
    summary: 'Get order confirmation status',
    successDescription:
      'Delivery status and the simulated message when available',
    response: confirmationResponse,
    params: [orderId],
    errors: { 404: orderNotFound },
  });

export const ApiOrderPreview = () =>
  ApiEndpoint({
    summary: 'Review order totals',
    description:
      'Calculates prices, discounts and VAT without reserving inventory or coupons.',
    successDescription: 'Priced order and its quote version',
    body: previewRequest,
    response: previewResponse,
    errors: {
      400: invalidOrder,
      409: reservationConflict,
      429: 'Too many customer email requests from this IP',
    },
  });

export const ApiCreateOrder = () =>
  ApiEndpoint({
    summary: 'Create an order',
    description:
      'Reserves available stock and an eligible coupon. Reuse the idempotency key if the result is uncertain.',
    successDescription:
      'Order awaiting payment or the original order returned on retry',
    status: 201,
    body: createRequest,
    response: orderResponse,
    errors: {
      400: invalidOrder,
      429: 'Too many customer email requests from this IP',
      409: 'Changed quote, reservation conflict, or idempotency mismatch',
    },
  });

export const ApiOrderDetails = () =>
  ApiEndpoint({
    summary: 'Get an order',
    successDescription: 'Order details, payment status and available actions',
    response: orderResponse,
    params: [orderId],
    errors: { 404: orderNotFound },
  });
