import {
  Body,
  ConflictException,
  Controller,
  Get,
  InternalServerErrorException,
  Logger,
  Post,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsEmail, IsInt, Min } from 'class-validator';
import request from 'supertest';
import { configureApp } from '../src/http/configure-app.js';

class RequestFixture {
  @IsEmail()
  email!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

@Controller('http-fixture')
class HttpFixtureController {
  @Post()
  create(@Body() input: RequestFixture) {
    return { ...input, transformed: input instanceof RequestFixture };
  }

  @Get('unexpected')
  unexpected(): never {
    throw new Error('private database connection details');
  }

  @Get('internal')
  internal(): never {
    throw new InternalServerErrorException('private internal details');
  }

  @Get('conflict')
  conflict(): never {
    throw new ConflictException('Order is already paid');
  }
}

describe('HTTP boundary', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [HttpFixtureController],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('accepts valid input and transforms it into the DTO', async () => {
    await request(app.getHttpServer())
      .post('/api/http-fixture')
      .send({ email: 'customer@example.test', quantity: 2 })
      .expect(201)
      .expect({
        email: 'customer@example.test',
        quantity: 2,
        transformed: true,
      });
  });

  it.each([
    {},
    { email: 'invalid', quantity: 1 },
    { email: 'customer@example.test', quantity: 0 },
    { email: 'customer@example.test', quantity: 1.5 },
    { email: 'customer@example.test', quantity: '2' },
    { email: 'customer@example.test', quantity: 2, unexpected: true },
  ])('rejects invalid or unexpected fields in %j', async (input) => {
    const response = await request(app.getHttpServer())
      .post('/api/http-fixture')
      .send(input)
      .expect(400);
    expect(response.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: expect.any(Array),
    });
    expect(response.body.message.length).toBeGreaterThan(0);
  });

  it('normalizes malformed JSON errors without echoing request contents', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/http-fixture')
      .set('Content-Type', 'application/json')
      .send('{"private-input":')
      .expect(400);
    expect(response.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Bad Request',
    });
  });

  it('preserves actionable client error messages', async () => {
    await request(app.getHttpServer())
      .get('/api/http-fixture/conflict')
      .expect(409)
      .expect({
        statusCode: 409,
        error: 'Conflict',
        message: 'Order is already paid',
      });
  });

  it.each(['unexpected', 'internal'])(
    'hides internal details for %s failures',
    async (route) => {
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      await request(app.getHttpServer())
        .get(`/api/http-fixture/${route}`)
        .expect(500)
        .expect({
          statusCode: 500,
          error: 'Internal Server Error',
          message: 'Internal Server Error',
        });
      expect(log).toHaveBeenCalled();
    },
  );
});
