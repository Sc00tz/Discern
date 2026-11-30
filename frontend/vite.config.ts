import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the UI runs on Vite's server and the API on Discern's (DISCERN_PORT, 8080 by default).
const api = process.env.DISCERN_API ?? "http://127.0.0.1:8080";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api/events": { target: api.replace(/^http/, "ws"), ws: true },
      "/api": api,
    },
  },
});
