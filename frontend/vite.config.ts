import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

declare const process: { env: Record<string, string | undefined> };

function normalizeBase(raw?: string) {
  const cleaned = (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  return cleaned ? `/${cleaned}/` : "/";
}

const base = normalizeBase(process.env.BASE_PATH);

export default defineConfig({
  base,
  plugins: [react(), tailwind()],
  server: {
    proxy: {
      "/api/": { target: "http://127.0.0.1:8000", changeOrigin: true },
    },
  },
});
