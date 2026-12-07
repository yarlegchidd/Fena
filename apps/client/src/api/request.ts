export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type RequestOptions = Omit<RequestInit, "body"> & { body?: unknown };

export async function apiRequest<T>(
  path: `/${string}`,
  options: RequestOptions = {},
): Promise<T> {
  const { body, ...init } = options;
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (body !== undefined) headers.set("Content-Type", "application/json");

  try {
    const response = await fetch(`/api${path}`, {
      ...init,
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      throw new ApiError(
        response.ok
          ? "The service returned an invalid response."
          : "The request failed. Please try again.",
        response.status,
      );
    }

    if (!response.ok) {
      let message = "The request failed. Please try again.";
      if (typeof data === "object" && data !== null && "message" in data) {
        const detail = data.message;
        if (typeof detail === "string" && detail) message = detail;
        else if (
          Array.isArray(detail) &&
          detail.length > 0 &&
          detail.every((item) => typeof item === "string")
        )
          message = detail.join(" ");
      }
      throw new ApiError(message, response.status);
    }

    return data as T;
  } catch (error) {
    if (
      error instanceof ApiError ||
      init.signal?.aborted ||
      (error instanceof Error && error.name === "AbortError")
    )
      throw error;
    throw new ApiError("Unable to reach the service. Please try again.", 0);
  }
}
