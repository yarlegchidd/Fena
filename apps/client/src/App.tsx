import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest } from "./api/request";
import type { Customer } from "./api/types";
import { ErrorNotice } from "./components/ErrorNotice";
import { Shop } from "./features/orders/Shop";
import { OrderHistory } from "./features/orders/OrderHistory";
import "./App.css";

function App() {
  const client = useQueryClient();
  const [email, setEmail] = useState("alex.gb@example.test");
  const [activeEmail, setActiveEmail] = useState("");
  const [tab, setTab] = useState<"shop" | "orders">("shop");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const customer = useQuery({
    queryKey: ["customer", activeEmail],
    queryFn: ({ signal }) =>
      apiRequest<Customer>(
        `/customers/lookup?email=${encodeURIComponent(activeEmail)}`,
        { signal },
      ),
    enabled: activeEmail.length > 0,
    retry: false,
  });

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#main" aria-label="Fena orders">
          <span className="brand-mark" aria-hidden="true">
            f
          </span>
          fena<span className="brand-caption">Orders</span>
        </a>
        <span className="demo-label">Demo workspace · No real payments</span>
      </header>
      <main id="main">
        <section className="page-heading">
          <div>
            <p className="eyebrow">A simpler way to shop</p>
            <h1>Good things, thoughtfully chosen.</h1>
            <p className="muted">
              Browse the collection. Make it yours. Keep every order in view.
            </p>
          </div>
        </section>
        {!customer.data ? (
          <section
            className="panel customer-entry"
            aria-labelledby="customer-title"
          >
            <p className="eyebrow">Welcome back</p>
            <h2 id="customer-title">Choose your customer</h2>
            <p className="muted">
              Enter an existing customer email to use their delivery country,
              currency, and coupons.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const normalized = email.trim().toLowerCase();
                if (normalized === activeEmail) void customer.refetch();
                else setActiveEmail(normalized);
              }}
            >
              <label htmlFor="customer-email">Customer email</label>
              <div className="email-row">
                <input
                  id="customer-email"
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={customer.isFetching}
                />
                <button className="primary" disabled={customer.isFetching}>
                  {customer.isFetching ? "Loading customer…" : "Continue"}
                </button>
              </div>
            </form>
            <p className="muted small">
              Demo customers: alex.gb@example.test (GBP) or
              casey.ie@example.test (EUR).
            </p>
            <ErrorNotice error={customer.error} />
          </section>
        ) : (
          <>
            <section className="customer-bar" aria-label="Current customer">
              <div>
                <strong>{customer.data.name}</strong>
                <span>
                  {customer.data.email} ·{" "}
                  {customer.data.deliveryCountry === "GB"
                    ? "United Kingdom"
                    : "Ireland"}{" "}
                  · {customer.data.currency}
                </span>
              </div>
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setActiveEmail("");
                  setSelectedId(null);
                  setTab("shop");
                }}
              >
                Change customer
              </button>
            </section>
            <ErrorNotice error={customer.error} />
            <nav className="workspace-nav" aria-label="Orders workspace">
              <button
                aria-current={tab === "shop" ? "page" : undefined}
                disabled={busy}
                onClick={() => {
                  setTab("shop");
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
                disabled={busy}
                onClick={() => setTab("orders")}
              >
                Orders
              </button>
            </nav>
            <div hidden={tab !== "shop"}>
              <Shop
                key={customer.data.email}
                customer={customer.data}
                busy={busy}
                onBusy={setBusy}
                onCreated={(order) => {
                  setSelectedId(order.id);
                  setTab("orders");
                }}
              />
            </div>
            {tab === "orders" && (
              <OrderHistory
                email={customer.data.email}
                selectedId={selectedId}
                onSelect={setSelectedId}
                busy={busy}
                onBusy={setBusy}
              />
            )}
          </>
        )}
      </main>
      <footer className="site-footer">
        <strong>fena</strong>
        <span>Orders, without the ordinary complications.</span>
      </footer>
    </div>
  );
}

export default App;
