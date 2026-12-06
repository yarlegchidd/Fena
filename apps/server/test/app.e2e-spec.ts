import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/database/prisma.service.js';
import { configureApp } from '../src/http/configure-app.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  it('/api (GET)', () => {
    return request(app.getHttpServer())
      .get('/api')
      .expect(200)
      .expect('Hello World!');
  });

  it('serves liveness without querying the database', async () => {
    const query = vi.spyOn(app.get(PrismaService), '$queryRaw');
    await request(app.getHttpServer())
      .get('/api/health/live')
      .expect(200)
      .expect({ status: 'ok' });
    expect(query).not.toHaveBeenCalled();
    query.mockRestore();
  });

  it('reports database readiness', async () => {
    await request(app.getHttpServer())
      .get('/api/health/ready')
      .expect(200)
      .expect({ status: 'ok', database: 'up' });
  });

  it('reports unavailable readiness while liveness remains healthy', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const query = vi
      .spyOn(app.get(PrismaService), '$queryRaw')
      .mockRejectedValue(new Error('private database details'));
    await request(app.getHttpServer())
      .get('/api/health/ready')
      .expect(503)
      .expect({
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Service Unavailable',
      });
    await request(app.getHttpServer()).get('/api/health/live').expect(200);
    query.mockRestore();
  });

  it('returns consistent errors for unknown routes', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/missing')
      .expect(404);
    expect(response.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: expect.any(String),
    });
  });

  it('queries PostgreSQL through the application database service', async () => {
    const database = app.get(PrismaService);
    const result = await database.$queryRaw<
      Array<{ value: number }>
    >`SELECT 1::integer AS value`;
    expect(result).toEqual([{ value: 1 }]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });
});
