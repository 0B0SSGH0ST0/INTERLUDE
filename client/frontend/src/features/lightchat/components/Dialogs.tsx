import { Check, Hash, Mic, Monitor, AppWindow } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { AVATAR_COLORS, SHARE_SOURCES } from "../data";
import { shareQuality, slugifyChannel } from "../logic";
import { useLightChat } from "../store";
import type { ChannelKind, DialogName, Status } from "../types";
import { Avatar, btnGhost, btnPrimary, inputClass, labelClass, statusLabel } from "./ui";

function Modal({
  name,
  title,
  description,
  children,
}: {
  name: DialogName;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { dialog, setDialog } = useLightChat();
  return (
    <Dialog open={dialog === name} onOpenChange={(open) => !open && setDialog(null)}>
      <DialogContent className="bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Colore" className="flex gap-2">
      {AVATAR_COLORS.map((c, i) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={`Colore ${i + 1}`}
          onClick={() => onChange(c)}
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-full text-primary-foreground",
            value === c && "ring-2 ring-foreground ring-offset-2 ring-offset-popover",
          )}
          style={{ background: c }}
        >
          {value === c && <Check className="h-4 w-4" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

function CreateServerForm() {
  const { createServer, setDialog } = useLightChat();
  const [name, setName] = useState("");
  const [color, setColor] = useState(AVATAR_COLORS[1] ?? "#2d7d46");
  const valid = name.trim().length >= 2;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        createServer(name.trim(), color);
        setDialog(null);
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="server-name" className={labelClass}>
          Nome del server
        </label>
        <input
          id="server-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={32}
          placeholder="Es. Squadra del sabato"
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <p className={labelClass}>Colore dell'icona</p>
        <ColorPicker value={color} onChange={setColor} />
      </div>
      <DialogFooter>
        <button type="button" className={btnGhost} onClick={() => setDialog(null)}>
          Annulla
        </button>
        <button type="submit" className={btnPrimary} disabled={!valid}>
          Crea server
        </button>
      </DialogFooter>
    </form>
  );
}

function CreateChannelForm() {
  const { createChannel, setDialog } = useLightChat();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ChannelKind>("text");
  const slug = slugifyChannel(name);
  const kinds: { id: ChannelKind; label: string; hint: string; icon: ReactNode }[] = [
    { id: "text", label: "Testuale", hint: "Messaggi, reazioni e thread", icon: <Hash className="h-4 w-4" /> },
    { id: "voice", label: "Vocale", hint: "Voce e condivisione schermo", icon: <Mic className="h-4 w-4" /> },
  ];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!slug) return;
        createChannel(name, kind);
        setDialog(null);
      }}
    >
      <div role="radiogroup" aria-label="Tipo di canale" className="grid grid-cols-2 gap-2">
        {kinds.map((k) => (
          <button
            key={k.id}
            type="button"
            role="radio"
            aria-checked={kind === k.id}
            onClick={() => setKind(k.id)}
            className={cn(
              "rounded-md border p-3 text-left",
              kind === k.id ? "border-primary bg-primary/20" : "border-input hover:bg-surface",
            )}
          >
            <span className="flex items-center gap-2 font-medium">
              {k.icon}
              {k.label}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">{k.hint}</span>
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="channel-name" className={labelClass}>
          Nome del canale
        </label>
        <input
          id="channel-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={32}
          placeholder="Es. strategie"
          className={inputClass}
        />
        <p className="text-xs text-muted-foreground">
          {slug ? `Verrà creato come ${kind === "text" ? "#" : ""}${slug}` : "Lettere, numeri e trattini."}
        </p>
      </div>
      <DialogFooter>
        <button type="button" className={btnGhost} onClick={() => setDialog(null)}>
          Annulla
        </button>
        <button type="submit" className={btnPrimary} disabled={!slug}>
          Crea canale
        </button>
      </DialogFooter>
    </form>
  );
}

function InviteBody() {
  return (
    <p className="text-sm text-muted-foreground">
      Gli inviti tramite link non sono ancora disponibili. Per provare la chat locale, apri due client sullo stesso computer e seleziona il canale general.
    </p>
  );
}

function SettingsBody() {
  const { mode, setMode, setDialog } = useLightChat();
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className={labelClass}>Audio</p>
        <p className="text-sm text-muted-foreground">Il client usa il microfono e le casse predefiniti di Windows. Puoi cambiarli nelle impostazioni di sistema.</p>
      </div>
      <div className="space-y-2">
        <p className={labelClass}>Aspetto</p>
        <div className="flex gap-2">
          {(["ultra", "quality"] as const).map(value => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}
              className={mode === value ? btnPrimary : btnGhost}>
              {value === "ultra" ? "Ultra" : "Qualità"}
            </button>
          ))}
        </div>
      </div>
      <DialogFooter>
        <button type="button" className={btnPrimary} onClick={() => setDialog(null)}>Chiudi</button>
      </DialogFooter>
    </div>
  );
}

