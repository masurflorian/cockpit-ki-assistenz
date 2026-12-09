import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Eigener Service Worker (src/sw.ts): Zwischenspeicher wie bisher plus Benachrichtigungen
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      includeAssets: [
        "apple-touch-icon.png",
        "fonts/manrope-latin.woff2",
        "fonts/manrope-latin-ext.woff2",
      ],
      manifest: {
        name: "Cockpit",
        short_name: "Cockpit",
        lang: "de",
        start_url: "/",
        display: "standalone",
        background_color: "#101216",
        theme_color: "#101216",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
  server: {
    port: 5173,
    // IPv4 explizit: „localhost“ löst sonst je nach Rechner nur auf IPv6 auf (iOS-Simulator, Safari)
    host: "127.0.0.1",
    // Im Entwicklungsbetrieb gehen API-Aufrufe an den lokalen Server (COCKPIT_API für einen anderen Port).
    proxy: { "/api": process.env.COCKPIT_API ?? "http://127.0.0.1:3000" },
  },
});
