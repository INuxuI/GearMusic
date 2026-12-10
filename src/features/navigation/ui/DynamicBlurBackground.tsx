import { memo, useState } from "react";
import { useWindowFocus } from "@/shared/hooks";
import PageCoverBackdrop from "./PageCoverBackdrop";
import { useActiveBackgroundCover } from "../hooks/useActiveBackgroundCover";

export interface DynamicBlurBackgroundProps {
  isDark?: boolean;
}

interface ShownCover {
  src: string | null;
  crossOrigin?: "anonymous";
}

export function DynamicBlurBackground({
  isDark = true,
}: DynamicBlurBackgroundProps) {
  const { cover, pageBackdropOptions } = useActiveBackgroundCover();
  const windowFocused = useWindowFocus();
  const [shown, setShown] = useState<ShownCover | null>(() =>
    cover.kind === "ready"
      ? { src: cover.src, crossOrigin: cover.crossOrigin }
      : null,
  );

  // While another window owns focus (typically a game), keep the current
  // backdrop untouched. A new cover would otherwise re-rasterise two
  // full-screen 56px blurs and run the colour sampler at every track change.
  // Focus restores the live layer with the latest cover in one update.
  if (windowFocused) {
    if (cover.kind === "ready") {
      if (shown?.src !== cover.src || shown.crossOrigin !== cover.crossOrigin) {
        setShown({ src: cover.src, crossOrigin: cover.crossOrigin });
      }
    } else if (cover.kind === "none" && shown && shown.src !== null) {
      setShown({ src: null });
    }
  }

  if (!shown) return null;

  return (
    <PageCoverBackdrop
      coverSrc={shown.src}
      coverCrossOrigin={shown.crossOrigin}
      isDark={isDark}
      blur={pageBackdropOptions?.blur}
      dim={pageBackdropOptions?.dim}
    />
  );
}

export default memo(DynamicBlurBackground);
