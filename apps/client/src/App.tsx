import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest } from "./api/request";
import type { Customer } from "./api/types";
import { ErrorNotice } from "./components/ErrorNotice";
import { Shop } from "./features/orders/Shop";
import { OrderHistory } from "./features/orders/OrderHistory";
import "./App.css";

type Tab = "shop" | "orders";

function lookupCustomer(email: string, signal?: AbortSignal) {
  return apiRequest<Customer>(
    `/customers/lookup?email=${encodeURIComponent(email)}`,
    { signal },
  );
}

function App() {
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [activeEmail, setActiveEmail] = useState("");
  const [requestedTab, setRequestedTab] = useState<Tab | null>(null);
  const [tab, setTab] = useState<Tab>("shop");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const customer = useQuery({
    queryKey: ["customer", activeEmail],
    queryFn: ({ signal }) => lookupCustomer(activeEmail, signal),
    enabled: activeEmail.length > 0,
    retry: false,
  });
  const lookup = useMutation({
    mutationFn: (value: string) => lookupCustomer(value),
    onSuccess: (result) => {
      client.setQueryData(["customer", result.email], result);
      if (result.email !== activeEmail) setSelectedId(null);
      setActiveEmail(result.email);
      setTab(requestedTab ?? "shop");
      setRequestedTab(null);
    },
  });

  function requestEmail(destination: Tab) {
    lookup.reset();
    setEmail(activeEmail);
    setRequestedTab(destination);
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#main">
          Orders
        </a>
        <nav className="workspace-nav" aria-label="Orders workspace">
          <button
            aria-current={tab === "shop" ? "page" : undefined}
            disabled={busy || lookup.isPending}
            onClick={() => {
              setRequestedTab(null);
              setTab("shop");
              if (activeEmail)
                void client.invalidateQueries({
                  queryKey: ["customer", activeEmail],
                });
              void client.invalidateQueries({ queryKey: ["products"] });
            }}
          >
            Shop
          </button>
          <button
            aria-current={tab === "orders" ? "page" : undefined}
            disabled={busy || lookup.isPending}
            onClick={() => {
              if (!customer.data) requestEmail("orders");
              else {
                setRequestedTab(null);
                setTab("orders");
              }
            }}
          >
            Orders
          </button>
          <button
            disabled={busy || lookup.isPending}
            onClick={() => requestEmail(tab)}
          >
            {customer.data ? "Change customer" : "Use my email"}
          </button>
        </nav>
      </header>
      <main id="main">
        {customer.data && (
          <p className="current-customer">
            <strong>{customer.data.name}</strong> · {customer.data.email}
          </p>
        )}
        {requestedTab && (
          <section
            className="panel customer-entry"
            aria-labelledby="customer-title"
          >
            <h2 id="customer-title">Enter your email</h2>
            <p className="muted">
              Use an email associated with an existing customer.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                lookup.mutate(email.trim().toLowerCase());
              }}
            >
              <label htmlFor="customer-email">Customer email</label>
              <div className="email-row">
                <input
                  autoFocus
                  id="customer-email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={lookup.isPending}
                />
                <button className="primary" disabled={lookup.isPending}>
                  {lookup.isPending ? "Loading customer…" : "Continue"}
                </button>
                <button
                  type="button"
                  disabled={lookup.isPending}
                  onClick={() => setRequestedTab(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
            <ErrorNotice error={lookup.error} />
          </section>
        )}
        <ErrorNotice error={customer.error} />
        <div hidden={tab !== "shop"}>
          <Shop
            key={activeEmail}
            customer={customer.data}
            quantities={quantities}
            onQuantities={setQuantities}
            onCheckout={() => requestEmail("shop")}
            busy={busy || requestedTab !== null}
            onBusy={setBusy}
            onCreated={(order) => {
              setSelectedId(order.id);
              setTab("orders");
            }}
          />
        </div>
        {tab === "orders" && customer.data && (
          <OrderHistory
            email={customer.data.email}
            selectedId={selectedId}
            onSelect={setSelectedId}
            busy={busy || requestedTab !== null}
            onBusy={setBusy}
          />
        )}
      </main>
    </div>
  );
}

export default App;
