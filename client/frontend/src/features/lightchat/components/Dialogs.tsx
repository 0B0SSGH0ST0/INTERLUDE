import { AppWindow, Check, MessageCircle, Mic, Monitor } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { AVATAR_COLORS } from "../data";
import { normalizeServerUrl, normalizeShareFps, shareQuality, slugifyChannel } from "../logic";
import { inviteToLink, useLightChat } from "../store";
import type { ChannelKind, DialogName, SettingsTab, ShareSourceInfo, Status } from "../types";
import { Avatar, btnGhost, btnPrimary, inputClass, labelClass, statusLabel } from "./ui";

type Desktop = { core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> } };
const desktop = () => (window as unknown as { __TAURI__?: Desktop }).__TAURI__;
const invokeDesktop = <T,>(command: string, args?: Record<string, unknown>): Promise<T> => {
  const api = desktop();
  return api ? api.core.invoke<T>(command, args) : Promise.reject(new Error("Desktop non disponibile"));
};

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
      <DialogContent
        className={cn(
          "max-h-[90vh] overflow-y-auto bg-popover",
          name === "settings" ? "w-[min(900px,calc(100vw-2rem))] sm:max-w-3xl" : "sm:max-w-md",
        )}
      >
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
  const [color, setColor] = useState(AVATAR_COLORS[1] ?? "#9275DE");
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
    { id: "text", label: "Conversazione", hint: "Messaggi, reazioni e thread", icon: <MessageCircle className="h-4 w-4" /> },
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
        {slug ? `Nome breve: ${slug}` : "Lettere, numeri e trattini."}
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
  const { channel, createInvite, acceptInvite, invites, toast, setDialog } = useLightChat();
  const [link, setLink] = useState("");
  const [input, setInput] = useState("");
  const copy = () => {
    if (!link) return;
    void navigator.clipboard?.writeText(link).then(
      () => toast("Link copiato", "Condividilo con chi vuoi invitare.", "success"),
      () => toast("Copia non riuscita", "Seleziona e copia il testo manualmente.", "error"),
    );
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Il link contiene server, canale e nome della room LiveKit. Funziona tra client connessi allo stesso server.
      </p>
      <div className="space-y-1.5">
        <p className={labelClass}>Link di invito per {channel?.name ?? "canale"}</p>
        <div className="flex gap-2">
          <input
            readOnly
            aria-label="Link di invito"
            value={link}
            placeholder="Genera un link"
            className={inputClass}
          />
          <button type="button" className={btnGhost} onClick={() => setLink(createInvite())}>
            Genera
          </button>
          <button type="button" className={btnPrimary} disabled={!link} onClick={copy}>
            Copia
          </button>
        </div>
      </div>
      <div className="space-y-1.5">
        <p className={labelClass}>Accetta un invito</p>
        <div className="flex gap-2">
          <input
            aria-label="Incolla link di invito"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="interlude://invite/…"
            className={inputClass}
          />
          <button
            type="button"
            className={btnPrimary}
            disabled={!input.trim()}
            onClick={() => {
              acceptInvite(input);
              setInput("");
              setDialog(null);
            }}
          >
            Entra
          </button>
        </div>
      </div>
      {invites.length > 0 && (
        <div className="space-y-1.5">
          <p className={labelClass}>Inviti ricevuti</p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-sm">
            {invites.map((invite) => (
              <li key={invite.room} className="flex items-center justify-between gap-2 rounded-md border border-input px-2 py-1">
                <span className="min-w-0 truncate">
                  {invite.serverName} / {invite.channelName}
                </span>
                <button
                  type="button"
                  className="shrink-0 text-accent-text hover:underline"
                  onClick={() => {
                    acceptInvite(inviteToLink(invite));
                    setDialog(null);
                  }}
                >
                  Entra
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!channel && (
        <p role="alert" className="rounded-md border border-input bg-background p-2 text-xs">
          Seleziona un canale testuale per generare un invito.
        </p>
      )}
    </div>
  );
}

function DirectMessageBody() {
  const { createDirectConversation, acceptDirectConversation, settings, openSettings, toast, setDialog, desktopAvailable } = useLightChat();
  const [peerName, setPeerName] = useState("");
  const [invite, setInvite] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const configured = Boolean(settings.apiUrl.trim() && settings.accessCode.trim());
  const canUseDirectChat = configured && desktopAvailable;

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      setInviteCode(await createDirectConversation(peerName));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    setBusy(true);
    setError("");
    try {
      await acceptDirectConversation(invite);
      toast("Chat privata pronta", "Solo tu e il tuo amico potete accedervi.", "success");
      setDialog(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const copyInvite = () => {
    if (!inviteCode) return;
    if (!navigator.clipboard?.writeText) {
      toast("Copia non disponibile", "Seleziona e copia il link manualmente.", "error");
      return;
    }
    void navigator.clipboard.writeText(inviteCode).then(
      () => toast("Invito copiato", "Incollalo al tuo amico.", "success"),
      () => toast("Copia non riuscita", "Seleziona e copia il link manualmente.", "error"),
    );
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Crea una conversazione riservata a due persone. L&apos;invito si usa una sola volta; il server rifiuta il terzo partecipante.
      </p>
      {!desktopAvailable && (
        <p role="status" className="rounded-md border border-border bg-surface p-3 text-sm">
          Le chat private richiedono l&apos;app INTERLUDE per Windows; l&apos;anteprima nel browser non può collegarsi al server.
        </p>
      )}
      {desktopAvailable && !configured && (
        <div className="rounded-md border border-border bg-surface p-3 text-sm">
          <p>Per collegare due PC devi prima configurare l&apos;API online.</p>
          <button type="button" className="mt-2 font-medium text-primary underline" onClick={() => openSettings("connection")}>
            Apri impostazioni di connessione
          </button>
        </div>
      )}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Nuova chat</h3>
        <label htmlFor="direct-friend-name" className={labelClass}>Nome visualizzato del tuo amico</label>
        <div className="flex gap-2">
          <input
            id="direct-friend-name"
            value={peerName}
            onChange={(event) => setPeerName(event.target.value)}
            maxLength={64}
            placeholder="Es. Luca"
            className={inputClass}
          />
          <button type="button" className={btnPrimary} disabled={!canUseDirectChat || busy || !peerName.trim()} onClick={() => void create()}>
            Crea invito
          </button>
        </div>
        {inviteCode && (
          <div className="space-y-2 rounded-md border border-border bg-surface p-3">
            <p className="text-xs text-muted-foreground">Manda questo invito solo al tuo amico. Una volta accettato, nessun altro potrà usarlo.</p>
            <textarea readOnly value={inviteCode} aria-label="Invito per la chat privata" className={`${inputClass} min-h-16 resize-y`} />
            <button
              type="button"
              className={btnGhost}
              onClick={copyInvite}
            >
              Copia invito
            </button>
          </div>
        )}
      </div>
      <div className="space-y-2 border-t border-border pt-4">
        <h3 className="text-sm font-semibold">Accetta un invito</h3>
        <label htmlFor="direct-invite" className={labelClass}>Link ricevuto</label>
        <textarea
          id="direct-invite"
          value={invite}
          onChange={(event) => setInvite(event.target.value)}
          placeholder="interlude://dm/..."
          className={`${inputClass} min-h-16 resize-y`}
        />
        <button type="button" className={btnPrimary} disabled={!canUseDirectChat || busy || !invite.trim()} onClick={() => void accept()}>
          Entra nella chat
        </button>
      </div>
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">{error}</p>}
      {busy && <p role="status" className="text-xs text-muted-foreground">Collegamento in corso…</p>}
    </div>
  );
}

function SettingsBody() {
  const { mode, setMode, game, toggleGame, setDialog, settings, patchSettings, resetSettings, devices, inputLevel, voiceChannelId, settingsTab, setSettingsTab } =
    useLightChat();
  const [serverUrlDraft, setServerUrlDraft] = useState(settings.serverUrl);
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => setServerUrlDraft(settings.serverUrl), [settings.serverUrl]);
  const [apiUrlDraft, setApiUrlDraft] = useState(settings.apiUrl);
  const [accessCodeDraft, setAccessCodeDraft] = useState(settings.accessCode);
  useEffect(() => {
    setApiUrlDraft(settings.apiUrl);
    setAccessCodeDraft(settings.accessCode);
  }, [settings.apiUrl, settings.accessCode]);
  const normalizedServerUrl = normalizeServerUrl(serverUrlDraft);
  const normalizedApiUrl = (() => {
    const value = apiUrlDraft.trim().replace(/\/+$/, "");
    if (!value) return "";
    try {
      const parsed = new URL(value);
      const localHttp = parsed.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
      return (parsed.protocol === "https:" || localHttp) && !parsed.search && !parsed.hash ? value : null;
    } catch {
      return null;
    }
  })();
  const inputs = devices.filter((d) => d.kind === "input");
  const outputs = devices.filter((d) => d.kind === "output");
  const tabs: { id: SettingsTab; label: string }[] = [
    { id: "general", label: "Generali" },
    { id: "appearance", label: "Aspetto e colori" },
    { id: "connection", label: "Connessione" },
    { id: "audio", label: "Audio" },
    { id: "video", label: "Condivisione schermo" },
    { id: "mode", label: "Prestazioni" },
    { id: "notifications", label: "Notifiche" },
  ];
  return (
    <div className="space-y-4 sm:grid sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start sm:gap-6 sm:space-y-0">
      <nav aria-label="Categorie delle impostazioni" className="flex flex-wrap gap-1 sm:flex-col">
        {tabs.map((tab) => (
          <button key={tab.id} type="button" aria-pressed={settingsTab === tab.id}
            className={`${settingsTab === tab.id ? btnPrimary : btnGhost} justify-start sm:w-full`}
            onClick={() => setSettingsTab(tab.id)}>
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="min-w-0 space-y-4">
      {settingsTab === "general" && (
        <div className="space-y-4">
          <section className="space-y-2 rounded-lg border border-input p-4">
            <h3 className="font-semibold">Scorciatoie da tastiera</h3>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Apri la ricerca</span><kbd className="rounded border border-input px-2 py-1">Ctrl F</kbd>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Push-to-talk</span><kbd className="rounded border border-input px-2 py-1">{settings.pttKey}</kbd>
            </div>
            <p className="text-xs text-muted-foreground">Il tasto PTT si modifica nella sezione Audio e funziona fuori dai campi di testo.</p>
          </section>
          <section className="space-y-2 rounded-lg border border-input p-4">
            <h3 className="font-semibold">Preferenze locali</h3>
            <p className="text-sm text-muted-foreground">Le impostazioni e l’aspetto vengono salvati su questo dispositivo. Il ripristino non elimina server, messaggi o profilo.</p>
            <button type="button" className={btnGhost} disabled={!!voiceChannelId}
              onClick={() => setConfirmReset(true)}>Ripristina impostazioni predefinite</button>
            {confirmReset && (
              <div className="space-y-2 rounded-md border border-destructive/40 p-3" role="group" aria-label="Conferma ripristino">
                <p className="text-sm">La connessione tornerà alla modalità locale e il client si riconnetterà. I dati personali e i messaggi non verranno cancellati.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnGhost} onClick={() => setConfirmReset(false)}>Annulla</button>
                  <button type="button" className={btnPrimary} onClick={() => {
                    resetSettings();
                    setConfirmReset(false);
                  }}>Conferma ripristino</button>
                </div>
              </div>
            )}
            {voiceChannelId && <p className="text-xs text-muted-foreground">Esci dalla chiamata per ripristinare anche le impostazioni di connessione.</p>}
          </section>
          <section className="rounded-lg border border-input p-4">
            <h3 className="font-semibold">Informazioni su INTERLUDE</h3>
            <p className="mt-1 text-sm text-muted-foreground">INTERLUDE Desktop · versione 0.1.0</p>
            <p className="text-xs text-muted-foreground">Client Tauri, interfaccia React e servizi vocali LiveKit.</p>
          </section>
        </div>
      )}
      {settingsTab === "appearance" && (
        <div className="space-y-4">
          <section className="space-y-2">
            <h3 className={labelClass}>Tema</h3>
            <div className="flex gap-2">
              {([{ id: "dark", label: "Scuro" }, { id: "light", label: "Chiaro" }] as const).map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={settings.theme === id}
                  className={settings.theme === id ? btnPrimary : btnGhost}
                  onClick={() => patchSettings({ theme: id })}>{label}</button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Il tema si applica subito e resta salvato su questo dispositivo.</p>
          </section>
          <section className="space-y-2">
            <label htmlFor="settings-accent-color" className={labelClass}>Colore principale</label>
            <div className="flex items-center gap-3">
              <input id="settings-accent-color" type="color" value={settings.accentColor}
                className="h-10 w-14 cursor-pointer rounded-md border border-input bg-background p-1"
                onChange={(event) => patchSettings({ accentColor: event.target.value })} />
              <span className="font-mono text-sm uppercase">{settings.accentColor}</span>
              <button type="button" className={btnGhost} onClick={() => patchSettings({ accentColor: "#B7A1F3" })}>
                Ripristina colore
              </button>
            </div>
            <p className="text-xs text-muted-foreground">Personalizza pulsanti, selezioni e indicatori. Modifica applicata immediatamente.</p>
          </section>
        </div>
      )}
      {settingsTab === "connection" && (
        <div className="space-y-3">
          <div className="space-y-2 rounded-md border border-input p-3">
            <p className={labelClass}>Archivio online INTERLUDE</p>
            <label htmlFor="settings-api-url" className="text-sm text-muted-foreground">Indirizzo API HTTPS</label>
            <input
              id="settings-api-url"
              className={inputClass}
              value={apiUrlDraft}
              placeholder="https://chat.example.com"
              aria-invalid={normalizedApiUrl === null}
              onChange={(event) => setApiUrlDraft(event.target.value)}
            />
            <label htmlFor="settings-access-code" className="text-sm text-muted-foreground">Codice di accesso condiviso</label>
            <input
              id="settings-access-code"
              type="password"
              autoComplete="new-password"
              className={inputClass}
              value={accessCodeDraft}
              onChange={(event) => setAccessCodeDraft(event.target.value)}
            />
            {normalizedApiUrl === null && <p role="alert" className="text-sm text-destructive">Usa HTTPS; HTTP è ammesso solo per localhost.</p>}
            {(Boolean(apiUrlDraft.trim()) !== Boolean(accessCodeDraft.trim())) &&
              <p role="alert" className="text-sm text-destructive">Inserisci sia l'indirizzo API sia il codice.</p>}
            <p className="text-xs text-muted-foreground">
              Se entrambi i campi restano vuoti, la chat usa la modalità locale. Il codice deve essere fornito dall'amministratore del server.
            </p>
            <button
              type="button"
              className={btnPrimary}
              disabled={
                normalizedApiUrl === null ||
                Boolean(apiUrlDraft.trim()) !== Boolean(accessCodeDraft.trim()) ||
                (apiUrlDraft.trim() === settings.apiUrl && accessCodeDraft === settings.accessCode) ||
                !!voiceChannelId
              }
              onClick={() => patchSettings({ apiUrl: normalizedApiUrl || "", accessCode: accessCodeDraft.trim() })}
            >
              Applica archivio online
            </button>
            {voiceChannelId && <p className="text-xs text-muted-foreground">Esci dalla chiamata prima di cambiare archivio.</p>}
            <p className="text-xs text-muted-foreground">
              Stato: {settings.apiUrl && settings.accessCode ? "online configurato" : "locale"}
            </p>
          </div>
          <label htmlFor="settings-server-url" className={labelClass}>Indirizzo LiveKit</label>
          <input
            id="settings-server-url"
            className={inputClass}
            value={serverUrlDraft}
            placeholder="ws://localhost:7880"
            aria-invalid={normalizedServerUrl === null}
            onChange={(event) => setServerUrlDraft(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Con l'archivio online attivo, l'API fornisce l'indirizzo LiveKit. Per la connessione diretta inserisci l'indirizzo ws:// o wss:// del server. Lascia vuoto per il server sul tuo PC.
          </p>
          {normalizedServerUrl === null && <p role="alert" className="text-sm text-destructive">Indirizzo non valido.</p>}
          {voiceChannelId && <p className="text-xs text-muted-foreground">Esci dalla chiamata vocale prima di cambiare server.</p>}
          <button
            type="button"
            className={btnPrimary}
            disabled={normalizedServerUrl === null || normalizedServerUrl === settings.serverUrl || !!voiceChannelId}
            onClick={() => {
              if (normalizedServerUrl !== null) patchSettings({ serverUrl: normalizedServerUrl });
            }}
          >
            Applica indirizzo
          </button>
          <p className="text-xs text-muted-foreground">La chat si riconnette quando applichi il nuovo indirizzo.</p>
        </div>
      )}
      {settingsTab === "audio" && <>
      <div className="space-y-2">
        <p className={labelClass}>Dispositivi</p>
        <label htmlFor="settings-input-device" className="text-sm text-muted-foreground">Microfono</label>
        <select
          id="settings-input-device"
          className={inputClass}
          value={settings.inputDevice}
          onChange={(e) => patchSettings({ inputDevice: e.target.value })}
        >
          <option value="Microfono predefinito">Microfono predefinito</option>
          {inputs.map((d) => (
            <option key={d.name} value={d.name}>{d.name}</option>
          ))}
        </select>
        <label htmlFor="settings-output-device" className="text-sm text-muted-foreground">Uscita audio</label>
        <select
          id="settings-output-device"
          className={inputClass}
          value={settings.outputDevice}
          onChange={(e) => patchSettings({ outputDevice: e.target.value })}
        >
          <option value="Altoparlanti predefiniti">Altoparlanti predefiniti</option>
          {outputs.map((d) => (
            <option key={d.name} value={d.name}>{d.name}</option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">Il cambio dispositivo richiede di rientrare nel canale vocale.</p>
      </div>
      <div className="space-y-3">
        <p className={labelClass}>Volumi</p>
        <div className="space-y-1.5">
          <div className="flex justify-between text-sm">
            <label htmlFor="settings-input-volume">Microfono</label>
            <span className="tabular-nums text-muted-foreground">{settings.inputVolume}%</span>
          </div>
          <Slider
            id="settings-input-volume"
            min={0}
            max={200}
            step={5}
            value={[settings.inputVolume]}
            onValueChange={(v) => patchSettings({ inputVolume: v[0] ?? 100 })}
            aria-label="Volume microfono"
          />
          <div className="flex items-center gap-2" role="meter" aria-valuenow={inputLevel} aria-valuemin={0} aria-valuemax={100} aria-label="Livello microfono">
            <div className="h-1.5 flex-1 overflow-hidden rounded bg-muted">
              <div className="h-full bg-online transition-[width] duration-100" style={{ width: `${inputLevel}%` }} />
            </div>
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{inputLevel}%</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {voiceChannelId ? "Livello del microfono in tempo reale." : "Entra in un canale vocale per vedere il livello."}
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between text-sm">
            <label htmlFor="settings-output-volume">Ascolto</label>
            <span className="tabular-nums text-muted-foreground">{settings.outputVolume}%</span>
          </div>
          <Slider
            id="settings-output-volume"
            min={0}
            max={200}
            step={5}
            value={[settings.outputVolume]}
            onValueChange={(v) => patchSettings({ outputVolume: v[0] ?? 100 })}
            aria-label="Volume ascolto"
          />
        </div>
      </div>
      <div className="space-y-2">
        <p className={labelClass}>Push-to-talk</p>
        <div className="flex items-center justify-between gap-3 rounded-md border border-input p-3">
          <div className="text-sm">
            <p>Trasmetti solo con il tasto premuto</p>
            <p className="text-xs text-muted-foreground">Funziona solo durante una chiamata e fuori dai campi di testo.</p>
          </div>
          <Switch
            checked={settings.pushToTalk}
            onCheckedChange={(pushToTalk) => patchSettings({ pushToTalk })}
            aria-label="Attiva push-to-talk"
          />
        </div>
        {settings.pushToTalk && (
          <div className="space-y-1.5">
            <label htmlFor="settings-ptt-key" className="text-sm text-muted-foreground">Tasto (codice tastiera o carattere)</label>
            <input
              id="settings-ptt-key"
              className={inputClass}
              value={settings.pttKey}
              maxLength={20}
              onChange={(e) => patchSettings({ pttKey: e.target.value })}
            />
          </div>
        )}
      </div>
      </>}
      {settingsTab === "mode" && (
      <div className="space-y-4">
        <section className="space-y-2">
          <p className={labelClass}>Effetti dell’interfaccia</p>
          <div className="flex gap-2">
            {(["ultra", "quality"] as const).map(value => (
              <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}
                className={mode === value ? btnPrimary : btnGhost}>
                {value === "ultra" ? "Ultra" : "Qualità"}
              </button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Ultra usa uno sfondo più leggero e limita la condivisione a 720p. Qualità abilita lo sfondo elaborato e fino a 1080p.
          </p>
        </section>
        <section className="flex items-center justify-between gap-3 rounded-md border border-input p-3">
          <div className="text-sm">
            <p className="font-medium">Modalità gioco</p>
            <p className="text-xs text-muted-foreground">Riduce la risoluzione massima dello schermo condiviso a 720p. La scelta resta salvata.</p>
          </div>
          <Switch checked={game} onCheckedChange={toggleGame} aria-label="Attiva modalità gioco" />
        </section>
      </div>
      )}
      {settingsTab === "video" && (
        <div className="space-y-3">
          <p className={labelClass}>Condivisione schermo</p>
          <label htmlFor="settings-share-fps" className="text-sm text-muted-foreground">Fotogrammi al secondo</label>
          <select id="settings-share-fps" className={inputClass} value={settings.shareFps}
            onChange={(event) => patchSettings({ shareFps: normalizeShareFps(event.target.value) })}>
            <option value="15">15 fps</option>
            <option value="30">30 fps</option>
            <option value="60">60 fps</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Il limite si applica alla prossima condivisione; i 60 fps effettivi dipendono da cattura, PC e rete.
            La preview JPEG degli altri partecipanti resta limitata a 5 fps.
          </p>
          <p className="text-xs text-muted-foreground">La cattura dell'audio di sistema non è disponibile in questa versione.</p>
        </div>
      )}
      {settingsTab === "notifications" && (
        <div className="space-y-3">
          <p className={labelClass}>Nuovi messaggi</p>
          {([
            ["toasts", "Avvisi nell'app", "Mostra un avviso quando non stai leggendo il canale."],
            ["sounds", "Suoni", "Riproduce un breve suono per i nuovi messaggi."],
            ["mentionsOnly", "Solo menzioni", "Avvisa solo quando il messaggio contiene il tuo nome preceduto da @."],
          ] as const).map(([key, title, description]) => (
            <div key={key} className="flex items-center justify-between gap-3 rounded-md border border-input p-3">
              <div>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
              <Switch checked={settings[key]} aria-label={title} onCheckedChange={(value) => patchSettings({ [key]: value })} />
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Gli avvisi riguardano il canale connesso e rispettano il silenziamento del server e del canale.</p>
        </div>
      )}
      <DialogFooter>
        <button type="button" className={btnPrimary} onClick={() => setDialog(null)}>Chiudi</button>
      </DialogFooter>
      </div>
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
  const { share, voiceChannelId, mode, game, settings, patchSettings, setDialog, startShare, stopShare } = useLightChat();
  const [kind, setKind] = useState<"screen" | "window">(share?.kind ?? "screen");
  const [sources, setSources] = useState<ShareSourceInfo[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const quality = shareQuality(mode, game, Number(settings.shareFps));
  const selected = sources.find((s) => s.id === sourceId) ?? null;

  useEffect(() => {
    if (share) return;
    let cancelled = false;
    setLoading(true);
    void invokeDesktop<ShareSourceInfo[]>("screen_share_sources", { kind })
      .then((list) => {
        if (cancelled) return;
        setSources(list);
        setSourceId((current) => (list.some((s) => s.id === current) ? current : list[0]?.id ?? ""));
      })
      .catch(() => {
        if (!cancelled) {
          setSources([]);
          setSourceId("");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, share]);

  if (share) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-input bg-background p-4 text-sm">
          <p className="font-medium text-foreground">{share.label}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Condivisione attiva ({share.kind === "screen" ? "schermo" : "finestra"}) nel canale vocale.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Limite attuale: fino a {share.maxHeight}p/{share.fps}.
          </p>
        </div>
        <DialogFooter>
          <button type="button" className={btnGhost} onClick={() => setDialog(null)}>
            Chiudi
          </button>
          <button
            type="button"
            className="inline-flex h-9 items-center justify-center rounded-md bg-destructive px-4 font-medium text-destructive-foreground"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void stopShare().finally(() => setBusy(false));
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
            onClick={() => setKind(k)}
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
      <div role="radiogroup" aria-label="Sorgente" className="grid max-h-56 grid-cols-2 gap-2 overflow-auto pr-1">
        {loading && <p className="col-span-2 text-xs text-muted-foreground">Ricerca sorgenti...</p>}
        {!loading && sources.length === 0 && (
          <p className="col-span-2 rounded-md border border-input bg-background p-2 text-xs text-muted-foreground">
            Nessuna sorgente trovata. Verifica i permessi di registrazione schermo di Windows.
          </p>
        )}
        {sources.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={sourceId === s.id}
            onClick={() => setSourceId(s.id)}
            className={cn(
              "rounded-md border p-2 text-left",
              sourceId === s.id ? "border-primary bg-primary/20" : "border-input hover:bg-surface",
            )}
          >
            <span className="flex aspect-video items-center justify-center rounded bg-background text-muted-foreground">
              {kind === "screen" ? <Monitor className="h-6 w-6" /> : <AppWindow className="h-6 w-6" />}
            </span>
            <span className="mt-1.5 block truncate text-xs">{s.title}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">L&apos;audio di sistema non è disponibile.</p>
      <p className="text-xs text-muted-foreground">
        Qualità massima: <span className="font-semibold text-foreground">{quality}</span>
        {game ? " (modalità gioco)" : mode === "ultra" ? " (modalità Ultra)" : " (modalità Qualità)"}.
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
          disabled={!voiceChannelId || !selected || busy}
          onClick={() => {
            if (!selected) return;
            setBusy(true);
            void startShare(selected.id, kind, selected.title).finally(() => setBusy(false));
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
      <Modal name="directMessage" title="Chat privata" description="Una conversazione riservata a te e a un solo amico.">
        <DirectMessageBody />
      </Modal>
    </>
  );
}
