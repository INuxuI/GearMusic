import { useEffect, type RefObject } from "react";

/**
 * Dismisses a floating surface when the user presses outside of it.
 *
 * `pointerdown` is used instead of `click` so the surface closes before the
 * element under the pointer runs its own action, which is what users expect
 * from popovers and non-modal dialogs.
 */
export function useDismissOnOutsideClick<T extends HTMLElement>(
  ref: RefObject<T | null>,
  onDismiss: () => void,
  enabled = true,
): void {
  useEffect(() => {
    if (!enabled) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (ref.current?.contains(target)) return;
      onDismiss();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [enabled, onDismiss, ref]);
}
