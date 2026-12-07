import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Customer, Order, Preview, Product } from "./api/types";
import { OrderDetail } from "./features/orders/OrderDetail";

const customer: Customer = {
  name: "Alex Demo",
  email: "alex.gb@example.test",
  deliveryCountry: "GB",
  currency: "GBP",
  coupons: [
    {
      code: "FURNITURE10",
      discountPercentage: 10,
      category: "furniture",
      available: true,
    },
  ],
};
const product: Product = {
  id: "desk",
  name: "Desk",
  shortDescription: "Oak desk",
  inStock: 10,
  allowSellingWhenOutOfStock: false,
  category: "furniture",
  priceList: { gbpMinor: 1000, eurMinor: 1500 },
};
function priced(quantity = 1): Preview {
  return {
    customerEmail: customer.email,
    deliveryCountry: "GB",
    currency: "GBP",
    coupon: null,
    subtotalMinor: 1000 * quantity,
    discountMinor: 0,
    taxMinor: 200 * quantity,
    totalMinor: 1200 * quantity,
    items: [
      {
        productId: "desk",
        productName: "Desk",
        category: "furniture",
        unitPriceMinor: 1000,
        quantity,
        subtotalMinor: 1000 * quantity,
        discountMinor: 0,
        vatRateBasisPoints: 2000,
        taxMinor: 200 * quantity,
        totalMinor: 1200 * quantity,
      },
    ],
  };
}
const initialOrder: Order = {
  ...priced(),
  id: "order-12345678",
  status: "PENDING_PAYMENT",
  paymentStatus: "UNPAID",
  availableActions: ["pay"],
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  paidAt: null,
  expiredAt: null,
  refundedAt: null,
};
const clients: QueryClient[] = [];
function mount(element = <App />) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  clients.push(client);
  return {
    ...render(
      <QueryClientProvider client={client}>{element}</QueryClientProvider>,
    ),
    client,
  };
}

function mockApi(
  options: {
    failCreationOnce?: boolean;
    changePriceOnce?: boolean;
    unavailableProducts?: boolean;
  } = {},
) {
  let order: Order = structuredClone(initialOrder);
  let created = false;
  let failedCreate = false;
  let quoteVersion = "initial";
  const creationKeys: string[] = [];
  const paymentKeys: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const requestUrl = new URL(url, "http://localhost");
    const path = requestUrl.pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (path === "/api/customers/lookup")
      return requestUrl.searchParams.get("email") !== customer.email
        ? Response.json(
            { message: "Customer email does not exist" },
            { status: 404 },
          )
        : Response.json(customer);
    if (path === "/api/products")
      return options.unavailableProducts
        ? Response.json({ message: "Service unavailable" }, { status: 503 })
        : Response.json([product]);
    if (path === "/api/orders/preview")
      return Response.json({ ...priced(body.items[0].quantity), quoteVersion });
    if (path === "/api/orders" && init?.method === "POST") {
      creationKeys.push(body.idempotencyKey);
      if (options.changePriceOnce && quoteVersion === "initial") {
        quoteVersion = "updated";
        return Response.json(
          { message: "Order details changed." },
          { status: 409 },
        );
      }
      if (body.quoteVersion !== quoteVersion)
        return Response.json({ message: "Stale quote." }, { status: 409 });
      if (options.failCreationOnce && !failedCreate) {
        failedCreate = true;
        throw new TypeError("Network unavailable");
      }
      order = { ...initialOrder, ...priced(body.items[0].quantity) };
      created = true;
      return Response.json(order, { status: 201 });
    }
    if (path === "/api/orders")
      return Response.json({
        orders: created ? [order] : [],
        nextCursor: null,
      });
    if (path.endsWith("/confirmation"))
      return Response.json({
        status:
          order.paymentStatus === "PAID" || order.paymentStatus === "REFUNDED"
            ? "COMPLETED"
            : "NOT_QUEUED",
        email:
          order.paymentStatus === "PAID" || order.paymentStatus === "REFUNDED"
            ? {
                recipient: customer.email,
                subject: "Your order is confirmed",
                body: "Total paid: £12.00",
                sentAt: new Date().toISOString(),
              }
            : null,
      });
    if (path.endsWith("/payments")) {
      paymentKeys.push(body.idempotencyKey);
      if (body.outcome === "success")
        order = {
          ...order,
          status: "CONFIRMED",
          paymentStatus: "PAID",
          availableActions: ["refund"],
        };
      return Response.json({
        order,
        payment: {
          status: body.outcome === "success" ? "SUCCEEDED" : "FAILED",
        },
      });
    }
    if (path.endsWith("/refunds")) {
      order = {
        ...order,
        status: "REFUNDED",
        paymentStatus: "REFUNDED",
        availableActions: [],
      };
      return Response.json({
        order,
        refund: { amountMinor: order.totalMinor },
      });
    }
    if (path === `/api/orders/${initialOrder.id}`) return Response.json(order);
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, creationKeys, paymentKeys };
}

