import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, apiRequest } from "../../api/request";
import type {
  Customer,
  Currency,
  Order,
  OrderDraft,
  OrderPreview,
  Product,
} from "../../api/types";
import { ErrorNotice } from "../../components/ErrorNotice";
import { money } from "./format";
import { OrderSummary } from "./OrderSummary";

interface Props {
  customer?: Customer;
  quantities: Record<string, number>;
  onQuantities: (quantities: Record<string, number>) => void;
  onCheckout: () => void;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCreated: (order: Order) => void;
}

function unitPrice(product: Product, currency: Currency) {
  return currency === "GBP"
    ? product.priceList.gbpMinor
    : product.priceList.eurMinor;
}

export function Shop({
  customer,
  quantities,
  onQuantities,
  onCheckout,
  busy,
  onBusy,
  onCreated,
}: Props) {
  const client = useQueryClient();
  const cartTitle = useRef<HTMLHeadingElement>(null);
  const products = useQuery({
    queryKey: ["products"],
    queryFn: ({ signal }) => apiRequest<Product[]>("/products", { signal }),
  });
  const [couponCode, setCouponCode] = useState("");
  const [couponNotice, setCouponNotice] = useState("");
  const operation = useRef<{ fingerprint: string; key: string } | null>(null);
  const catalog = new Map(
    products.data?.map((product) => [product.id, product]),
  );
  const items = Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));

  function couponUnavailableReason(coupon: Customer["coupons"][number]) {
    if (!coupon.available) {
      return coupon.unavailableReason === "EXPIRED"
        ? "Expired"
        : "Reserved or already used";
    }
    if (
      coupon.category &&
      products.data &&
      !items.some(
        ({ productId }) => catalog.get(productId)?.category === coupon.category,
      )
    ) {
      return `Add an item from ${coupon.category} to use this coupon`;
    }
    return "";
  }

  const selectedCoupon = customer?.coupons.find(
    (coupon) => coupon.code === couponCode,
  );
  const couponProblem = selectedCoupon
    ? couponUnavailableReason(selectedCoupon)
    : "Coupon unavailable";
  if (couponCode && couponProblem) {
    setCouponCode("");
    setCouponNotice(`${couponCode} was removed. ${couponProblem}.`);
  }

  const draft: OrderDraft = {
    email: customer?.email ?? "",
    items,
    ...(couponCode && !couponProblem ? { couponCode } : {}),
  };
  const fingerprint = JSON.stringify(draft);
  const preview = useMutation({
    mutationFn: (input: OrderDraft) =>
      apiRequest<OrderPreview>("/orders/preview", {
        method: "POST",
        body: input,
      }),
  });
  const create = useMutation({
    mutationFn: (
      input: OrderDraft & { idempotencyKey: string; quoteVersion: string },
    ) => apiRequest<Order>("/orders", { method: "POST", body: input }),
  });
  const locked = busy || preview.isPending;
  const itemProblems = new Map(
    items.flatMap(({ productId, quantity }) => {
      if (!products.data) return [];
      const product = catalog.get(productId);
      if (!product)
        return [[productId, "Product no longer available"] as const];
      if (
        customer &&
        (customer.currency === "GBP"
          ? product.priceList.gbpMinor
          : product.priceList.eurMinor) === null
      ) {
        return [[productId, `Unavailable in ${customer.currency}`] as const];
      }
      if (!product.allowSellingWhenOutOfStock && quantity > product.inStock) {
        return [
          [
            productId,
            product.inStock
              ? `Only ${product.inStock} in stock`
              : "Out of stock",
          ] as const,
        ];
      }
      return [];
    }),
  );
  const reviewed =
    preview.data &&
    !itemProblems.size &&
    JSON.stringify(preview.variables) === fingerprint
      ? preview.data
      : null;
  const currencies: Currency[] = customer
    ? [customer.currency]
    : ["GBP", "EUR"];
  const estimates =
    items.length === 0
      ? []
      : currencies.flatMap((currency) => {
          let subtotal = 0;
          for (const { productId, quantity } of items) {
            const product = catalog.get(productId);
            const price = product && unitPrice(product, currency);
            if (price == null) return [];
            subtotal += price * quantity;
            if (!Number.isSafeInteger(subtotal)) return [];
          }
          return [money(subtotal, currency)];
        });
  const itemCount = items.reduce((count, item) => count + item.quantity, 0);

  function updateQuantity(productId: string, quantity: number) {
    onQuantities({ ...quantities, [productId]: quantity });
    preview.reset();
    create.reset();
  }

  function refreshCheckout(email: string) {
    void client.invalidateQueries({ queryKey: ["products"] });
    void client.invalidateQueries({ queryKey: ["customer", email] });
  }

  function reviewTotals() {
    create.reset();
    preview.mutate(draft, {
      onError: (error) => {
        if (
          customer &&
          error instanceof ApiError &&
          [400, 409].includes(error.status)
        ) {
          refreshCheckout(customer.email);
        }
      },
    });
  }

  async function placeOrder() {
    if (!customer || !reviewed) return;
    if (operation.current?.fingerprint !== fingerprint)
      operation.current = { fingerprint, key: crypto.randomUUID() };
    onBusy(true);
    try {
      const order = await create.mutateAsync({
        ...draft,
        idempotencyKey: operation.current.key,
        quoteVersion: reviewed.quoteVersion,
      });
      onQuantities({});
      setCouponCode("");
      preview.reset();
      operation.current = null;
      client.setQueryData(["order", order.id], order);
      void client.invalidateQueries({ queryKey: ["history", customer.email] });
      refreshCheckout(customer.email);
      onCreated(order);
    } catch (error) {
      if (error instanceof ApiError && [400, 409].includes(error.status)) {
        preview.reset();
        refreshCheckout(customer.email);
      }
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="shop-layout">
      {itemCount > 0 && (
        <div className="mobile-cart-bar">
          <div>
            <strong>
              {itemCount} {itemCount === 1 ? "item" : "items"} in cart
            </strong>
            {reviewed ? (
              <span>Total {money(reviewed.totalMinor, reviewed.currency)}</span>
            ) : (
              estimates.length > 0 && (
                <span>{estimates.join(" / ")} before VAT</span>
              )
            )}
          </div>
          <button
            className="primary"
            onClick={() => {
              cartTitle.current?.focus({ preventScroll: true });
              cartTitle.current?.scrollIntoView({ block: "start" });
            }}
          >
            View cart
          </button>
        </div>
      )}
      <section aria-labelledby="products-title">
        <div className="section-heading">
          <h1 id="products-title">Products</h1>
          <button
            className="text-button"
            onClick={() => void products.refetch()}
            disabled={products.isFetching || busy}
          >
            Refresh products
          </button>
        </div>
        {products.isPending && <p role="status">Loading products…</p>}
        <ErrorNotice error={products.error} />
        {products.isError && (
          <button onClick={() => void products.refetch()}>
            Try loading products again
          </button>
        )}
        {products.data?.length === 0 && (
          <p className="empty-state">No products are available yet.</p>
        )}
        <div className="product-grid">
          {products.data?.map((product) => {
            const prices = currencies.flatMap((currency) => {
              const price = unitPrice(product, currency);
              return price === null ? [] : [money(price, currency)];
            });
            const quantity = quantities[product.id] ?? 0;
            const available =
              prices.length > 0 &&
              (product.inStock > 0 || product.allowSellingWhenOutOfStock);
            const max = product.allowSellingWhenOutOfStock
              ? 2147483647
              : product.inStock;
            return (
              <article className="product-card" key={product.id}>
                <div
                  className={`product-art ${product.category ?? "essentials"}`}
                  aria-hidden="true"
                >
                  <span>
                    {product.category === "furniture"
                      ? "▤"
                      : product.category === "electronics"
                        ? "◉"
                        : "◇"}
                  </span>
                </div>
                <p className="eyebrow">{product.category ?? "Essentials"}</p>
                <h3>{product.name}</h3>
                <p className="muted product-description">
                  {product.shortDescription}
                </p>
                <p className="product-price">
                  {prices.length > 0
                    ? prices.join(" / ")
                    : customer
                      ? `Unavailable in ${customer.currency}`
                      : "Price unavailable"}
                  {prices.length > 0 && <span> before VAT</span>}
                </p>
                <p className="stock-label">
                  {product.inStock > 0
                    ? `${product.inStock} available`
                    : product.allowSellingWhenOutOfStock
                      ? "Available to backorder"
                      : "Out of stock"}
                </p>
                {quantity > 0 ? (
                  <div className="quantity-control">
                    <button
                      aria-label={`Decrease quantity of ${product.name}`}
                      disabled={locked}
                      onClick={() => updateQuantity(product.id, quantity - 1)}
                    >
                      −
                    </button>
                    <label
                      className="sr-only"
                      htmlFor={`quantity-${product.id}`}
                    >
                      Quantity of {product.name}
                    </label>
                    <input
                      id={`quantity-${product.id}`}
                      type="number"
                      min="0"
                      max={max}
                      step="1"
                      value={quantity}
                      disabled={locked}
                      onChange={(event) => {
                        const value = event.currentTarget.valueAsNumber;
                        const limit = available
                          ? Math.max(max, quantity)
                          : quantity;
                        updateQuantity(
                          product.id,
                          Number.isFinite(value)
                            ? Math.min(limit, Math.max(0, Math.floor(value)))
                            : 0,
                        );
                      }}
                    />
                    <button
                      aria-label={`Increase quantity of ${product.name}`}
                      disabled={locked || !available || quantity >= max}
                      onClick={() => updateQuantity(product.id, quantity + 1)}
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    className="secondary"
                    disabled={locked || !available}
                    onClick={() => updateQuantity(product.id, 1)}
                  >
                    Add {product.name}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>
      <aside className="panel checkout" aria-labelledby="checkout-title">
        <h2 id="checkout-title" ref={cartTitle} tabIndex={-1}>
          Cart
        </h2>
        {customer && (
          <p className="muted">
            Delivery to{" "}
            {customer.deliveryCountry === "GB"
              ? "the United Kingdom"
              : "Ireland"}
            {" · "}
            {customer.currency}
          </p>
        )}
        {draft.items.length === 0 ? (
          <p className="empty-state">Choose a product to start your order.</p>
        ) : (
          <ul className="basket-list">
            {items.map(({ productId, quantity }) => {
              const name = catalog.get(productId)?.name ?? productId;
              const problem = itemProblems.get(productId);
              return (
                <li key={productId}>
                  <span>
                    {name}
                    {problem && (
                      <small className="cart-warning">{problem}</small>
                    )}
                  </span>
                  <span className="basket-actions">
                    <strong>× {quantity}</strong>
                    <button
                      className="text-button"
                      aria-label={`Remove ${name} from cart`}
                      disabled={locked}
                      onClick={() => updateQuantity(productId, 0)}
                    >
                      Remove
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {customer ? (
          <>
            <label htmlFor="coupon">Discount coupon</label>
            <select
              id="coupon"
              value={couponCode}
              disabled={locked}
              onChange={(event) => {
                setCouponCode(event.target.value);
                setCouponNotice("");
                preview.reset();
                create.reset();
              }}
            >
              <option value="">No coupon</option>
              {customer.coupons.map((coupon) => {
                const reason = couponUnavailableReason(coupon);
                return (
                  <option
                    key={coupon.code}
                    value={coupon.code}
                    disabled={Boolean(reason)}
                  >
                    {coupon.code} · {coupon.discountPercentage}%
                    {coupon.category ? ` ${coupon.category}` : " all products"}
                    {reason && ` · ${reason}`}
                  </option>
                );
              })}
            </select>
            {couponNotice && (
              <p className="muted small" role="status">
                {couponNotice}
              </p>
            )}
            <button
              className="secondary full-width"
              disabled={locked || items.length === 0 || itemProblems.size > 0}
              onClick={reviewTotals}
            >
              {preview.isPending ? "Calculating…" : "Review totals"}
            </button>
            <ErrorNotice
              error={
                JSON.stringify(preview.variables) === fingerprint
                  ? preview.error
                  : null
              }
            />
            {reviewed && (
              <>
                <OrderSummary order={reviewed} />
                <p className="muted small">
                  We check prices and availability again when you create your
                  order.
                </p>
                <button
                  className="primary full-width"
                  disabled={busy}
                  onClick={() => void placeOrder()}
                >
                  {create.isPending ? "Creating order…" : "Create order"}
                </button>
              </>
            )}
            <ErrorNotice error={create.error} />
          </>
        ) : (
          <button
            className="primary full-width"
            disabled={locked || !draft.items.length}
            onClick={onCheckout}
          >
            Checkout
          </button>
        )}
      </aside>
    </div>
  );
}
