export interface Environment {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  EMAIL_SIMULATED_FAILURES: number;
}

export function validateEnvironment(
  input: Record<string, unknown>,
): Environment {
  const errors: string[] = [];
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
  };
}
