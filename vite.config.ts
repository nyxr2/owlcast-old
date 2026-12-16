import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// Public hosting (NYXHOST_DOMAIN set -> app.py exports NYXHOST_ALLOWED_HOST):
//  - accept the public Host header
//  - proxy the auth/data API on the SAME origin, so only port 3000 has to be published
//  - no HMR websocket (it cannot work through a tunnel / reverse proxy)
const publicHost = process.env.NYXHOST_ALLOWED_HOST || "";
const apiProxy = {
  "/auth/v1": { target: "http://127.0.0.1:54321", xfwd: true },
  "/rest/v1": { target: "http://127.0.0.1:54321", xfwd: true },
};
const hosts = [publicHost, "localhost", "127.0.0.1"];

// Pre-transform the heavy pages when the dev server starts, so the first visit to /dashboard does not
// wait for Vite to compile them on demand (this was a large part of the slow first load).
const warmup = {
  clientFiles: [
    "./src/routes/__root.tsx",
    "./src/routes/login.tsx",
    "./src/routes/_authenticated/route.tsx",
    "./src/routes/_authenticated/dashboard.tsx",
    "./src/components/owlcast/*.tsx",
    "./src/integrations/supabase/client.ts",
  ],
  ssrFiles: ["./src/server/dashboard.functions.ts", "./src/integrations/supabase/auth-middleware.ts"],
};

export default defineConfig({
  plugins: [tanstackStart(), viteReact(), tailwindcss()],
  resolve: {
    tsconfigPaths: true,
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    warmup,
    ...(publicHost ? { allowedHosts: hosts, hmr: false, proxy: apiProxy } : {}),
  },
  ...(publicHost ? { preview: { allowedHosts: hosts, proxy: apiProxy } } : {}),
});
