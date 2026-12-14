import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const apiTarget = process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:5000";
const resolvedApiUrl =
  process.env.VITE_API_URL ||
  process.env.REACT_APP_API_URL ||
  process.env.API_URL ||
  "";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envPrefix: ["VITE_", "REACT_APP_"],
  define: {
    __SERVIGO_API_URL__: JSON.stringify(resolvedApiUrl),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "build",
  },
  server: {
    host: "0.0.0.0",
    port: parseInt(process.env.PORT || "3000", 10),
    strictPort: false,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/uploads": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/socket.io": {
        target: apiTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: parseInt(process.env.PORT || "3000", 10),
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/uploads": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/socket.io": {
        target: apiTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
