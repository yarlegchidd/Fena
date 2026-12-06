import { ApiError, apiRequest } from "./request";

export async function getReadiness(signal: AbortSignal): Promise<void> {
  const result = await apiRequest<{ status: string; database: string }>(
    "/health/ready",
    { signal },
  );
  if (result?.status !== "ok" || result.database !== "up") {
    throw new ApiError("The service is not ready. Please try again.", 503);
  }
}