async function submitEmail(
  user: ReturnType<typeof userEvent.setup>,
  email: string,
) {
  const input = screen.getByLabelText("Customer email");
  await user.clear(input);
  await user.type(input, email);
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

async function review(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Add Desk" }));
  await user.click(screen.getByRole("button", { name: "Checkout" }));
  await submitEmail(user, customer.email);
  await user.click(
    await screen.findByRole("button", { name: "Review totals" }),
  );
  await screen.findByRole("button", { name: "Create order" });
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

describe("Orders workspace", () => {
  it("runs checkout, failed payment, successful payment, email viewing, and full refund", async () => {
    const api = mockApi();
    const user = userEvent.setup();
    mount();
    await review(user);
    await user.click(screen.getByRole("button", { name: "Create order" }));
    await screen.findByRole("heading", { name: "Order order-12" });
    await user.click(
      screen.getByRole("button", { name: "Simulate failed payment" }),
    );
    await screen.findByText(/^Payment declined\. Try again before /);
    await user.click(screen.getByRole("button", { name: "Pay order" }));
    await screen.findByRole("button", { name: "Request full refund" });
    await user.click(await screen.findByText("View test email"));
    await screen.findByText("Total paid: £12.00");
    await user.click(
      screen.getByRole("button", { name: "Request full refund" }),
    );
    await screen.findByText("Your full refund is complete.");
    expect(
      screen.queryByRole("button", { name: "Request full refund" }),
    ).toBeNull();
    expect(api.creationKeys).toHaveLength(1);
    expect(api.paymentKeys).toHaveLength(2);
    expect(api.paymentKeys[0]).not.toBe(api.paymentKeys[1]);
  });

  it("keeps the creation key when retrying an uncertain network result", async () => {
    const api = mockApi({ failCreationOnce: true });
    const user = userEvent.setup();
    mount();
    await review(user);
    await user.click(screen.getByRole("button", { name: "Create order" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Create order" }));
    await screen.findByRole("heading", { name: "Order order-12" });
    expect(api.creationKeys).toHaveLength(2);
    expect(api.creationKeys[1]).toBe(api.creationKeys[0]);
  });

  it("requires a fresh review after the cart changes", async () => {
    mockApi();
    const user = userEvent.setup();
    mount();
    await review(user);
    await user.click(
      screen.getByRole("button", { name: "Increase quantity of Desk" }),
    );
    expect(screen.queryByRole("button", { name: "Create order" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Review totals" }));
    await screen.findByRole("button", { name: "Create order" });
    expect(
      within(screen.getByRole("complementary")).getByText("£24.00", {
        selector: "dd",
      }),
    ).toBeTruthy();
  });

  it("clears a category coupon when the last matching item leaves the cart", async () => {
    mockApi();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Use my email" }));
    await submitEmail(user, customer.email);
    const coupon = await screen.findByRole("option", { name: /FURNITURE10/ });
    expect(coupon).toHaveProperty("disabled", true);
    await user.click(await screen.findByRole("button", { name: "Add Desk" }));
    await user.selectOptions(
      screen.getByLabelText("Discount coupon"),
      "FURNITURE10",
    );
    await user.click(
      screen.getByRole("button", { name: "Remove Desk from cart" }),
    );
    expect(screen.getByLabelText("Discount coupon")).toHaveProperty(
      "value",
      "",
    );
    expect(screen.getByRole("status").textContent).toContain(
      "FURNITURE10 was removed",
    );
  });

  it("keeps the cart and requires a new review when the server rejects a stale quote", async () => {
    mockApi({ changePriceOnce: true });
    const user = userEvent.setup();
    mount();
    await review(user);
    await user.click(screen.getByRole("button", { name: "Create order" }));
    await screen.findByText("Order details changed.");
    expect(screen.queryByRole("button", { name: "Create order" })).toBeNull();
    expect(
      screen.getByRole("spinbutton", { name: "Quantity of Desk" }),
    ).toHaveProperty("value", "1");
    await user.click(screen.getByRole("button", { name: "Review totals" }));
    await user.click(
      await screen.findByRole("button", { name: "Create order" }),
    );
    await screen.findByRole("heading", { name: "Order order-12" });
  });

  it("shows unknown-customer errors and allows correction", async () => {
    mockApi();
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Add Desk" }));
    expect(
      within(screen.getByRole("article")).getByText(/£10.00.*€15.00/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Checkout" }));
    await submitEmail(user, "unknown@example.test");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Customer email does not exist",
    );
    await submitEmail(user, customer.email);
    await screen.findByRole("button", { name: "Review totals" });
    expect(
      screen.getByRole("spinbutton", { name: "Quantity of Desk" }),
    ).toHaveProperty("value", "1");
    expect(screen.queryByText(/€15.00/)).toBeNull();
  });

  it("opens order history after a guest selects a customer", async () => {
    mockApi();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Orders" }));
    await submitEmail(user, customer.email);
    await screen.findByText(
      "No orders yet. Choose a product in the shop to get started.",
    );
  });

  it("keeps refund available when confirmation delivery fails after payment", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/confirmation")
          ? Response.json({ status: "FAILED", email: null })
          : Response.json({
              ...initialOrder,
              status: "CONFIRMED",
              paymentStatus: "PAID",
              availableActions: ["refund"],
            }),
      ),
    );
    mount(<OrderDetail id={initialOrder.id} busy={false} onBusy={() => {}} />);
    await screen.findByText(
      "Confirmation delivery failed. Your payment is still recorded.",
    );
    expect(
      screen.getByRole("button", { name: "Request full refund" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay order" })).toBeNull();
  });

  it("does not offer payment after the server closes the payment window", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/confirmation")
          ? Response.json({ status: "NOT_QUEUED", email: null })
          : Response.json({ ...initialOrder, availableActions: [] }),
      ),
    );
    mount(<OrderDetail id={initialOrder.id} busy={false} onBusy={() => {}} />);
    await screen.findByText(
      "The payment window has closed. Expiration is being processed.",
    );
    expect(screen.queryByRole("button", { name: "Pay order" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Simulate failed payment" }),
    ).toBeNull();
  });
});
