import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { initials } from "../logic";
import { useLightChat } from "../store";
import { Tip } from "./ui";

export function ServerRail() {
  const { servers, serverId, selectServer, setDialog } = useLightChat();
  return (
    <nav
      aria-label="Server"
      className="flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto bg-rail py-3"
    >
      {servers.map((s) => {
        const active = s.id === serverId;
        const unread = s.channels.reduce((n, c) => n + c.unread, 0);
        return (
          <div key={s.id} className="relative flex w-full justify-center">
            <span
              aria-hidden="true"
              className={cn(
                "absolute left-0 top-1/2 w-1 -translate-y-1/2 rounded-r bg-foreground",
                active ? "h-8" : unread > 0 ? "h-2" : "h-0",
              )}
            />
            <Tip label={s.name} side="right">
              <button
                type="button"
                aria-label={`${s.name}${unread > 0 ? `, ${unread} messaggi non letti` : ""}`}
                aria-current={active ? "true" : undefined}
                onClick={() => selectServer(s.id)}
                className={cn(
                  "lc-server-icon relative flex h-12 w-12 items-center justify-center font-semibold text-primary-foreground",
                  active ? "rounded-2xl" : "rounded-full",
                )}
                style={{ background: s.color }}
              >
                {initials(s.name)}
                {unread > 0 && !active && (
                  <span className="absolute -bottom-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-rail bg-destructive px-1 text-[11px] font-bold text-destructive-foreground">
                    {unread}
                  </span>
                )}
              </button>
            </Tip>
          </div>
        );
      })}
      <div className="h-px w-8 bg-surface" aria-hidden="true" />
      <Tip label="Crea un server" side="right">
        <button
          type="button"
          aria-label="Crea un server"
          onClick={() => setDialog("createServer")}
          className="lc-server-icon flex h-12 w-12 items-center justify-center rounded-full bg-surface text-online"
        >
          <Plus className="h-5 w-5" />
        </button>
      </Tip>
    </nav>
  );
}
