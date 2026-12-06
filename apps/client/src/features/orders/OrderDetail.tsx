import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiRequest } from "../../api/request";
import type { Confirmation, Order } from "../../api/types";
import { ErrorNotice } from "../../components/ErrorNotice";
import { dateTime, orderStatus } from "./format";
import { OrderSummary } from "./OrderSummary";

type Action = "success" | "failure" | "refund";

export function OrderDetail({
  id,
  busy,
  onBusy,
}: {
  id: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const client = useQueryClient();
  const [notice, setNotice] = useState("");
  const operation = useRef<{ action: Action; key: string } | null>(null);
  const order = useQuery({
    queryKey: ["order", id],
    queryFn: ({ signal }) =>
      apiRequest<Order>(`/orders/${encodeURIComponent(id)}`, { signal }),
    refetchInterval: (query) =>
      query.state.data?.status === "PENDING_PAYMENT" ? 2000 : false,
  });
  const confirmation = useQuery({
    queryKey: ["confirmation", id],
    queryFn: ({ signal }) =>
      apiRequest<Confirmation>(
        `/orders/${encodeURIComponent(id)}/confirmation`,
        { signal },
      ),
    refetchInterval: (query) =>
      ["PENDING", "PROCESSING"].includes(query.state.data?.status ?? "") ||
      (query.state.data?.status === "NOT_QUEUED" &&
        order.data?.status !== "EXPIRED")
        ? 2000
        : false,
  });
  const action = useMutation({
    mutationFn: (kind: Action) => {
      if (operation.current?.action !== kind)
        operation.current = { action: kind, key: crypto.randomUUID() };
      return apiRequest<{ order: Order }>(
        `/orders/${encodeURIComponent(id)}/${kind === "refund" ? "refunds" : "payments"}`,
        {
          method: "POST",
          body: {
            idempotencyKey: operation.current.key,
            ...(kind === "refund" ? {} : { outcome: kind }),
          },
        },
      );
    },
    onSuccess: (result) => {
      operation.current = null;
      client.setQueryData(["order", id], result.order);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["order", id] });
      void client.invalidateQueries({ queryKey: ["confirmation", id] });
      void client.invalidateQueries({ queryKey: ["history"] });
      void client.invalidateQueries({ queryKey: ["customer"] });
      void client.invalidateQueries({ queryKey: ["products"] });
    },
  });

  async function perform(kind: Action) {
    onBusy(true);
    setNotice("");
    try {
      await action.mutateAsync(kind);
      setNotice(
        kind === "failure"
          ? "Payment was declined. You can try again before the deadline."
          : kind === "refund"
            ? "Your full refund is complete."
            : "Payment successful. Your order is confirmed.",
      );
    } catch {
      return;
    } finally {
      onBusy(false);
    }
  }

  if (order.isPending)
    return (
      <section className="panel">
        <p role="status">Loading order…</p>
      </section>
    );
  if (!order.data)
    return (
      <section className="panel">
        <ErrorNotice error={order.error} />
        <button onClick={() => void order.refetch()}>
          Try loading order again
        </button>
      </section>
    );
  const current = order.data;
  const emailLabels: Record<Confirmation["status"], string> = {
    NOT_QUEUED: "Available after successful payment",
    PENDING: "Confirmation queued",
    PROCESSING: "Preparing confirmation",
    COMPLETED: "Confirmation sent",
    FAILED: "Confirmation delivery failed; your payment is still recorded",
  };

  return (
    <section
      className="panel order-detail"
      aria-labelledby="order-title"
      aria-busy={busy}
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">Order details</p>
          <h2 id="order-title">Order {current.id.slice(0, 8)}</h2>
        </div>
        <span className={`status ${current.status.toLowerCase()}`}>
          {orderStatus[current.status]}
        </span>
      </div>
      <p className="muted small">
        {current.customerEmail} · {current.deliveryCountry} ·{" "}
        {dateTime(current.createdAt)}
      </p>
      <p className="muted small order-reference">Reference: {current.id}</p>
      <OrderSummary order={current} />
      <dl className="order-meta">
        <div>
          <dt>Payment status</dt>
          <dd>{current.paymentStatus.toLowerCase()}</dd>
        </div>
        <div>
          <dt>Payment deadline</dt>
          <dd>{dateTime(current.expiresAt)}</dd>
        </div>
      </dl>
      {current.availableActions.includes("pay") && (
        <div className="payment-actions">
          <p className="muted small">
            Choose a simulated payment outcome. No real payment is taken.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void perform("success")}
          >
            {action.isPending && action.variables === "success"
              ? "Processing payment…"
              : "Simulate successful payment"}
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void perform("failure")}
          >
            {action.isPending && action.variables === "failure"
              ? "Processing attempt…"
              : "Simulate failed payment"}
          </button>
        </div>
      )}
      {current.status === "PENDING_PAYMENT" &&
        !current.availableActions.includes("pay") && (
          <p className="info-notice">
            The payment window has closed. Expiration is being processed.
          </p>
        )}
      {current.availableActions.includes("refund") && (
        <div className="payment-actions">
          <p className="muted small">
            Refund the full amount paid for this order.
          </p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void perform("refund")}
          >
            {action.isPending ? "Processing refund…" : "Request full refund"}
          </button>
        </div>
      )}
      <p role="status" className="success-notice">
        {notice}
      </p>
      <ErrorNotice error={action.error ?? order.error} />
      <section className="confirmation" aria-labelledby="confirmation-title">
        <h3 id="confirmation-title">Confirmation email</h3>
        {confirmation.isPending && <p role="status">Checking confirmation…</p>}
        <ErrorNotice error={confirmation.error} />
        {confirmation.isError && (
          <button
            className="text-button"
            onClick={() => void confirmation.refetch()}
          >
            Retry confirmation status
          </button>
        )}
        {confirmation.data && (
          <p role="status" className="muted small">
            {emailLabels[confirmation.data.status]}
          </p>
        )}
        {confirmation.data?.email && (
          <details>
            <summary>View simulated email</summary>
            <p className="small">To: {confirmation.data.email.recipient}</p>
            <p>
              <strong>{confirmation.data.email.subject}</strong>
            </p>
            <pre>{confirmation.data.email.body}</pre>
          </details>
        )}
      </section>
      <button
        className="text-button"
        disabled={busy || order.isFetching}
        onClick={() => {
          void order.refetch();
          void confirmation.refetch();
        }}
      >
        Refresh order
      </button>
    </section>
  );
}
