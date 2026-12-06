import { installTauriBridge } from "./tauriBridge";

// Runs right after the mobile shim. `installTauriBridge` is a no-op outside
// Tauri and when the mobile bridge already claimed `window.gearmusicElectron`.
installTauriBridge();