const STATUSES: Status[] = ["online", "idle", "dnd", "invisible"];

function ProfileForm() {
  const { me, setMe, setDialog, toast } = useLightChat();
  const [draft, setDraft] = useState(me);
  const valid = draft.name.trim().length >= 2;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        setMe({ ...draft, name: draft.name.trim(), statusText: draft.statusText.trim() });
        setDialog(null);
        toast("Profilo aggiornato", "", "success");
      }}
    >
      <div className="flex items-center gap-4">
        <Avatar user={draft} size={56} />
        <div className="space-y-1.5">
          <p className={labelClass}>Avatar</p>
          <ColorPicker value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="profile-name" className={labelClass}>
          Nome visualizzato
        </label>
        <input
          id="profile-name"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          maxLength={24}
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <p className={labelClass}>Stato</p>
        <div role="radiogroup" aria-label="Stato" className="grid grid-cols-2 gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={draft.status === s}
              onClick={() => setDraft({ ...draft, status: s })}
              className={cn(
                "flex h-9 items-center gap-2 rounded-md border px-3 text-left",
                draft.status === s ? "border-primary bg-primary/20" : "border-input hover:bg-surface",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2.5 w-2.5 rounded-full",
                  s === "online" && "bg-online",
                  s === "idle" && "bg-idle",
                  s === "dnd" && "bg-destructive",
                  s === "invisible" && "bg-muted-foreground",
                )}
              />
              {statusLabel(s)}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="profile-status" className={labelClass}>
          Messaggio di stato
        </label>
        <input
          id="profile-status"
          value={draft.statusText}
          onChange={(e) => setDraft({ ...draft, statusText: e.target.value })}
          maxLength={40}
          placeholder="Es. In partita fino alle 23"
          className={inputClass}
        />
      </div>
      <DialogFooter>
        <button type="button" className={btnGhost} onClick={() => setDialog(null)}>
          Annulla
        </button>
        <button type="submit" className={btnPrimary} disabled={!valid}>
          Salva
        </button>
      </DialogFooter>
    </form>
  );
}

