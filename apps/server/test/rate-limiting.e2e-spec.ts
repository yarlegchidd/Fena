import type { INestApplication } from '@nestjs/common';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CustomersController } from '../src/customers/customers.controller.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { HealthController } from '../src/health/health.controller.js';
import { configureApp } from '../src/http/configure-app.js';
import { RateLimitingModule } from '../src/http/rate-limiting.module.js';
import { OrdersController } from '../src/orders/orders.controller.js';
import { OrdersService } from '../src/orders/orders.service.js';

const limit = 3;
const windowSeconds = 60;

describe('customer email rate limiting', () => {
  let app: INestApplication;
  const lookup = vi.fn().mockResolvedValue(null);
  const history = vi
    .fn()
    .mockRejectedValue(new NotFoundException('Customer email does not exist'));
  const preview = vi
    .fn()
    .mockRejectedValue(new NotFoundException('Customer email does not exist'));
  const create = vi
    .fn()
    .mockRejectedValue(new NotFoundException('Customer email does not exist'));

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      imports: [RateLimitingModule],
      controllers: [CustomersController, OrdersController, HealthController],
      providers: [
        {
          provide: PrismaService,
          useValue: { customer: { findUnique: lookup } },
        },
        { provide: OrdersService, useValue: { history, preview, create } },
      ],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) =>
          key === 'EMAIL_RATE_LIMIT_MAX_REQUESTS' ? limit : windowSeconds,
      })
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app?.close();
  });

  it.each(['/api/customers/lookup', '/api/orders'])(
    'limits %s by IP even when the email and forwarded IP change',
    async (path) => {
      for (let i = 0; i < limit; i++) {
        await request(app.getHttpServer())
          .get(path)
          .query({ email: `missing${i}@example.test` })
          .set('X-Forwarded-For', `203.0.113.${i + 1}`)
          .expect(404);
      }
      const blocked = await request(app.getHttpServer())
        .get(path)
        .query({ email: 'another@example.test' })
        .set('X-Forwarded-For', '198.51.100.1')
        .expect(429);
      expect(blocked.body).toEqual({
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many requests. Please try again later.',
      });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect(lookup.mock.calls.length + history.mock.calls.length).toBe(limit);
    },
  );

  it('shares a budget between lookup, history, preview and creation', async () => {
    await request(app.getHttpServer())
      .get('/api/customers/lookup')
      .query({ email: 'missing@example.test' })
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/orders')
      .query({ email: 'other@example.test' })
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/orders/preview')
      .send({
        email: 'third@example.test',
        items: [{ productId: 'product', quantity: 1 }],
      })
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/orders')
      .send({
        email: 'fourth@example.test',
        items: [{ productId: 'product', quantity: 1 }],
        idempotencyKey: 'key',
      })
      .expect(429);
    expect(create).not.toHaveBeenCalled();
  });

  it('counts invalid requests and allows requests again after the block expires', async () => {
    for (let i = 0; i < limit; i++) {
      await request(app.getHttpServer())
        .get('/api/customers/lookup')
        .expect(400);
    }
    await request(app.getHttpServer()).get('/api/orders').expect(429);
    vi.setSystemTime(Date.now() + (windowSeconds + 1) * 1000);
    await request(app.getHttpServer())
      .get('/api/orders')
      .query({ email: 'missing@example.test' })
      .expect(404);
    expect(history).toHaveBeenCalledTimes(1);
  });

  it('does not throttle health probes after exhausting the email budget', async () => {
    for (let i = 0; i <= limit; i++) {
      await request(app.getHttpServer()).get('/api/customers/lookup');
    }
    await request(app.getHttpServer())
      .get('/api/health/live')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('keeps separate budgets for different clients behind an explicitly trusted proxy', async () => {
    app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
    for (let i = 0; i < limit; i++) {
      await request(app.getHttpServer())
        .get('/api/customers/lookup')
        .set('X-Forwarded-For', '203.0.113.1')
        .query({ email: 'missing@example.test' })
        .expect(404);
    }
    await request(app.getHttpServer())
      .get('/api/customers/lookup')
      .set('X-Forwarded-For', '203.0.113.1')
      .query({ email: 'missing@example.test' })
      .expect(429);
    await request(app.getHttpServer())
      .get('/api/customers/lookup')
      .set('X-Forwarded-For', '203.0.113.2')
      .query({ email: 'missing@example.test' })
      .expect(404);
  });

  it('groups changing IPv6 addresses from the same subnet', async () => {
    app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
    for (let i = 1; i <= limit; i++) {
      await request(app.getHttpServer())
        .get('/api/customers/lookup')
        .set('X-Forwarded-For', `2001:db8:1234:5678::${i}`)
        .query({ email: 'missing@example.test' })
        .expect(404);
    }
    await request(app.getHttpServer())
      .get('/api/customers/lookup')
      .set('X-Forwarded-For', '2001:db8:1234:5678::ffff')
      .query({ email: 'missing@example.test' })
      .expect(429);
  });

  it('enforces the limit under concurrent requests', async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        request(app.getHttpServer())
          .get('/api/customers/lookup')
          .query({ email: `missing${i}@example.test` }),
      ),
    );
    expect(responses.filter(({ status }) => status === 404)).toHaveLength(
      limit,
    );
    expect(responses.filter(({ status }) => status === 429)).toHaveLength(
      8 - limit,
    );
    expect(lookup).toHaveBeenCalledTimes(limit);
  });
});
