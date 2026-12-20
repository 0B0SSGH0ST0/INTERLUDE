import { Check, ChevronDown, MessageCirclePlus, Plus } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { initials } from "../logic";
import { useLightChat } from "../store";

export function ServerRail() {
  const { servers, server, selectServer, setDialog } = useLightChat();
  const unread = (id: string) =>
    servers.find((item) => item.id === id)?.channels.reduce((count, channel) => count + channel.unread, 0) ?? 0;

  return (
    <div className="lc-space-picker">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="lc-space-select" aria-label="Seleziona spazio">
            <span className="lc-space-badge" style={{ backgroundColor: server?.color ?? "#B7A1F3" }}>
              {server ? initials(server.name) : "LC"}
            </span>
            <span className="lc-space-select-copy">
              <small>STAI ESPLORANDO</small>
              <strong>{server?.name ?? "Nessuno"}</strong>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel>Le tue community</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setDialog("directMessage")} className="gap-3 py-2">
            <span className="lc-menu-space-icon bg-primary/20 text-primary"><MessageCirclePlus className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">Nuova chat privata</span>
              <small className="block text-xs text-muted-foreground">Una conversazione solo per due</small>
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {servers.map((item) => {
            const count = unread(item.id);
            const active = item.id === server?.id;
            return (
              <DropdownMenuItem key={item.id} onSelect={() => selectServer(item.id)} className="gap-3 py-2">
                <span className="lc-menu-space-icon" style={{ backgroundColor: item.color }}>
                  {initials(item.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{item.name}</span>
                  <small className="block text-xs text-muted-foreground">
                    {item.channels.length} {item.channels.length === 1 ? "canale" : "canali"}
                    {count > 0 ? ` · ${count} non letti` : ""}
                  </small>
                </span>
                {active && <Check className="h-4 w-4 shrink-0 text-accent-text" aria-hidden="true" />}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog("createServer")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Aggiungi una community
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