function ShareBody() {
  const { share, setShare, voiceChannelId, mode, game, settings, patchSettings, setDialog, toast } =
    useLightChat();
  const [kind, setKind] = useState<"screen" | "window">(share?.kind ?? "screen");
  const [source, setSource] = useState(share?.label ?? SHARE_SOURCES.screen[0] ?? "");
  const quality = shareQuality(mode, game);
  const sources = SHARE_SOURCES[kind];

  if (share) {
    return (
      <div className="space-y-4">
        <div className="flex aspect-video items-center justify-center rounded-md border border-input bg-background text-center text-muted-foreground">
          <div>
            <Monitor className="mx-auto h-8 w-8" aria-hidden="true" />
            <p className="mt-2 font-medium text-foreground">{share.label}</p>
            <p className="text-xs">
              Anteprima simulata · fino a {quality}
              {share.audio ? " · con audio di sistema" : ""}
            </p>
          </div>
        </div>
        <DialogFooter>
          <button type="button" className={btnGhost} onClick={() => setDialog(null)}>
            Chiudi
          </button>
          <button
            type="button"
            className="inline-flex h-9 items-center justify-center rounded-md bg-destructive px-4 font-medium text-destructive-foreground"
            onClick={() => {
              setShare(null);
              setDialog(null);
              toast("Condivisione interrotta");
            }}
          >
            Interrompi condivisione
          </button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Cosa condividere" className="grid grid-cols-2 gap-2">
        {(["screen", "window"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => {
              setKind(k);
              setSource(SHARE_SOURCES[k][0] ?? "");
            }}
            className={cn(
              "flex h-9 items-center justify-center gap-2 rounded-md border font-medium",
              kind === k ? "border-primary bg-primary/20" : "border-input hover:bg-surface",
            )}
          >
            {k === "screen" ? <Monitor className="h-4 w-4" /> : <AppWindow className="h-4 w-4" />}
            {k === "screen" ? "Schermo" : "Finestra"}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Sorgente" className="grid grid-cols-2 gap-2">
        {sources.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={source === s}
            onClick={() => setSource(s)}
            className={cn(
              "rounded-md border p-2 text-left",
              source === s ? "border-primary bg-primary/20" : "border-input hover:bg-surface",
            )}
          >
            <span className="flex aspect-video items-center justify-center rounded bg-background text-muted-foreground">
              {kind === "screen" ? <Monitor className="h-6 w-6" /> : <AppWindow className="h-6 w-6" />}
            </span>
            <span className="mt-1.5 block truncate text-xs">{s}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="share-audio">Includi l'audio di sistema</label>
        <Switch
          id="share-audio"
          checked={settings.systemAudio}
          onCheckedChange={(systemAudio) => patchSettings({ systemAudio })}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Qualità massima adesso: <span className="font-semibold text-foreground">{quality}</span>
        {game ? " (ridotta: gioco in primo piano)" : mode === "ultra" ? " (modalità Ultra)" : " (modalità Qualità)"}
      </p>
      {!voiceChannelId && (
        <p role="alert" className="rounded-md border border-input bg-background p-2 text-xs">
          Per condividere devi prima entrare in un canale vocale.
        </p>
      )}
      <DialogFooter>
        <button type="button" className={btnGhost} onClick={() => setDialog(null)}>
          Annulla
        </button>
        <button
          type="button"
          className={btnPrimary}
          disabled={!voiceChannelId || !source}
          onClick={() => {
            setShare({ kind, label: source, audio: settings.systemAudio });
            setDialog(null);
            toast("Condivisione avviata", `${source} · fino a ${quality}`, "success");
          }}
        >
          Condividi
        </button>
      </DialogFooter>
    </div>
  );
}

export function Dialogs() {
  const { server } = useLightChat();
  return (
    <>
      <Modal name="createServer" title="Crea un server" description="Uno spazio tuo, con canali testuali e vocali.">
        <CreateServerForm />
      </Modal>
      <Modal
        name="createChannel"
        title="Crea un canale"
        description={`Il canale verrà aggiunto a ${server?.name ?? "questo server"}.`}
      >
        <CreateChannelForm />
      </Modal>
      <Modal
        name="invite"
        title={`Invita in ${server?.name ?? "questo server"}`}
        description="Informazioni per collegare un altro client."
      >
        <InviteBody />
      </Modal>
      <Modal name="profile" title="Il tuo profilo" description="Nome, avatar e stato visibili agli altri.">
        <ProfileForm />
      </Modal>
      <Modal name="settings" title="Impostazioni" description="Impostazioni del client desktop.">
        <SettingsBody />
      </Modal>
      <Modal name="share" title="Condividi schermo" description="Scegli uno schermo intero o una singola finestra.">
        <ShareBody />
      </Modal>
    </>
  );
}
