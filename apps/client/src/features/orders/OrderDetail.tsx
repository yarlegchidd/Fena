import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiRequest } from "../../api/request";
import type { Confirmation, Order } from "../../api/types";
import { ErrorNotice } from "../../components/ErrorNotice";
import { dateTime, orderStatus, paymentStatus } from "./format";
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
  const [completedAction, setCompletedAction] = useState<Action | null>(null);
  const operation = useRef<{ action: Action; key: string } | null>(null);
  const order = useQuery({
    queryKey: ["order", id],
    queryFn: ({ signal }) =>
      apiRequest<Order>(`/orders/${encodeURIComponent(id)}`, { signal }),
    refetchInterval: (query) =>
      query.state.data?.status === "PENDING_PAYMENT" ? 2000 : false,
  });
  const hasPaid =
    order.data?.paymentStatus === "PAID" ||
    order.data?.paymentStatus === "REFUNDED";
  const confirmation = useQuery({
    queryKey: ["confirmation", id],
    queryFn: ({ signal }) =>
      apiRequest<Confirmation>(
        `/orders/${encodeURIComponent(id)}/confirmation`,
        { signal },
      ),
    enabled: hasPaid,
    refetchInterval: (query) =>
      ["NOT_QUEUED", "PENDING", "PROCESSING"].includes(
        query.state.data?.status ?? "",
      )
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
    setCompletedAction(null);
    try {
      await action.mutateAsync(kind);
      setCompletedAction(kind);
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
  const canPay = current.availableActions.includes("pay");
  const deadline = dateTime(current.expiresAt);
  const actionPending = busy || action.isPending;
  const emailLabels: Record<Confirmation["status"], string> = {
    NOT_QUEUED: "Waiting for confirmation status",
    PENDING: "Confirmation queued",
    PROCESSING: "Preparing confirmation",
    COMPLETED: "Confirmation sent",
    FAILED: "Confirmation delivery failed. Your payment is still recorded.",
  };

  return (
    <section
      className="panel order-detail"
      aria-labelledby="order-title"
      aria-busy={actionPending}
    >
      <div className="section-heading">
        <div>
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
          <dd>{paymentStatus[current.paymentStatus]}</dd>
        </div>
        {!hasPaid && (
          <div>
            <dt>Payment deadline</dt>
            <dd>{deadline}</dd>
          </div>
        )}
      </dl>
      {canPay && (
        <div className="payment-actions pay-actions">
          {completedAction === "failure" && (
            <p className="info-notice" role="status">
              Payment declined. Try again before {deadline}.
            </p>
          )}
          <button
            className="primary"
            disabled={actionPending}
            onClick={() => void perform("success")}
          >
            {action.isPending && action.variables === "success"
              ? "Processing payment…"
              : "Pay order"}
          </button>
          <button
            className="text-button payment-test-action"
            disabled={actionPending}
            onClick={() => void perform("failure")}
          >
            {action.isPending && action.variables === "failure"
              ? "Processing attempt…"
              : "Simulate failed payment"}
          </button>
        </div>
      )}
      {!canPay && current.status === "PENDING_PAYMENT" && (
        <p className="info-notice" role="status">
          The payment window has closed. Expiration is being processed.
        </p>
      )}
      {current.status === "EXPIRED" && (
        <p className="info-notice" role="status">
          The order expired before payment was completed.
        </p>
      )}
      {current.availableActions.includes("refund") && (
        <div className="payment-actions">
          <button
            className="secondary"
            disabled={actionPending}
            onClick={() => void perform("refund")}
          >
            {action.isPending ? "Processing refund…" : "Request full refund"}
          </button>
        </div>
      )}
      <p role="status" className="success-notice">
        {completedAction === "refund" && "Your full refund is complete."}
        {completedAction === "success" &&
          current.status === "CONFIRMED" &&
          "Payment successful. Your order is confirmed."}
      </p>
      <ErrorNotice error={action.error ?? order.error} />
      {hasPaid && (
        <section className="confirmation" aria-labelledby="confirmation-title">
          <h3 id="confirmation-title">Confirmation email</h3>
          {confirmation.isPending && (
            <p role="status">Checking confirmation…</p>
          )}
          <ErrorNotice error={confirmation.error} />
          {confirmation.isError && (
            <button
              className="text-button"
              onClick={() => void confirmation.refetch()}
            >
              Refresh confirmation status
            </button>
          )}
          {confirmation.data && (
            <p role="status" className="muted small">
              {emailLabels[confirmation.data.status]}
            </p>
          )}
          {confirmation.data?.email && (
            <details>
              <summary>View test email</summary>
              <p className="small">To: {confirmation.data.email.recipient}</p>
              <p>
                <strong>{confirmation.data.email.subject}</strong>
              </p>
              <pre>{confirmation.data.email.body}</pre>
            </details>
          )}
        </section>
      )}
      <button
        className="text-button"
        disabled={actionPending || order.isFetching}
        onClick={() => {
          void order.refetch();
          if (hasPaid) void confirmation.refetch();
        }}
      >
        Refresh order
      </button>
    </section>
  );
}
