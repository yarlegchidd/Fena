import { Logger } from '@nestjs/common';
import type { NotificationProcessor } from '../notifications/notification-processor.service.js';
import type { ExpirationService } from './expiration.service.js';
import { WorkerService } from './worker.service.js';

describe('worker lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts immediately, avoids overlapping cycles, and drains work before shutdown', async () => {
    let finish!: () => void;
    const expiration = {
      processBatch: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const notifications = { processOne: vi.fn().mockResolvedValue(false) };
    const worker = new WorkerService(
      expiration as unknown as ExpirationService,
      notifications as unknown as NotificationProcessor,
    );
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(expiration.processBatch).toHaveBeenCalledTimes(1);
    let stopped = false;
    const shutdown = worker.onModuleDestroy().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    finish();
    await shutdown;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(expiration.processBatch).toHaveBeenCalledTimes(1);
    expect(notifications.processOne).not.toHaveBeenCalled();
  });

  it('retries the next cycle after a component failure', async () => {
    const expiration = {
      processBatch: vi
        .fn()
        .mockRejectedValueOnce(new Error('Database unavailable'))
        .mockResolvedValue(undefined),
    };
    const notifications = { processOne: vi.fn().mockResolvedValue(false) };
    const worker = new WorkerService(
      expiration as unknown as ExpirationService,
      notifications as unknown as NotificationProcessor,
    );
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(expiration.processBatch).toHaveBeenCalledTimes(2);
    expect(notifications.processOne).toHaveBeenCalledTimes(1);
    await worker.onModuleDestroy();
  });
});
