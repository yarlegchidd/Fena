import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiRequest } from "../../api/request";
import type {
  Customer,
  Order,
  OrderDraft,
  Preview,
  Product,
} from "../../api/types";
import { ErrorNotice } from "../../components/ErrorNotice";
import { money } from "./format";
import { OrderSummary } from "./OrderSummary";

interface Props {
  customer: Customer;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCreated: (order: Order) => void;
}

export function Shop({ customer, busy, onBusy, onCreated }: Props) {
  const client = useQueryClient();
  const products = useQuery({
    queryKey: ["products"],
    queryFn: ({ signal }) => apiRequest<Product[]>("/products", { signal }),
  });
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [couponCode, setCouponCode] = useState("");
  const operation = useRef<{ fingerprint: string; key: string } | null>(null);
  const draft: OrderDraft = {
    email: customer.email,
    items: Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([productId, quantity]) => ({ productId, quantity })),
    ...(couponCode ? { couponCode } : {}),
  };
  const fingerprint = JSON.stringify(draft);
  const preview = useMutation({
    mutationFn: (input: OrderDraft) =>
      apiRequest<Preview>("/orders/preview", { method: "POST", body: input }),
  });
  const create = useMutation({
    mutationFn: (input: OrderDraft & { idempotencyKey: string }) =>
      apiRequest<Order>("/orders", { method: "POST", body: input }),
  });
  const reviewed =
    preview.data && JSON.stringify(preview.variables) === fingerprint
      ? preview.data
      : null;
  const locked = busy || preview.isPending;

  async function placeOrder() {
    if (!reviewed) return;
    if (operation.current?.fingerprint !== fingerprint)
      operation.current = { fingerprint, key: crypto.randomUUID() };
    onBusy(true);
    try {
      const order = await create.mutateAsync({
        ...draft,
        idempotencyKey: operation.current.key,
      });
      setQuantities({});
      setCouponCode("");
      preview.reset();
      operation.current = null;
      client.setQueryData(["order", order.id], order);
      void client.invalidateQueries({ queryKey: ["history", customer.email] });
      void client.invalidateQueries({ queryKey: ["products"] });
      void client.invalidateQueries({ queryKey: ["customer", customer.email] });
      onCreated(order);
    } catch {
      return;
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="shop-layout">
      <section aria-labelledby="products-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">The collection</p>
            <h2 id="products-title">Find your next favourite</h2>
          </div>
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
            const price =
              customer.currency === "GBP"
                ? product.priceList.gbpMinor
                : product.priceList.eurMinor;
            const quantity = quantities[product.id] ?? 0;
            const available =
              price !== null &&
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
                  {price === null
                    ? `Unavailable in ${customer.currency}`
                    : money(price, customer.currency)}
                  {price !== null && <span> excluding VAT</span>}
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
                      onClick={() => {
                        setQuantities({
                          ...quantities,
                          [product.id]: quantity - 1,
                        });
                        create.reset();
                      }}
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
                        setQuantities({
                          ...quantities,
                          [product.id]: Number.isFinite(value)
                            ? Math.min(
                                2147483647,
                                Math.max(0, Math.floor(value)),
                              )
                            : 0,
                        });
                        create.reset();
                      }}
                    />
                    <button
                      aria-label={`Increase quantity of ${product.name}`}
                      disabled={locked || !available || quantity >= max}
                      onClick={() => {
                        setQuantities({
                          ...quantities,
                          [product.id]: quantity + 1,
                        });
                        create.reset();
                      }}
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    className="secondary"
                    disabled={locked || !available}
                    onClick={() => {
                      setQuantities({ ...quantities, [product.id]: 1 });
                      create.reset();
                    }}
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
        <p className="eyebrow">Your selection</p>
        <h2 id="checkout-title">Order review</h2>
        <p className="muted">
          Delivery to{" "}
          {customer.deliveryCountry === "GB" ? "the United Kingdom" : "Ireland"}{" "}
          · {customer.currency}
        </p>
        {draft.items.length === 0 ? (
          <p className="empty-state">Choose a product to start your order.</p>
        ) : (
          <ul className="basket-list">
            {draft.items.map((item) => (
              <li key={item.productId}>
                <span>
                  {products.data?.find(
                    (product) => product.id === item.productId,
                  )?.name ?? item.productId}
                </span>
                <strong>× {item.quantity}</strong>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor="coupon">Discount coupon</label>
        <select
          id="coupon"
          value={couponCode}
          disabled={locked}
          onChange={(event) => {
            setCouponCode(event.target.value);
            create.reset();
          }}
        >
          <option value="">No coupon</option>
          {customer.coupons.map((coupon) => (
            <option
              key={coupon.code}
              value={coupon.code}
              disabled={!coupon.available}
            >
              {coupon.code} · {coupon.discountPercentage}%
              {coupon.category ? ` ${coupon.category}` : " all products"}
              {!coupon.available ? " · unavailable" : ""}
            </option>
          ))}
        </select>
        <button
          className="secondary full-width"
          disabled={locked || draft.items.length === 0}
          onClick={() => preview.mutate(draft)}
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
              Prices and availability are checked again when you place your
              order. You can review the final total before paying.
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
      </aside>
    </div>
  );
}
