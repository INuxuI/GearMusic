import { useId } from "react";
import { motion } from "framer-motion";
import { cn } from "@/shared/lib/utils";

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const pillId = useId();

  return (
    <div
      role={ariaLabel ? "group" : undefined}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-[2px] rounded-[9px] border border-border-alpha-14 bg-fill p-[2px] backdrop-blur-[18px]",
        disabled && "pointer-events-none cursor-not-allowed opacity-50",
      )}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            onClick={() => !disabled && onChange(opt.value)}
            aria-pressed={isActive}
            className={cn(
              "relative inline-flex h-[24px] cursor-pointer items-center whitespace-nowrap rounded-[7px] border-0 bg-transparent px-[10px] text-[11.5px] font-medium leading-none transition-colors",
              isActive
                ? "text-text-primary"
                : "text-text-tertiary hover:text-text-primary",
            )}
          >
            {isActive ? (
              <motion.span
                layoutId={pillId}
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
                className="absolute inset-0 rounded-[7px] bg-fill-strong shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]"
              />
            ) : null}
            <span className="relative">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
