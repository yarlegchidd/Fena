import { ApiEndpoint } from '../../common/docs/api-endpoint.decorator.js';
import {
  array,
  category,
  identifier,
  minorUnits,
  object,
  string,
} from '../../common/docs/api-schema.js';

const price = { ...minorUnits, nullable: true };

export const ApiListProducts = () =>
  ApiEndpoint({
    summary: 'List catalog products',
    description:
      'Prices are in minor currency units and exclude VAT. A null price means the product is unavailable in that currency.',
    successDescription: 'Catalog products and prices',
    response: array(
      object({
        id: identifier,
        name: string,
        shortDescription: string,
        category,
        inStock: minorUnits,
        allowSellingWhenOutOfStock: { type: 'boolean' },
        priceList: object({ gbpMinor: price, eurMinor: price }),
      }),
    ),
  });
