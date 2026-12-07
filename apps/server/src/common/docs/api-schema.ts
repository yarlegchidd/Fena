import type { SchemaObject } from '@nestjs/swagger';

export function object(
  properties: Record<string, SchemaObject>,
  required = Object.keys(properties),
): SchemaObject {
  return { type: 'object', properties, required };
}

export function array(items: SchemaObject): SchemaObject {
  return { type: 'array', items };
}

export function enumString(...values: string[]): SchemaObject {
  return { type: 'string', enum: values };
}

export const string: SchemaObject = { type: 'string' };
export const identifier: SchemaObject = {
  ...string,
  minLength: 1,
  maxLength: 128,
};
export const email: SchemaObject = {
  ...string,
  format: 'email',
  maxLength: 254,
};
export const dateTime: SchemaObject = { ...string, format: 'date-time' };
export const currency = enumString('GBP', 'EUR');
export const country = enumString('GB', 'IE');
export const category = {
  type: 'string',
  enum: ['furniture', 'electronics', null],
  nullable: true,
};
export const minorUnits: SchemaObject = {
  type: 'integer',
  minimum: 0,
  maximum: 2147483647,
};
export const quantity: SchemaObject = { ...minorUnits, minimum: 1 };
