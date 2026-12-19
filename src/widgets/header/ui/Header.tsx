import { forwardRef, memo } from "react";
import { motion } from "framer-motion";
import { Search3Line } from "@mingcute/react";
import WindowControls, {
  WINDOW_CONTROLS_LAYOUT_ID,
  WINDOW_CONTROLS_MORPH,
} from "@/features/navigation/ui/WindowControls";
import { useTranslation } from "@/languages";
import { isMacPlatform } from "@/features/shortcuts";
import { cn } from "@/shared/lib";

export const SEARCH_PILL_LAYOUT_ID = "search-pill";
export const SEARCH_PILL_MORPH = {
  duration: 0.26,
  ease: [0.22, 1, 0.36, 1],
} as const;

export interface HeaderProps {
  searchOpen?: boolean;
  onSearchToggle?: () => void;
  /** Dashboard layout: search pill on the left of the top bar. */
  showSearch?: boolean;
  className?: string;
}

export const Header = forwardRef<HTMLElement, HeaderProps>(function Header(
  { searchOpen = false, onSearchToggle, showSearch = true, className },
  ref,
) {
  const { t } = useTranslation();
  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");
  const shortcutLabel = isMacPlatform() ? "⌘K" : "Ctrl K";

  const windowControls = (
    <div className="pointer-events-auto mr-[6px] flex shrink-0 items-center justify-end gap-[8px]">
      <motion.div
        layoutId={WINDOW_CONTROLS_LAYOUT_ID}
        transition={WINDOW_CONTROLS_MORPH}
        data-no-window-drag
        data-no-tooltip="true"
        className="h-[38px] flex items-center gap-[2px] px-[4px] rounded-[10px] shrink-0 bg-bg-glass backdrop-blur-[20px]"
      >
        <WindowControls bare />
      </motion.div>
    </div>
  );

  return (
    <header
      ref={ref}
      data-window-drag
      className={cn(
        "relative z-[45] grid h-[50px] w-full shrink-0 select-none items-center",
        showSearch ? "grid-cols-[1fr_auto_1fr]" : "grid-cols-[1fr_auto]",
        className,
      )}
    >
      <div aria-hidden="true" className="col-start-1 h-full min-w-0" />
      {showSearch && !isMobile && !searchOpen && (
        <motion.button
          type="button"
          layoutId={SEARCH_PILL_LAYOUT_ID}
          transition={SEARCH_PILL_MORPH}
          aria-label={t("common.search")}
          aria-expanded={searchOpen}
          onClick={onSearchToggle}
          className="col-start-2 pointer-events-auto flex h-[36px] w-[360px] max-w-[40vw] shrink-0 cursor-pointer select-none items-center gap-[9px] rounded-[11px] border border-border-alpha-14 bg-fill pl-[12px] pr-[10px] text-text-tertiary transition-colors duration-150 hover:border-border-alpha-33 hover:bg-fill-hover"
        >
          <Search3Line size={16} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left text-[13px] font-normal text-text-tertiary">
            {t("common.search_placeholder")}
          </span>
          <kbd className="inline-flex h-[20px] shrink-0 items-center rounded-[6px] border border-border-alpha-14 bg-fill px-[6px] text-[10.5px] font-medium tracking-[0.02em] text-text-tertiary">
            {shortcutLabel}
          </kbd>
        </motion.button>
      )}
      <div
        className={cn(
          "flex min-w-0 items-center justify-end",
          showSearch ? "col-start-3" : "col-start-2",
        )}
      >
        {windowControls}
      </div>
    </header>
  );
});

export default memo(Header);
