import { Bell, BellOff, MessageCircle, Mic, Plus, UserPlus } from "lucide-react";
import { useState } from "react";

import { useLightChat } from "../store";
import type { Channel } from "../types";
import { ColorPicker } from "./Dialogs";
import { btnGhost, btnPrimary, inputClass, labelClass } from "./ui";

function ChannelRow({ channel }: { channel: Channel }) {
  const { selectChannel, renameChannel, toggleChannelMuted, voiceChannelId } = useLightChat();
  const [name, setName] = useState(channel.name);
  const [saving, setSaving] = useState(false);
  const Icon = channel.kind === "text" ? MessageCircle : Mic;
  return (
    <li className="space-y-2 rounded-lg border border-glass bg-panel p-3">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:underline"
          onClick={() => selectChannel(channel.id)}>
          {channel.name}
        </button>
        <button type="button" className={btnGhost} onClick={() => toggleChannelMuted(channel.id)}
          aria-pressed={channel.muted} aria-label={`Silenzia notifiche di ${channel.name}`}>
          {channel.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
        </button>
        <button type="button" className={btnGhost} onClick={() => selectChannel(channel.id)}>
          {channel.kind === "text" ? "Apri" : voiceChannelId === channel.id ? "Connesso" : "Entra"}
        </button>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Modifica canale</summary>
        <form className="mt-2 flex gap-2" onSubmit={(event) => {
          event.preventDefault();
          setSaving(true);
          void renameChannel(channel.id, name).finally(() => setSaving(false));
        }}>
          <input aria-label={`Nome di ${channel.name}`} className={inputClass} value={name}
            maxLength={32} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className={btnPrimary} disabled={saving || !name.trim()}>Salva</button>
        </form>
      </details>
    </li>
  );
}

/** Pagina del server selezionato con accesso ai canali e alle impostazioni condivise. */
export function ServerOverview() {
  const { server } = useLightChat();
  return server ? <ServerOverviewContent key={server.id} /> : null;
}

function ServerOverviewContent() {
  const { server, setDialog, updateServer, toggleServerMuted, connected } = useLightChat();
  const [name, setName] = useState(server?.name ?? "");
  const [color, setColor] = useState(server?.color ?? "#B7A1F3");
  const [saving, setSaving] = useState(false);
  if (!server) return null;
  return (
    <section aria-label={`Pagina di ${server.name}`} className="lc-overview relative z-10 min-w-0 flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex flex-wrap items-center gap-4">
          <div className="h-12 w-12 shrink-0 rounded-xl" style={{ backgroundColor: server.color }} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className={labelClass}>COMMUNITY</p>
            <h1 className="break-words text-2xl font-semibold">{server.name}</h1>
          </div>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {connected ? "Chat connessa" : "Chat non connessa"}
          </span>
        </header>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => setDialog("createChannel")}>
            <Plus className="h-4 w-4" /> Crea canale
          </button>
          <button type="button" className={btnGhost} onClick={() => setDialog("invite")}>
            <UserPlus className="h-4 w-4" /> Invita
          </button>
          <button type="button" className={btnGhost} aria-pressed={server.muted}
            onClick={() => toggleServerMuted(server.id)}>
            {server.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            {server.muted ? "Notifiche silenziate" : "Silenzia notifiche"}
          </button>
        </div>
        <details className="rounded-lg border border-glass bg-panel p-4">
          <summary className="cursor-pointer font-semibold">Impostazioni del server</summary>
          <form className="mt-4 space-y-3" onSubmit={(event) => {
            event.preventDefault();
            setSaving(true);
            void updateServer(name, color).finally(() => setSaving(false));
          }}>
            <label htmlFor="edit-server-name" className={labelClass}>Nome del server</label>
            <input id="edit-server-name" className={inputClass} value={name}
              onChange={(event) => setName(event.target.value)} maxLength={32} />
            <p className={labelClass}>Colore</p>
            <ColorPicker value={color} onChange={setColor} />
            <button type="submit" className={btnPrimary} disabled={saving || name.trim().length < 2}>
              Salva modifiche
            </button>
          </form>
        </details>
        {(["text", "voice"] as const).map((kind) => {
          const channels = server.channels.filter((channel) => channel.kind === kind);
          return (
            <section key={kind} className="space-y-2">
              <h2 className="lc-overview-heading text-lg font-semibold">{kind === "text" ? "Conversazioni" : "Stanze voce"}</h2>
              {channels.length ? (
                <ul className="space-y-2">{channels.map((channel) => <ChannelRow key={channel.id} channel={channel} />)}</ul>
              ) : <p className="text-sm text-muted-foreground">Nessun canale presente.</p>}
            </section>
          );
        })}
      </div>
    </section>
  );
}
