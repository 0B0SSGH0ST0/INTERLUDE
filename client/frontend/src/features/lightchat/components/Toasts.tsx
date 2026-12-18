import { X } from "lucide-react";

import { cn } from "@/lib/utils";

import { useLightChat } from "../store";
import { IconButton } from "./ui";

const TONE = {
  info: "bg-primary",
  success: "bg-online",
  error: "bg-destructive",
} as const;

export function Toasts() {
  const { toasts, dismissToast } = useLightChat();
  return (
    <div
      className="pointer-events-none fixed right-4 top-4 z-[60] flex w-80 flex-col gap-2 overflow-hidden"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="lc-toast-in lc-glass pointer-events-auto flex items-start gap-3 rounded-lg p-3 shadow-lg"
          onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-toast-in")}
        >
          <span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", TONE[t.tone])} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t.title}</p>
            {t.body && <p className="mt-0.5 line-clamp-2 text-muted-foreground">{t.body}</p>}
          </div>
          <IconButton label="Chiudi notifica" className="h-6 w-6" onClick={() => dismissToast(t.id)}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
