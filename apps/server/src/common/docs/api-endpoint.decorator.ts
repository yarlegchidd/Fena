import { applyDecorators } from '@nestjs/common';
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import type {
  ApiParamOptions,
  ApiQueryOptions,
  SchemaObject,
} from '@nestjs/swagger';
import { array, object, string } from './api-schema.js';

const errorResponse = object({
  statusCode: { type: 'integer' },
  error: string,
  message: { oneOf: [string, array(string)] },
});

interface EndpointDocumentation {
  summary: string;
  description?: string;
  successDescription: string;
  response: SchemaObject;
  status?: number;
  contentType?: string;
  body?: SchemaObject;
  params?: ApiParamOptions[];
  queries?: ApiQueryOptions[];
  errors?: Record<number, string>;
}

export function ApiEndpoint(options: EndpointDocumentation) {
  const decorators = [
    ApiOperation({
      summary: options.summary,
      description: options.description,
    }),
    ApiResponse({
      status: options.status ?? 200,
      description: options.successDescription,
      content: {
        [options.contentType ?? 'application/json']: {
          schema: options.response,
        },
      },
    }),
    ...(options.params ?? []).map((param) => ApiParam(param)),
    ...(options.queries ?? []).map((query) => ApiQuery(query)),
    ...Object.entries(options.errors ?? {}).map(([status, description]) =>
      ApiResponse({
        status: Number(status),
        description,
        schema: errorResponse,
      }),
    ),
  ];
  if (options.body) decorators.push(ApiBody({ schema: options.body }));
  return applyDecorators(...decorators);
}
