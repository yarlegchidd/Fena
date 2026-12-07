export interface Environment {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  EMAIL_SIMULATED_FAILURES: number;
  ORDER_EXPIRATION_MINUTES: number;
  EMAIL_RATE_LIMIT_MAX_REQUESTS: number;
  EMAIL_RATE_LIMIT_WINDOW_SECONDS: number;
}

export function validateEnvironment(
  input: Record<string, unknown>,
): Environment {
  const errors: string[] = [];
  const rateLimit = Number(input.EMAIL_RATE_LIMIT_MAX_REQUESTS ?? '20');
  const rateWindow = Number(input.EMAIL_RATE_LIMIT_WINDOW_SECONDS ?? '60');
  for (const [name, value, maximum] of [
    ['EMAIL_RATE_LIMIT_MAX_REQUESTS', rateLimit, 10000],
    ['EMAIL_RATE_LIMIT_WINDOW_SECONDS', rateWindow, 3600],
  ] as const) {
    if (
      !/^\d+$/.test(String(input[name] ?? value)) ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > maximum
    ) {
      errors.push(`${name} must be an integer between 1 and ${maximum}`);
    }
  }
  const expirationValue = input.ORDER_EXPIRATION_MINUTES ?? '10';
  const expiration = Number(expirationValue);
  if (
    !/^\d+$/.test(String(expirationValue)) ||
    !Number.isSafeInteger(expiration) ||
    expiration < 1 ||
    expiration > 525600
  ) {
    errors.push(
      'ORDER_EXPIRATION_MINUTES must be an integer between 1 and 525600',
    );
  }
  const nodeEnv = input.NODE_ENV ?? 'development';
  const portValue = input.PORT ?? '3000';
  const port = Number(portValue);
  const databaseUrl = input.DATABASE_URL;
  const failuresValue = input.EMAIL_SIMULATED_FAILURES ?? '0';
  const failures = Number(failuresValue);
  if (
    !/^\d+$/.test(String(failuresValue)) ||
    !Number.isInteger(failures) ||
    failures < 0 ||
    failures > 100
  ) {
    errors.push(
      'EMAIL_SIMULATED_FAILURES must be an integer between 0 and 100',
    );
  }

  if (!['development', 'test', 'production'].includes(String(nodeEnv))) {
    errors.push('NODE_ENV must be development, test, or production');
  }

  if (
    !/^\d+$/.test(String(portValue)) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    errors.push('PORT must be an integer between 1 and 65535');
  }

  try {
    const url = new URL(typeof databaseUrl === 'string' ? databaseUrl : '');
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.pathname.length <= 1
    ) {
      throw new Error();
    }
  } catch {
    errors.push(
      'DATABASE_URL must be a PostgreSQL URL with a host and database name',
    );
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n${errors.join('\n')}`);
  }

  return {
    NODE_ENV: nodeEnv as Environment['NODE_ENV'],
    PORT: port,
    DATABASE_URL: databaseUrl as string,
    EMAIL_SIMULATED_FAILURES: failures,
    ORDER_EXPIRATION_MINUTES: expiration,
    EMAIL_RATE_LIMIT_MAX_REQUESTS: rateLimit,
    EMAIL_RATE_LIMIT_WINDOW_SECONDS: rateWindow,
  };
}
