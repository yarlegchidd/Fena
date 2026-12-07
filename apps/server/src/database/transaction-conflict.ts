function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function adapterConflict(error: unknown): boolean {
  return (
    record(error) &&
    record(error.cause) &&
    error.cause.kind === 'TransactionWriteConflict'
  );
}

export function isTransactionConflict(error: unknown): boolean {
  if (!record(error)) return false;
  return (
    error.code === 'P2034' ||
    adapterConflict(error) ||
    (record(error.meta) && adapterConflict(error.meta.driverAdapterError))
  );
}
