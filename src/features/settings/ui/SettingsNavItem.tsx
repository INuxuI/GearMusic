import type { ComponentType, ReactNode } from "react";
import { motion } from "framer-motion";
import { cn } from "@/shared/lib/utils";

export interface SettingsNavIconProps {
  size?: number;
  weight?: "Bold";
  className?: string;
}

const itemClass =
  "group relative flex h-[34px] w-full cursor-pointer items-center gap-[10px] rounded-[10px] border-0 bg-transparent px-[10px] text-left text-[12.5px] font-medium leading-none transition-colors";

export function NavItem({
  itemId,
  icon: Icon,
  label,
  active = false,
  onClick,
  role,
}: {
  itemId?: string;
  icon: ComponentType<SettingsNavIconProps>;
  label: ReactNode;
  active?: boolean;
  onClick: () => void;
  role?: "tab";
}) {
  return (
    <button
      type="button"
      role={role}
      aria-selected={role ? active : undefined}
      data-settings-nav-item={itemId}
      onClick={onClick}
      className={cn(
        itemClass,
        active
          ? "text-text-primary"
          : "text-text-secondary hover:bg-fill hover:text-text-primary",
      )}
    >
      {active ? (
        <motion.span
          layoutId="settings-nav-active"
          transition={{ type: "spring", stiffness: 520, damping: 40 }}
          className="absolute inset-0 rounded-[10px] border border-border-alpha-14 bg-fill-strong shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]"
        />
      ) : null}
      <Icon
        size={16}
        weight="Bold"
        className={cn(
          "relative shrink-0 transition-colors",
          active
            ? "text-text-primary"
            : "text-text-tertiary group-hover:text-text-secondary",
        )}
      />
      <span className="relative truncate">{label}</span>
    </button>
  );
}

export function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 px-[10px] pb-[5px] text-[10.5px] font-semibold uppercase leading-[14px] tracking-[0.09em] text-text-tertiary">
      {children}
    </p>
  );
}
