import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig } from "vite";

export default defineConfig(() => {
  const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
  const environment = existsSync(envPath)
    ? parseEnv(readFileSync(envPath, "utf8"))
    : {};
  const port = process.env.PORT ?? environment.PORT ?? "3000";

  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": {
          target: `http://127.0.0.1:${port}`,
          changeOrigin: true,
        },
      },
    },
  };
});
