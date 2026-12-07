import { validateEnvironment } from './environment.js';

const databaseUrl = 'postgresql://fena:local_password@localhost:15432/fena';

describe('environment configuration', () => {
  it.each(['-1', '1.5', '101', 'invalid', ''])(
    'rejects invalid simulated failure count %j',
    (EMAIL_SIMULATED_FAILURES) => {
      expect(() =>
        validateEnvironment({
          DATABASE_URL: databaseUrl,
          EMAIL_SIMULATED_FAILURES,
        }),
      ).toThrow('EMAIL_SIMULATED_FAILURES');
    },
  );
  it('uses development defaults and preserves the database URL', () => {
    expect(validateEnvironment({ DATABASE_URL: databaseUrl })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: databaseUrl,
      EMAIL_SIMULATED_FAILURES: 0,
      ORDER_EXPIRATION_MINUTES: 10,
      EMAIL_RATE_LIMIT_MAX_REQUESTS: 20,
      EMAIL_RATE_LIMIT_WINDOW_SECONDS: 60,
    });
  });

  it('accepts explicit production settings and parses the port', () => {
    expect(
      validateEnvironment({
        NODE_ENV: 'production',
        PORT: '8080',
        DATABASE_URL: databaseUrl,
      }),
    ).toEqual({
      NODE_ENV: 'production',
      PORT: 8080,
      DATABASE_URL: databaseUrl,
      EMAIL_SIMULATED_FAILURES: 0,
      ORDER_EXPIRATION_MINUTES: 10,
      EMAIL_RATE_LIMIT_MAX_REQUESTS: 20,
      EMAIL_RATE_LIMIT_WINDOW_SECONDS: 60,
    });
  });

  it.each(['0', '-1', '1.5', '525601', 'invalid', ''])(
    'rejects invalid order expiration %j',
    (ORDER_EXPIRATION_MINUTES) => {
      expect(() =>
        validateEnvironment({
          DATABASE_URL: databaseUrl,
          ORDER_EXPIRATION_MINUTES,
        }),
      ).toThrow('ORDER_EXPIRATION_MINUTES');
    },
  );

  it('accepts a custom order expiration', () => {
    expect(
      validateEnvironment({
        DATABASE_URL: databaseUrl,
        ORDER_EXPIRATION_MINUTES: '25',
      }).ORDER_EXPIRATION_MINUTES,
    ).toBe(25);
  });

  it.each(['', '0', '-1', '65536', '3.5', '3000abc', ' 3000 ', '3e3'])(
    'rejects invalid port %j',
    (PORT) => {
      expect(() =>
        validateEnvironment({ PORT, DATABASE_URL: databaseUrl }),
      ).toThrow('PORT must be an integer between 1 and 65535');
    },
  );

  it.each([
    undefined,
    '',
    'not-a-url',
    'https://localhost/fena',
    'postgresql://localhost',
  ])('rejects invalid database URL %j', (DATABASE_URL) => {
    expect(() => validateEnvironment({ DATABASE_URL })).toThrow('DATABASE_URL');
  });

  it('rejects unknown environments', () => {
    expect(() =>
      validateEnvironment({ NODE_ENV: 'staging', DATABASE_URL: databaseUrl }),
    ).toThrow('NODE_ENV');
  });

  it('reports invalid settings together without disclosing credentials', () => {
    const input = {
      NODE_ENV: 'invalid',
      PORT: 'invalid',
      DATABASE_URL: 'https://user:private-password@localhost/fena',
    };
    expect(() => validateEnvironment(input)).toThrow(
      /NODE_ENV.*\nPORT.*\nDATABASE_URL/,
    );
    expect(() => validateEnvironment(input)).not.toThrow('private-password');
  });
});

describe('email rate limit configuration', () => {
  it.each(['EMAIL_RATE_LIMIT_MAX_REQUESTS', 'EMAIL_RATE_LIMIT_WINDOW_SECONDS'])(
    'rejects invalid %s values',
    (name) => {
      for (const value of ['0', '-1', '1.5', '', 'invalid', '10001']) {
        expect(() =>
          validateEnvironment({ DATABASE_URL: databaseUrl, [name]: value }),
        ).toThrow(name);
      }
    },
  );
  it('accepts custom limits', () => {
    expect(
      validateEnvironment({
        DATABASE_URL: databaseUrl,
        EMAIL_RATE_LIMIT_MAX_REQUESTS: '5',
        EMAIL_RATE_LIMIT_WINDOW_SECONDS: '120',
      }),
    ).toMatchObject({
      EMAIL_RATE_LIMIT_MAX_REQUESTS: 5,
      EMAIL_RATE_LIMIT_WINDOW_SECONDS: 120,
    });
  });
});
