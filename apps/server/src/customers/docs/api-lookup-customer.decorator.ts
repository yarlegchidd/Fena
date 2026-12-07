import { ApiEndpoint } from '../../common/docs/api-endpoint.decorator.js';
import {
  array,
  category,
  country,
  currency,
  email,
  identifier,
  object,
  string,
} from '../../common/docs/api-schema.js';

export const ApiLookupCustomer = () =>
  ApiEndpoint({
    summary: 'Look up an existing customer by email',
    description:
      'Returns the customer’s delivery country, currency and coupons.',
    successDescription: 'Customer checkout details',
    queries: [{ name: 'email', required: true, schema: email }],
    response: object({
      email,
      name: string,
      deliveryCountry: country,
      currency,
      coupons: array(
        object({
          code: identifier,
          discountPercentage: { type: 'number', minimum: 0, maximum: 100 },
          category,
          available: { type: 'boolean' },
          unavailableReason: {
            type: 'string',
            enum: ['EXPIRED', 'RESERVED_OR_USED', null],
            nullable: true,
          },
        }),
      ),
    }),
    errors: {
      400: 'Invalid email',
      404: 'Customer does not exist',
      429: 'Too many customer email requests from this IP',
    },
  });
