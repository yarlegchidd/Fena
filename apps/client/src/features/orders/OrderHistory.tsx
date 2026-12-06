import { useInfiniteQuery } from "@tanstack/react-query";
import { apiRequest } from "../../api/request";
import type { OrderPage } from "../../api/types";
import { ErrorNotice } from "../../components/ErrorNotice";
import { dateTime, money, orderStatus } from "./format";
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
          <div>
            <p className="eyebrow">Your purchases</p>
            <h2 id="history-title">Order history</h2>
          </div>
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
                onClick={() => onSelect(order.id)}
              >
                <div>
                  <strong>Order {order.id.slice(0, 8)}</strong>
                  <span>{money(order.totalMinor, order.currency)}</span>
                </div>
                <div>
                  <small>{dateTime(order.createdAt)}</small>
                  <span className={`status ${order.status.toLowerCase()}`}>
                    {orderStatus[order.status]}
                  </span>
                </div>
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
        <OrderDetail
          key={selectedId}
          id={selectedId}
          busy={busy}
          onBusy={onBusy}
        />
      ) : (
        <section className="panel empty-state">
          <h2>Select an order</h2>
          <p>Review its items, payment status, and available actions.</p>
        </section>
      )}
    </div>
  );
}
