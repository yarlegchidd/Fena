import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest } from "./request";
import { getReadiness } from "./health";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API requests", () => {
  it("uses the API prefix and sends JSON bodies and headers", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: "order-1" }));
    vi.stubGlobal("fetch", fetch);

    await expect(
      apiRequest("/orders", { method: "POST", body: { quantity: 2 } }),
    ).resolves.toEqual({ id: "order-1" });
    expect(fetch).toHaveBeenCalledWith(
      "/api/orders",
      expect.objectContaining({ method: "POST", body: '{"quantity":2}' }),
    );
    const options = fetch.mock.calls[0][1] as RequestInit;
    expect(new Headers(options.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(new Headers(options.headers).get("Accept")).toBe("application/json");
  });

  it("handles responses without content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );
    await expect(
      apiRequest<void>("/orders/1", { method: "DELETE" }),
    ).resolves.toBeUndefined();
  });

  it.each([
    "Order is already paid",
    ["Quantity must be positive", "Email is required"],
  ])("preserves API errors containing %j", async (message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ message }, { status: 400 })),
    );
    await expect(apiRequest("/orders")).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      message: Array.isArray(message) ? message.join(" ") : message,
    });
  });

  it("does not display HTML proxy failure responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<html>private proxy details</html>", { status: 502 }),
        ),
    );
    await expect(apiRequest("/orders")).rejects.toMatchObject({
      status: 502,
      message: "The request failed. Please try again.",
    });
  });

  it("rejects invalid success responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("<html>wrong server</html>")),
    );
    await expect(apiRequest("/orders")).rejects.toMatchObject({
      status: 200,
      message: "The service returned an invalid response.",
    });
  });

  it("normalizes network failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    );
    await expect(apiRequest("/orders")).rejects.toMatchObject({
      status: 0,
      message: "Unable to reach the service. Please try again.",
    });
  });

  it("preserves cancellation so callers can ignore abandoned requests", async () => {
    const controller = new AbortController();
    controller.abort();
    const error = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    await expect(
      apiRequest("/orders", { signal: controller.signal }),
    ).rejects.toBe(error);
  });
});

describe("readiness contract", () => {
  it("accepts a ready API and database", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(Response.json({ status: "ok", database: "up" })),
    );
    await expect(
      getReadiness(new AbortController().signal),
    ).resolves.toBeUndefined();
  });

  it("rejects an unexpected health response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ status: "ok" })),
    );
    await expect(
      getReadiness(new AbortController().signal),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
