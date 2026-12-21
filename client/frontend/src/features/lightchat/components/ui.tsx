import { Check } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { AVATAR_COLORS } from "../data";
import { initials } from "../logic";
import type { Status, User } from "../types";

export const btnPrimary =
  "lc-primary-button inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50";
export const btnGhost =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md px-4 font-medium text-foreground hover:bg-surface";
export const inputClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-foreground placeholder:text-muted-foreground";
export const labelClass = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Colore" className="flex gap-2">
      {AVATAR_COLORS.map((color, index) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={`Colore ${index + 1}`}
          onClick={() => onChange(color)}
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-full text-primary-foreground",
            value === color && "ring-2 ring-foreground ring-offset-2 ring-offset-popover",
          )}
          style={{ background: color }}
        >
          {value === color && <Check className="h-4 w-4" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

export function Tip({
  label,
  side = "top",
  children,
}: {
  label: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className="max-w-64">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  danger?: boolean;
}

/** Square icon-only button; `label` becomes its accessible name. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, active, danger, className, children, type = "button", ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
        active
          ? "lc-primary-button bg-primary text-primary-foreground hover:bg-primary-hover"
          : danger
            ? "bg-surface text-destructive hover:bg-surface"
            : "text-muted-foreground hover:bg-surface hover:text-foreground",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  ),
);
IconButton.displayName = "IconButton";

const STATUS_LABEL: Record<Status, string> = {
  online: "Online",
  idle: "Assente",
  dnd: "Non disturbare",
  invisible: "Invisibile",
};
const STATUS_CLASS: Record<Status, string> = {
  online: "bg-online",
  idle: "bg-idle",
  dnd: "bg-destructive",
  invisible: "bg-muted-foreground",
};

export function statusLabel(status: Status): string {
  return STATUS_LABEL[status];
}

export function Avatar({
  user,
  size = 32,
  speaking = false,
  showStatus = false,
}: {
  user: Pick<User, "name" | "color" | "status">;
  size?: number;
  speaking?: boolean;
  showStatus?: boolean;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-primary-foreground",
        speaking && "ring-2 ring-online ring-offset-2 ring-offset-panel",
      )}
      style={{ width: size, height: size, background: user.color, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials(user.name)}
      {showStatus && (
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-rail",
            STATUS_CLASS[user.status],
          )}
        />
      )}
    </span>
  );
}
