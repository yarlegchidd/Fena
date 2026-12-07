import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { apiRequest } from "../../api/request";
import type { OrderPage } from "../../api/types";
import { ErrorNotice } from "../../components/ErrorNotice";
import { dateTime, money, orderStatus, paymentStatus } from "./format";
import { OrderDetail } from "./OrderDetail";

interface Props {
  email: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}

export function OrderHistory({
  email,
  selectedId,
  onSelect,
  busy,
  onBusy,
}: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const details = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedId) details.current?.focus();
  }, [selectedId]);
  const history = useInfiniteQuery({
    queryKey: ["history", email],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      apiRequest<OrderPage>(
        `/orders?email=${encodeURIComponent(email)}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 5000,
  });
  const orders = history.data?.pages.flatMap((page) => page.orders) ?? [];
  return (
    <div className="history-layout">
      <section className="panel history" aria-labelledby="history-title">
        <div className="section-heading">
          <h1 id="history-title" ref={title} tabIndex={-1}>
            Order history
          </h1>
          <button
            className="text-button"
            disabled={busy || history.isFetching}
            onClick={() => void history.refetch()}
          >
            Refresh history
          </button>
        </div>
        {history.isPending && <p role="status">Loading history…</p>}
        <ErrorNotice error={history.error} />
        {history.isError && !history.data && (
          <button
            className="secondary"
            onClick={() => void history.refetch()}
            disabled={history.isFetching}
          >
            Try again
          </button>
        )}
        {!history.isPending && !history.isError && orders.length === 0 && (
          <p className="empty-state">
            No orders yet. Choose a product in the shop to get started.
          </p>
        )}
        <ul className="history-list">
          {orders.map((order) => (
            <li key={order.id}>
              <button
                className={
                  selectedId === order.id
                    ? "history-order selected"
                    : "history-order"
                }
                disabled={busy}
                aria-pressed={selectedId === order.id}
                onClick={() => {
                  if (selectedId === order.id) details.current?.focus();
                  else onSelect(order.id);
                }}
              >
                <span className="history-row">
                  <strong>Order {order.id.slice(0, 8)}</strong>
                  <span>{money(order.totalMinor, order.currency)}</span>
                </span>
                <time dateTime={order.createdAt}>
                  {dateTime(order.createdAt)}
                </time>
                <span className="history-statuses">
                  <span className={`status ${order.status.toLowerCase()}`}>
                    {orderStatus[order.status]}
                  </span>
                  <span>Payment: {paymentStatus[order.paymentStatus]}</span>
                </span>
                {order.availableActions.includes("pay") && (
                  <span className="continue-payment">Continue payment</span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {history.hasNextPage && (
          <button
            className="secondary full-width"
            disabled={busy || history.isFetching}
            onClick={() => void history.fetchNextPage()}
          >
            {history.isFetchingNextPage ? "Loading…" : "Load older orders"}
          </button>
        )}
      </section>
      {selectedId ? (
        <div
          className="history-detail"
          ref={details}
          tabIndex={-1}
          aria-label="Order details"
          role="region"
        >
          <button
            className="text-button back-to-orders"
            onClick={() => title.current?.focus()}
            disabled={busy}
          >
            Back to order history
          </button>
          <OrderDetail
            key={selectedId}
            id={selectedId}
            busy={busy}
            onBusy={onBusy}
          />
        </div>
      ) : orders.length > 0 ? (
        <section className="panel empty-state">
          <h2>Select an order</h2>
          <p>Review its items, payment status, and available actions.</p>
        </section>
      ) : null}
    </div>
  );
}
