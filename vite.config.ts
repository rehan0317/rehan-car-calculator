import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { VitePWA } from "vite-plugin-pwa";

// GitHub Pages project site lives under /rehan-car-calculator/; the default
// base "/" makes dist/index.html reference root-absolute assets that 404.
// GH_PAGES=1 npm run build produces the Pages build; default build unchanged.
const base = process.env.GH_PAGES ? "/rehan-car-calculator/" : "/";

export default defineConfig({
  base,
  define: {
    // Baked at build time; shown in More > About so the owner can tell
    // which build his phone is actually running (2026-11-23).
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    preact(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png"],
      manifest: {
        name: "Rehan Car Calculator — Chichawatni",
        short_name: "Rehan Car",
        description: "Offline-first rent-a-car calculator for Chichawatni, Punjab, Pakistan.",
        start_url: base,
        display: "standalone",
        background_color: "#0B0C0F",
        theme_color: "#0B0C0F",
        lang: "en",
        icons: [
          { src: `${base}icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
          { src: `${base}icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
      },
      workbox: {
        // Precache the full app shell + seed data so it opens offline after first load.
        globPatterns: ["**/*.{js,css,html,png,json,webmanifest,woff2}"],
        globIgnores: ["data/routes-seed.json"],
        // routes-seed.json (26.8 MB) is the repo's source of truth and stays
        // in public/data for local dev, but it is NEVER uploaded to GitHub
        // Pages (25 MB web-upload limit) and must NOT be precached: a
        // precache entry for a file absent from the server fails the whole
        // service-worker install. The live site precaches the two shards
        // instead (routes-seed-part1/part2.json); the loader falls back to
        // the single file only where it exists.
        // v2 seed data is big (places.json 5.87 MB; routes seed 26.8 MB
        // split into routes-seed-part1/part2.json, ~8.4 + ~9.3 MB, because
        // GitHub web upload refuses files over 25 MB) — far above Workbox's
        // 2 MiB default. The app is offline-first by spec, so the seed MUST
        // be precached. First-install download is ~33 MB total, one-time.
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
        navigateFallback: "index.html",
        runtimeCaching: [
          {
            // Live OSRM lookup only when online; never used for a quote offline.
            urlPattern: /^https:\/\/router\.project-osrm\.org\/.*/i,
            handler: "NetworkFirst",
            options: { cacheName: "osrm-live", expiration: { maxEntries: 50, maxAgeSeconds: 30 * 24 * 3600 } },
          },
        ],
      },
    }),
  ],
});
