import { ApiEndpoint } from './api-endpoint.decorator.js';
import { string } from './api-schema.js';

export const ApiRoot = () =>
  ApiEndpoint({
    summary: 'Get the API greeting',
    successDescription: 'Plain text greeting',
    contentType: 'text/html',
    response: { ...string, example: 'Hello World!' },
  });
