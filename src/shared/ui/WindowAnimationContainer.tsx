import { type ReactNode, useEffect } from "react";
import { create } from "zustand";

export type WindowAnimationPhase = "idle" | "closing";

interface WindowAnimationStore {
  phase: WindowAnimationPhase;
  triggerMinimize: () => void;
  triggerClose: () => void;
  reset: () => void;
}

export const useWindowAnimationStore = create<WindowAnimationStore>(
  (set, get) => ({
    phase: "idle",
    triggerMinimize: () => {
      // Native instant minimize: zero DOM opacity/scale manipulation.
      // Preserves the DWM taskbar preview thumbnail perfectly and restores with zero grey flash or lag.
      void window.gearmusicElectron?.minimize?.();
    },
    triggerClose: () => {
      if (get().phase !== "idle") return;

      if (process.env.NODE_ENV === "test") {
        void window.gearmusicElectron?.close?.();
        return;
      }

      set({ phase: "closing" });
      setTimeout(() => {
        void window.gearmusicElectron?.close?.();
      }, 120);
    },
    reset: () => set({ phase: "idle" }),
  }),
);

export function WindowAnimationContainer({
  children,
}: {
  children: ReactNode;
}) {
  const phase = useWindowAnimationStore((s) => s.phase);

  // Closing to the tray keeps the renderer alive. The close animation must be
  // reset while hidden, otherwise the restored window stays faded/scaled out.
  useEffect(() => {
    const reset = () => {
      if (useWindowAnimationStore.getState().phase !== "idle") {
        useWindowAnimationStore.getState().reset();
      }
    };
    const onVisibility = () => {
      if (!document.hidden) reset();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", reset);
    const offHidden = window.gearmusicElectron?.onWindowHidden?.(reset);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", reset);
      offHidden?.();
    };
  }, []);

  let transform = "none";
  let opacity = 1;
  let transition = "none";
  let transformOrigin = "50% 50%";

  if (phase === "closing") {
    transform = "scale(0.94) translateY(8px)";
    opacity = 0;
    transition =
      "transform 120ms cubic-bezier(0.16, 1, 0.3, 1), opacity 110ms cubic-bezier(0.16, 1, 0.3, 1)";
    transformOrigin = "50% 50%";
  }

  return (
    <div
      className="h-full w-full transform-gpu"
      style={{
        transform,
        opacity,
        transition,
        transformOrigin,
      }}
    >
      {children}
    </div>
  );
}

export default WindowAnimationContainer;
