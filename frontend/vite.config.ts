import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const apiTarget = process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:5000";
const resolvedApiUrl =
  process.env.VITE_API_URL ||
  process.env.REACT_APP_API_URL ||
  process.env.API_URL ||
  "";
const resolvedSiteUrl = (process.env.VITE_SITE_URL || "https://servigo.me").replace(/\/+$/, "");

function readBusinessFacts() {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, "./src/config/business.ts"), "utf8");
    const brandMatch = raw.match(/brandName:\s*"([^"]+)"/);
    const cityMatch = raw.match(/city:\s*"([^"]+)"/);
    return {
      brandName: brandMatch?.[1] || "ServiGo",
      city: cityMatch?.[1] || "Godda",
    };
  } catch {
    return { brandName: "ServiGo", city: "Godda" };
  }
}

function brandMetaPlugin() {
  const { brandName, city } = readBusinessFacts();
  return {
    name: "servigo-brand-meta",
    transformIndexHtml(html: string) {
      return html
        .replace(/https:\/\/servigo\.me/g, resolvedSiteUrl)
        .replace(/ServiGo \| Doorstep appliance repair in Godda/g, `${brandName} | Doorstep appliance repair in ${city}`)
        .replace(/in Godda for AC/g, `in ${city} for AC`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brandMetaPlugin()],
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
