import { Catch, HttpException, Logger } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { STATUS_CODES } from 'node:http';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    let statusCode = 500;
    let message: string | string[] = 'Internal Server Error';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();
      if (statusCode < 500) {
        if (typeof body === 'string') {
          message = body;
        } else if ('message' in body) {
          const detail: unknown = body.message;
          if (
            typeof detail === 'string' ||
            (Array.isArray(detail) &&
              detail.every((item) => typeof item === 'string'))
          ) {
            message = detail;
          } else {
            message = STATUS_CODES[statusCode] ?? 'Request failed';
          }
        } else {
          message = STATUS_CODES[statusCode] ?? 'Request failed';
        }
      }
      if (
        statusCode === 400 &&
        (exception.cause instanceof SyntaxError ||
          exception.cause instanceof URIError)
      ) {
        message = 'Bad Request';
      }
    } else if (
      exception instanceof Error &&
      'statusCode' in exception &&
      typeof exception.statusCode === 'number' &&
      Number.isInteger(exception.statusCode) &&
      exception.statusCode >= 400 &&
      exception.statusCode < 500
    ) {
      statusCode = exception.statusCode;
      message = STATUS_CODES[statusCode] ?? 'Request failed';
    }

    if (statusCode >= 500) {
      message = STATUS_CODES[statusCode] ?? 'Internal Server Error';
      this.logger.error(
        exception instanceof Error ? exception.stack : 'Unhandled exception',
      );
    }

    response.status(statusCode).json({
      statusCode,
      error: STATUS_CODES[statusCode] ?? 'Error',
      message,
    });
  }
}
