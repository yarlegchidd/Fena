import { ApiEndpoint } from '../../common/docs/api-endpoint.decorator.js';
import { enumString, object } from '../../common/docs/api-schema.js';

const status = enumString('ok');

export const ApiLiveness = () =>
  ApiEndpoint({
    summary: 'Check API liveness',
    successDescription: 'The API is running',
    response: object({ status }),
  });

export const ApiReadiness = () =>
  ApiEndpoint({
    summary: 'Check database readiness',
    successDescription: 'The API can connect to PostgreSQL',
    response: object({ status, database: enumString('up') }),
    errors: { 503: 'PostgreSQL is unavailable' },
  });
