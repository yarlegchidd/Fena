import { useEffect, useState } from "react";
import { getReadiness } from "./api/health";
import "./App.css";

type Connection =
  { status: "loading" | "ready" } | { status: "error"; message: string };

function App() {
  const [connection, setConnection] = useState<Connection>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    getReadiness(signal).then(
      () => {
        if (!controller.signal.aborted) setConnection({ status: "ready" });
      },
      () => {
        if (!controller.signal.aborted)
          setConnection({
            status: "error",
            message: "Unable to connect right now. Please try again.",
          });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  return (
    <main className="workspace">
      <p className="eyebrow">Fena</p>
      <h1>Orders</h1>
      <p>Your orders workspace is taking shape.</p>
      <section
        className="connection"
        aria-labelledby="connection-title"
        aria-busy={connection.status === "loading"}
      >
        <h2 id="connection-title">Connection</h2>
        <p role="status">
          {connection.status === "loading" && "Checking availability…"}
          {connection.status === "ready" && "Connected and ready."}
          {connection.status === "error" && connection.message}
        </p>
        <button
          type="button"
          disabled={connection.status === "loading"}
          onClick={() => {
            setConnection({ status: "loading" });
            setAttempt((value) => value + 1);
          }}
        >
          {connection.status === "loading" ? "Checking…" : "Check again"}
        </button>
      </section>
    </main>
  );
}

export default App;
