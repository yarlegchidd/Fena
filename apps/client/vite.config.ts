import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { defineConfig } from "vite";

async function waitForApi(target: string) {
  console.info(`Waiting for API readiness at ${target}/api/health/ready…`);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${target}/api/health/ready`, {
        signal: AbortSignal.timeout(Math.min(1000, deadline - Date.now())),
      });
      if (response.ok) {
        const health = await response.json();
        if (
          typeof health === "object" &&
          health !== null &&
          "status" in health &&
          health.status === "ok" &&
          "database" in health &&
          health.database === "up"
        ) {
          return;
        }
      }
    } catch {
      await delay(500);
      continue;
    }
    await delay(500);
  }
  throw new Error(`API at ${target} did not become ready within 60 seconds.`);
}

export default defineConfig(async ({ command, isPreview }) => {
  const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
  const environment = existsSync(envPath)
    ? parseEnv(readFileSync(envPath, "utf8"))
    : {};
  const port = process.env.PORT ?? environment.PORT ?? "3000";
  const target = `http://127.0.0.1:${port}`;
  if (command === "serve" && !isPreview) await waitForApi(target);

  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
        },
      },
    },
  };
});
