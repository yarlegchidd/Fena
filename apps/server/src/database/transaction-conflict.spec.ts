import { isTransactionConflict } from './transaction-conflict.js';

describe('transaction conflict recognition', () => {
  it.each([
    { code: 'P2034' },
    { name: 'DriverAdapterError', cause: { kind: 'TransactionWriteConflict' } },
    {
      code: 'P2010',
      meta: {
        driverAdapterError: { cause: { kind: 'TransactionWriteConflict' } },
      },
    },
  ])('recognizes retryable conflict %j', (error) => {
    expect(isTransactionConflict(error)).toBe(true);
  });

  it.each([
    undefined,
    new Error('unavailable'),
    { code: 'P2002' },
    { cause: { kind: 'AuthenticationFailed' } },
  ])('does not retry unrelated error %j', (error) => {
    expect(isTransactionConflict(error)).toBe(false);
  });
});
