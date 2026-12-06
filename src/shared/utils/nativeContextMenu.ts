/**
 * Chromium/WebView2 shows its own context menu (Back, Reload, Save as, Print…)
 * on any right-click that nobody cancels. GearMusic draws every menu it needs
 * in React, so cancel the native one at the window level.
 *
 * `preventDefault` only hides the browser menu: it does not stop propagation,
 * so the existing `onContextMenu` handlers keep firing and their custom menus
 * keep opening. The WebView2 controller disables the same menu at the native
 * level (see `disable_native_context_menu` in `src-tauri/src/lib.rs`), which
 * covers cross-origin iframes where page-level events are unreachable.
 */
export function suppressNativeContextMenu(
  target: Pick<
    EventTarget,
    "addEventListener" | "removeEventListener"
  > = window,
): () => void {
  const onContextMenu = (event: Event) => {
    event.preventDefault();
  };

  target.addEventListener("contextmenu", onContextMenu, { capture: true });

  return () => {
    target.removeEventListener("contextmenu", onContextMenu, { capture: true });
  };
}
