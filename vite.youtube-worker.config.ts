import { defineConfig } from "vite";

/**
 * Builds the hidden YouTube worker as a single IIFE. The Rust side injects it
 * into a hidden WebView2 window that lives on https://www.youtube.com, which
 * is required for BotGuard integrity tokens to be accepted.
 */
export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false,
    lib: {
      entry: "src/desktop/youtube/worker-entry.ts",
      name: "GearMusicYoutubeWorker",
      formats: ["iife"],
      fileName: () => "youtube-worker.js",
    },
    minify: true,
  },
});
