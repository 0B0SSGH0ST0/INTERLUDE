import { Bell, BellOff, CornerUpLeft, MessageCircle, Phone, PhoneOff, Search, Send, UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { describeChatError, searchMessages } from "../logic";
import { DIRECT_SERVER_ID, useLightChat } from "../store";
import { MessageItem } from "./MessageItem";
import { IconButton, Tip, btnPrimary, inputClass } from "./ui";

function Skeleton() {
  return (
    <div className="space-y-5 p-4" aria-busy="true">
      <span className="sr-only">Caricamento dei messaggi…</span>
      {[62, 40, 75, 48, 58].map((width, i) => (
        <div key={i} className="flex gap-3" aria-hidden="true">
          <div className="lc-skeleton h-9 w-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <div className="lc-skeleton h-3 w-24 rounded" />
            <div className="lc-skeleton h-9 rounded-2xl" style={{ width: `${width}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Typing({ names }: { names: string[] }) {
  return (
    <div className="flex h-6 shrink-0 items-center gap-2 px-4 text-xs text-muted-foreground" aria-live="polite">
      {names.length > 0 && (
        <>
          <span className="flex items-center gap-1" aria-hidden="true">
            <span className="lc-typing-dot h-1.5 w-1.5 rounded-full bg-foreground" />
            <span className="lc-typing-dot h-1.5 w-1.5 rounded-full bg-foreground" />
            <span className="lc-typing-dot h-1.5 w-1.5 rounded-full bg-foreground" />
          </span>
          <span>
            <span className="font-semibold text-foreground">{names.join(", ")}</span> sta scrivendo…
          </span>
        </>
      )}
    </div>
  );
}

function Composer() {
  const { channel, channelMessages, replyTo, setReplyTo, sendMessage, getUser, notifyTyping, ready } = useLightChat();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const text = drafts[channel?.id ?? ""] ?? "";
  const inputRef = useRef<HTMLInputElement>(null);
  const target = replyTo ? channelMessages.find((m) => m.id === replyTo) : undefined;

  useEffect(() => {
    if (replyTo) inputRef.current?.focus();
  }, [replyTo]);

  if (!channel) return null;
  return (
    <form
      className="shrink-0 px-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || !text.trim() || sending) return;
        const id = channel.id;
        setSending(true);
        void sendMessage(text).then((sent) => {
          if (sent) setDrafts((current) => current[id] === text ? { ...current, [id]: "" } : current);
        }).finally(() => setSending(false));
      }}
    >
      {target && (
        <div className="lc-glass flex items-center gap-2 rounded-t-lg border-b-0 px-3 py-1.5 text-xs">
          <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate">
            Rispondi a <span className="font-semibold">{getUser(target.authorId).name}</span>
            <span className="text-muted-foreground"> — {target.text}</span>
          </p>
          <IconButton label="Annulla risposta" className="h-6 w-6" onClick={() => setReplyTo(null)}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      )}
      <div className={`lc-glass lc-composer flex items-center gap-2 focus-within:ring-2 focus-within:ring-accent-text ${target ? "rounded-b-lg" : ""}`}>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => {
            const value = e.target.value;
            setDrafts((current) => ({ ...current, [channel.id]: value }));
            if (e.target.value.trim()) notifyTyping();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && replyTo) setReplyTo(null);
          }}
          aria-label={`Messaggio per ${channel.name}`}
          placeholder="Condividi un pensiero…"
          className="h-8 min-w-0 flex-1 bg-transparent text-foreground placeholder:text-muted-foreground focus-visible:outline-hidden"
          maxLength={2000}
        />
        <Tip label="Invia (Invio)">
          <IconButton label="Invia messaggio" type="submit" active={text.trim().length > 0} disabled={!text.trim() || !ready || sending}>
            <Send className="h-4 w-4" />
          </IconButton>
        </Tip>
      </div>
    </form>
  );
}

export function ChatArea() {
  const {
    server,
    channel,
    channelId,
    channelMessages,
    loading,
    typing,
    search,
    getUser,
    openSearch,
    closeSearch,
    setQuery,
    setDialog,
    toggleChannelMuted,
    connected,
    cloudEnabled,
    cloudConnected,
    connectionError,
    reconnectChat,
    desktopAvailable,
    openSettings,
    voiceChannelId,
    voiceConnectingId,
    voiceError,
    joinVoice,
    leaveVoice,
  } = useLightChat();
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const query = search.open ? search.query : "";
  const visible = useMemo(() => searchMessages(channelMessages, query), [channelMessages, query]);
  const connectionProblem = connectionError ? describeChatError(connectionError) : null;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [channelId, channelMessages.length, loading]);

  useEffect(() => {
    if (search.open) searchRef.current?.focus();
  }, [search.open, search.tick]);

  if (!channel) {
    return (
      <section className="relative z-10 flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
        <MessageCircle className="h-9 w-9" aria-hidden="true" />
        <p>{server?.id === DIRECT_SERVER_ID ? "Qui trovi le chat con i tuoi amici." : "Questo server non ha ancora canali testuali."}</p>
        {server?.id === DIRECT_SERVER_ID && <button type="button" className={btnPrimary} onClick={() => setDialog("directMessage")}>Crea o accetta un invito</button>}
      </section>
    );
  }
  const isDirect = Boolean(channel.directToken);
  const voiceJoined = voiceChannelId === channel.id;
  const voiceConnecting = voiceConnectingId === channel.id;
  const directVoiceError = voiceError?.channelId === channel.id ? voiceError : null;

  return (
    <section className="lc-chat-view relative z-10 flex min-w-0 flex-1 flex-col" aria-label={`Conversazione ${channel.name}`}>
      <header className="lc-glass lc-chat-header flex h-12 shrink-0 items-center gap-2 border-x-0 border-t-0">
        <MessageCircle className="lc-conversation-mark h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="lc-chat-heading min-w-0">
          <span>CONVERSAZIONE</span>
          <h1 className="min-w-0 truncate">{channel.name}</h1>
        </div>
        <span
          className="lc-chat-status flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
          title={connected ? "Connesso al canale condiviso" : "Non connesso"}
          aria-live="polite"
        >
          <span
            className={cn("h-2 w-2 rounded-full", connected ? "bg-online" : "bg-destructive")}
            aria-hidden="true"
          />
          {connected ? "Connesso" : "Offline"}
        </span>
        {cloudEnabled && (
          <span
            className="shrink-0 text-xs text-muted-foreground"
            role="status"
            title={cloudConnected ? "Archivio persistente online connesso" : "Archivio persistente online non raggiungibile"}
          >
            Archivio {cloudConnected ? "sincronizzato" : "offline"}
          </span>
        )}
        <div className="flex-1" />
        {isDirect && <span className="hidden text-xs text-muted-foreground sm:inline">Chat privata · solo voi due</span>}
        <Tip label="Cerca nel canale (Ctrl+F)">
          <IconButton className="h-7 w-7 sm:h-8 sm:w-8" label="Cerca nel canale" active={search.open} onClick={() => (search.open ? closeSearch() : openSearch())}>
            <Search className="h-4 w-4" />
          </IconButton>
        </Tip>
        <Tip label={channel.muted ? "Riattiva notifiche del canale" : "Silenzia notifiche del canale"}>
          <IconButton
            className="h-7 w-7 sm:h-8 sm:w-8"
            label={channel.muted ? "Riattiva notifiche del canale" : "Silenzia notifiche del canale"}
            aria-pressed={channel.muted}
            onClick={() => toggleChannelMuted(channel.id)}
          >
            {channel.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          </IconButton>
        </Tip>
        {isDirect ? (
          <Tip label={voiceJoined ? "Esci dalla chiamata privata" : "Avvia chiamata privata"}>
            <IconButton
              className="h-7 w-7 sm:h-8 sm:w-8"
              label={voiceJoined ? "Esci dalla chiamata privata" : voiceConnecting ? "Connessione alla chiamata" : "Avvia chiamata privata"}
              active={voiceJoined}
              danger={voiceJoined}
              disabled={voiceConnecting}
              onClick={() => voiceJoined ? leaveVoice() : joinVoice(channel.id)}
            >
              {voiceJoined ? <PhoneOff className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
            </IconButton>
          </Tip>
        ) : <Tip label="Invita persone">
          <IconButton className="h-7 w-7 sm:h-8 sm:w-8" label="Invita persone" onClick={() => setDialog("invite")}>
            <UserPlus className="h-4 w-4" />
          </IconButton>
        </Tip>}
      </header>

      {directVoiceError && <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm">
        <span className="min-w-0 flex-1"><strong>Chiamata non avviata:</strong> {directVoiceError.message}</span>
        <button type="button" className="font-medium text-primary underline" onClick={() => joinVoice(channel.id)}>Riprova</button>
        <button type="button" className="font-medium text-primary underline" onClick={() => openSettings("connection")}>Controlla connessione</button>
        {directVoiceError.details && <details className="w-full text-xs text-muted-foreground"><summary>Dettagli tecnici</summary><p className="break-words">{directVoiceError.details}</p></details>}
      </div>}

      {search.open && (
        <div role="search" className="lc-glass flex shrink-0 items-center gap-3 border-x-0 border-t-0 px-4 py-2">
          <input
            ref={searchRef}
            type="search"
            value={search.query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeSearch();
            }}
            aria-label={`Cerca in ${channel.name}`}
            placeholder={`Cerca in ${channel.name}`}
            className={inputClass}
          />
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {query.trim() ? `${visible.length} ${visible.length === 1 ? "risultato" : "risultati"}` : "Esc per chiudere"}
          </span>
          <IconButton label="Chiudi ricerca" onClick={closeSearch}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      )}

      <div ref={listRef} className="lc-message-log min-h-0 flex-1 overflow-y-auto py-3" role="log" aria-label="Messaggi">
        {loading ? (
          <Skeleton />
        ) : connectionError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
            <h2 className="text-xl font-semibold">Impossibile caricare il canale</h2>
            <p className="max-w-sm text-sm font-medium">{connectionProblem?.title}</p>
            <p className="max-w-sm text-sm text-muted-foreground">{connectionProblem?.action}</p>
            <details className="max-w-sm text-left text-xs text-muted-foreground">
              <summary className="cursor-pointer">Dettagli dell'errore</summary>
              <p className="mt-1 break-words">{connectionError}</p>
            </details>
            <button type="button" className={btnPrimary} onClick={reconnectChat}>Riprova</button>
            {desktopAvailable && (
              <button type="button" className="text-sm font-medium text-primary underline" onClick={() => openSettings("connection")}>
                Apri impostazioni di connessione
              </button>
            )}
          </div>
        ) : channelMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface">
              <MessageCircle className="h-8 w-8" aria-hidden="true" />
            </span>
            <span className="lc-empty-kicker">UNO SPAZIO APERTO</span>
            <h2 className="lc-empty-title">Le idee iniziano<br />con un messaggio.</h2>
            <p className="max-w-sm text-muted-foreground">
              {isDirect ? "Questa conversazione è visibile solo a te e alla persona invitata. Inviatevi un messaggio o avviate una chiamata." : "Questa conversazione è tutta da scrivere. Lascia il primo pensiero o invita qualcuno a unirsi."}
            </p>
            {!isDirect && <button type="button" className={btnPrimary} onClick={() => setDialog("invite")}>
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Invita persone
            </button>}
          </div>
        ) : visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
            <Search className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-base font-semibold">Nessun risultato</h2>
            <p className="text-muted-foreground">Nessun messaggio contiene “{query.trim()}”.</p>
          </div>
        ) : (
          visible.map((m) => <MessageItem key={m.id} message={m} query={query} />)
        )}
      </div>

      <Typing names={typing.map((id) => getUser(id).name)} />
      <Composer />
    </section>
  );
}
