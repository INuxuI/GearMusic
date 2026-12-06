import type { Plugin } from "vite";

function contentSecurityPolicy(isDev: boolean): string {
  const scriptSources = [
    "'self'",
    "'unsafe-eval'",
    "'wasm-unsafe-eval'",
    ...(isDev ? ["'unsafe-inline'"] : []),
  ];
  return [
    "default-src 'self'",
    `script-src ${scriptSources.join(" ")}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' * http: https: data: blob: gearmusic-local: asset: http://asset.localhost",
    "media-src 'self' * http: https: data: blob: gearmusic-local: asset: http://asset.localhost",
    "connect-src 'self' * http: https: ws: wss: data: blob: ipc: http://ipc.localhost",
    `frame-src https://*.tryliner.fun${isDev ? " http://localhost:* http://127.0.0.1:*" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; ");
}

export function contentSecurityPolicyPlugin(): Plugin {
  let isDev = false;
  return {
    name: "gearmusic-content-security-policy",
    configResolved(config) {
      isDev = config.command === "serve";
    },
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: {
            "http-equiv": "Content-Security-Policy",
            content: contentSecurityPolicy(isDev),
          },
          injectTo: "head-prepend",
        },
      ];
    },
  };
}
