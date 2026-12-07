import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../http/configure-app.js';
import { createOpenApiDocument } from './swagger.js';

describe('OpenAPI document', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('documents every API route with its success status and response', () => {
    const document = createOpenApiDocument(app);
    const expected = [
      ['/api', 'get', 200],
      ['/api/health/live', 'get', 200],
      ['/api/health/ready', 'get', 200],
      ['/api/products', 'get', 200],
      ['/api/customers/lookup', 'get', 200],
      ['/api/orders', 'get', 200],
      ['/api/orders', 'post', 201],
      ['/api/orders/preview', 'post', 200],
      ['/api/orders/{id}', 'get', 200],
      ['/api/orders/{id}/confirmation', 'get', 200],
      ['/api/orders/{orderId}/payments', 'post', 200],
      ['/api/orders/{orderId}/refunds', 'post', 200],
    ] as const;

    expect(Object.keys(document.paths).sort()).toEqual(
      [...new Set(expected.map(([path]) => path))].sort(),
    );
    for (const [path, method, status] of expected) {
      const operation = document.paths[path]?.[method];
      expect(operation?.summary, `${method} ${path}`).toBeTruthy();
      expect(operation?.tags).toHaveLength(1);
      expect(operation?.responses[status]).toMatchObject({
        description: expect.any(String),
        content: expect.any(Object),
      });
    }
  });

  it('publishes order parameters, required payment fields and conflict responses', () => {
    const { paths } = createOpenApiDocument(app);
    expect(paths['/api/orders'].get?.parameters).toEqual([
      expect.objectContaining({ name: 'email', in: 'query', required: true }),
      expect.objectContaining({ name: 'cursor', in: 'query', required: false }),
    ]);
    const payment = paths['/api/orders/{orderId}/payments'].post;
    expect(payment?.parameters).toEqual([
      expect.objectContaining({ name: 'orderId', in: 'path', required: true }),
    ]);
    expect(payment?.requestBody).toMatchObject({
      required: true,
      content: {
        'application/json': {
          schema: {
            required: ['idempotencyKey', 'outcome'],
            properties: { outcome: { enum: ['success', 'failure'] } },
          },
        },
      },
    });
    expect(paths['/api/orders'].post?.responses[409]).toMatchObject({
      content: {
        'application/json': {
          schema: { required: ['statusCode', 'error', 'message'] },
        },
      },
    });
  });
});
