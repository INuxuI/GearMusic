import type { ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getTranslationsForAllLocales } from "@/languages";
import { cn } from "@/shared/lib/utils";

const rowSurface = "rounded-[12px] px-[12px] transition-colors duration-150 hover:bg-fill";

export const SETTINGS_PANEL_CLASS =
  "rounded-[18px] border border-border-alpha-14 bg-bg-glass p-[7px] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset] backdrop-blur-[26px] backdrop-saturate-[1.35]";

export const SETTINGS_HERO_CLASS =
  "relative overflow-hidden rounded-panel border border-border-alpha-14 bg-bg-glass shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_22px_54px_rgba(0,0,0,0.4)] backdrop-blur-[26px] backdrop-saturate-[1.35]";

interface SearchableProps {
  title: string;
  description?: string;
  titleKey?: string;
  descKey?: string;
  searchQuery?: string;
}

function matchesSearch({
  title,
  description,
  titleKey,
  descKey,
  searchQuery,
}: SearchableProps) {
  const q = searchQuery?.toLowerCase().trim();
  if (!q) return true;
  const texts = [title, description ?? ""];
  if (titleKey) texts.push(...getTranslationsForAllLocales(titleKey));
  if (descKey) texts.push(...getTranslationsForAllLocales(descKey));
  return texts.some((text) => text.toLowerCase().includes(q));
}

function RowText({ title, description }: SearchableProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
      <span className="text-pretty text-[13px] font-medium leading-[18px] tracking-[-0.003em] text-text-primary">
        {title}
      </span>
      {description ? (
        <span
          data-mobile-setting-desc
          className="relative block max-w-[420px] text-pretty text-[11.5px] leading-[16px] text-text-tertiary"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={description}
              className="block"
              initial={{ y: 30, opacity: 0, filter: "blur(3px)" }}
              animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
              exit={{ y: -12, opacity: 0, filter: "blur(4px)" }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              {description}
            </motion.span>
          </AnimatePresence>
        </span>
      ) : null}
    </div>
  );
}

interface SettingRowProps extends SearchableProps {
  control?: ReactNode;
  icon?: ReactNode;
  explained?: boolean;
}

export function SettingRow({ control, icon, ...text }: SettingRowProps) {
  if (!matchesSearch(text)) return null;

  return (
    <div
      data-mobile-setting-row
      className={cn(
        rowSurface,
        "flex min-h-[48px] items-center justify-between gap-[14px] py-[9px]",
      )}
    >
      {icon ? (
        <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] border border-border-alpha-14 bg-fill text-text-secondary [&_svg]:h-[16px] [&_svg]:w-[16px]">
          {icon}
        </span>
      ) : null}
      <RowText {...text} />
      {control ? <div className="shrink-0">{control}</div> : null}
    </div>
  );
}

interface SettingBlockProps extends SearchableProps {
  children: ReactNode;
}

export function SettingBlock({ children, ...text }: SettingBlockProps) {
  if (!matchesSearch(text)) return null;

  return (
    <div
      className={cn(
        rowSurface,
        "flex flex-col gap-[12px] py-[10px] hover:bg-transparent",
      )}
    >
      <RowText {...text} />
      {children}
    </div>
  );
}

export function SettingSection({
  label,
  action,
  children,
}: {
  label?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      data-settings-section
      className="flex flex-col [&:has(>[data-settings-card]>div:empty)]:hidden"
    >
      {label ? (
        <div className="mb-[7px] flex h-[28px] shrink-0 items-center justify-between gap-[12px] px-[2px]">
          <h2 className="m-0 text-[17px] font-semibold leading-[22px] tracking-[-0.015em] text-text-primary">
            {label}
          </h2>
          {action ? (
            <div className="flex shrink-0 items-center">{action}</div>
          ) : null}
        </div>
      ) : null}
      <div data-settings-card className={SETTINGS_PANEL_CLASS}>
        <div className="flex flex-col">{children}</div>
      </div>
    </section>
  );
}

export { SegmentedControl } from "./SegmentedControl";
