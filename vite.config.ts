import { defineConfig, loadEnv, type PluginOption } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import electron from "vite-plugin-electron/simple";
import path from "path";
import pkg from "./package.json" with { type: "json" };
import { contentSecurityPolicyPlugin } from "./vite.csp.ts";

// The Android PWA runs in a normal browser, where SoundCloud / YouTube block
// cross-origin requests. The dev server forwards those few hosts server-side
// so search and catalog work from the phone without a GearMusic account.
const MOBILE_PROXY_ROUTES: Array<[string, string]> = [
  ["/mp/sc-home", "https://soundcloud.com"],
  ["/mp/sndcdn/", "https://a-v2.sndcdn.com/"],
  ["/mp/sc-api/", "https://api-v2.soundcloud.com/"],
  ["/mp/yt-sw", "https://www.youtube.com/sw.js_data"],
  ["/mp/yt/", "https://www.youtube.com/"],
  ["/mp/ytm/", "https://music.youtube.com/"],
  // YouTube media URLs are IP-bound to the proxy, so stream audio through it.
  ["/mp/gv/", "https://"],
];

function readRequestBody(req: any): Promise<string | undefined> {
  if (req.method === "GET" || req.method === "HEAD")
    return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => resolve(body));
    req.on("error", () => resolve(body));
  });
}

function mobileProxyPlugin(): PluginOption {
  return {
    name: "gearmusic-mobile-proxy",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || "";
        if (!url.startsWith("/mp/")) return next();
        const route = MOBILE_PROXY_ROUTES.find(([prefix]) =>
          url.startsWith(prefix),
        );
        if (!route) return next();

        const target = route[1] + url.slice(route[0].length);
        const started = Date.now();
        try {
          const headers: Record<string, string> = {};
          for (const [key, value] of Object.entries(req.headers)) {
            const name = key.toLowerCase();
            if (
              !value ||
              [
                "host",
                "connection",
                "content-length",
                "accept-encoding",
              ].includes(name)
            )
              continue;
            headers[key] = Array.isArray(value) ? value[0] : value;
          }
          // YouTube rejects browser-origin requests ("Sorry..." 403). Strip
          // origin/referer so the proxy looks like a normal API client.
          if (target.includes("youtube.com")) {
            delete headers["origin"];
            delete headers["referer"];
            headers["user-agent"] =
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
          }

          // SoundCloud serves a stripped-down page to mobile UAs (no app
          // scripts with the client id). Always request the desktop page.
          if (target === "https://soundcloud.com") {
            headers["user-agent"] =
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
            headers["accept-language"] = "en-US,en;q=0.9";
          }
          // Desktop code asks for a specific UA through a custom header (TV
          // sign-in needs the Cobalt UA to get the right YouTube TV page).
          const uaOverride = headers["x-liner-user-agent"];
          if (uaOverride) {
            headers["user-agent"] = Array.isArray(uaOverride)
              ? uaOverride[0]
              : uaOverride;
          }

          const upstream = await fetch(target, {
            method: req.method,
            headers,
            body: await readRequestBody(req),
          });
          res.statusCode = upstream.status;

          if (route[0] === "/mp/gv/") {
            // Stream media ranges through instead of buffering whole tracks.
            for (const name of [
              "content-type",
              "content-length",
              "accept-ranges",
              "content-range",
              "cache-control",
            ]) {
              const value = upstream.headers.get(name);
              if (value) res.setHeader(name, value);
            }
            console.log(
              `[mobile-proxy] audio ${upstream.status} (${Date.now() - started}ms)`,
            );
            if (upstream.body) {
              const { Readable } = await import("node:stream");
              Readable.fromWeb(upstream.body as any).pipe(res);
              return;
            }
          }

          const contentType = upstream.headers.get("content-type");
          if (contentType) res.setHeader("content-type", contentType);
          const body = Buffer.from(await upstream.arrayBuffer());
          console.log(
            `[mobile-proxy] ${target.slice(0, 120)} -> ${upstream.status} (${Date.now() - started}ms, ${body.length}b)`,
          );
          res.end(body);
        } catch (error) {
          console.warn(`[mobile-proxy] FAILED ${target.slice(0, 120)}:`, error);
          res.statusCode = 502;
          res.end(String(error));
        }
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  if (command === "serve") {
    const devEnv = loadEnv(mode, process.cwd(), ["GEARMUSIC_", "VITE_API_URL"]);
    for (const name of [
      "GEARMUSIC_DEV_SIGNING_SECRET",
      "GEARMUSIC_SIMULATE",
      "GEARMUSIC_SIMULATE_COUNTRY",
      "VITE_API_URL",
    ]) {
      if (devEnv[name] && !process.env[name]) process.env[name] = devEnv[name];
    }
  }

  // Web-only mode is used by the Android PWA: no native bridge, no
  // single-instance lock, no Tauri window — the mobile shim replaces it.
  const webOnly = process.env.GEARMUSIC_WEB_ONLY === "1";
  // Tauri sets TAURI_ENV_PLATFORM for its beforeDevCommand/beforeBuildCommand
  // hooks. Keep the Electron plugin out of those runs so `tauri dev` does not
  // spawn a second desktop app next to the webview.
  const tauriBuild = Boolean(process.env.TAURI_ENV_PLATFORM);
  const plugins: PluginOption[] = [
    react(),
    tailwindcss(),
    contentSecurityPolicyPlugin(),
  ];

  if (webOnly) {
    plugins.push(mobileProxyPlugin());
  } else if (!tauriBuild) {
    plugins.push(
      electron({
        main: {
          entry: "electron/main.ts",
          vite: {
            define: {
              __GEARMUSIC_CHANNEL__: JSON.stringify(
                process.env.GEARMUSIC_CHANNEL ?? "production",
              ),
              __GEARMUSIC_FORCE_LOCAL_RENDERER__: JSON.stringify(
                process.env.GEARMUSIC_FORCE_LOCAL_RENDERER === "1",
              ),
              __APP_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
            },
          },
        },
        preload: {
          input: "electron/preload.ts",
          vite: {
            build: {
              rollupOptions: {
                output: {
                  format: "cjs",
                  entryFileNames: "preload.cjs",
                },
              },
            },
          },
        },
      }),
    );
  }

  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins,
    clearScreen: false,
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
        "next/navigation": path.resolve(
          import.meta.dirname,
          "./src/lib/navigation.tsx",
        ),
        "next/link": path.resolve(
          import.meta.dirname,
          "./src/lib/navigation.tsx",
        ),
        "next/image": path.resolve(
          import.meta.dirname,
          "./src/components/ui/AppImage.tsx",
        ),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      chunkSizeWarningLimit: 2048,
      rollupOptions: {
        input: {
          main: path.resolve(import.meta.dirname, "index.html"),
          // The overlay window has its own tiny entry point so it never loads
          // the main application shell.
          overlay: path.resolve(import.meta.dirname, "overlay.html"),
        },
      },
    },
  };
});
