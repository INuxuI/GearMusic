import { installMobileBridge } from "./mobileBridge";

// `?mobile=1` turns the normal renderer into the Android PWA build. The bridge
// must be installed before any other module reads `window.gearmusicElectron`.
const params = new URLSearchParams(window.location.search);
const isMobile =
  params.get("mobile") === "1" || window.location.hash.startsWith("#/mobile");

if (isMobile) {
  installMobileBridge();

  // Keep the router on a valid route when opened through an installed PWA.
  if (window.location.hash.startsWith("#/mobile")) {
    history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search + "#/",
    );
  }
}
