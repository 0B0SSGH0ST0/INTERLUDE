import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { INITIAL_SETTINGS, ME } from "./data";
import { accentForeground, describeVoiceError, formatTime, getOrCreateClientIdentity, nextAudioState, normalizeAccentColor, normalizeShareFps, normalizeTheme, shouldSeedLocalDirectory, slugifyChannel, toggleReaction, withTimeout } from "./logic";
import type {
  AudioDeviceInfo,
  Channel,
  ChannelKind,
  DialogName,
  Message,
  Mode,
  Profile,
  Server,
  Settings,
  SettingsTab,
  ShareState,
  ThreadReply,
  Toast,
  ToastTone,
  User,
  WireChannel,
  WireInvite,
  WireVoicePeer,
  WireMessage,
  WireServer,
  WireThreadReply,
  WireUpdate,
} from "./types";

type VoicePeer = WireVoicePeer;
type Desktop = {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
};
const desktop = () => (window as unknown as { __TAURI__?: Desktop }).__TAURI__;
const invoke = <T,>(command: string, args?: Record<string, unknown>): Promise<T> => {
  const api = desktop();
  return api
    ? api.core.invoke<T>(command, args)
    : Promise.reject(new Error("Apri INTERLUDE tramite Tauri"));
};
const uid = () => crypto.randomUUID();
const loadClientIdentity = () => {
  try {
    return getOrCreateClientIdentity(localStorage, uid);
  } catch {
    return { identity: "lc-" + uid(), persisted: false };
  }
};
export const DIRECT_SERVER_ID = "lightchat-private";
type DirectConversation = { room: string; token: string; peerName: string };
const readLocal = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const saveLocal = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage may be full. */
  }
};
const initialServers: Server[] = [
  {
    id: "lightchat",
    name: "INTERLUDE",
    color: "#9275DE",
    muted: false,
    channels: [
      { id: "lightchat-general", name: "general", kind: "text", muted: false, unread: 0 },
      { id: "lightchat-voice", name: "voice", kind: "voice", muted: false, unread: 0 },
    ],
  },
];
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Il nome "predefinito" delle impostazioni non corrisponde a un dispositivo CPAL: usa "". */
const deviceArg = (name: string) => (!name || /predefinit/i.test(name) ? "" : name);

/** Converte l'identità LiveKit locale nel mittente usato dall'interfaccia. */
const localAuthor = (id: string, identity: string) => (id === identity ? ME : "remote:" + id);

function mapThread(wire: WireThreadReply, identity: string): ThreadReply {
  const authorId = localAuthor(wire.authorId, identity);
  return {
    id: wire.id,
    authorId,
    authorName: wire.authorName || authorId,
    text: wire.text,
    time: formatTime(new Date(wire.timestampMs || Date.now())),
    timestampMs: wire.timestampMs || 0,
    fresh: false,
  };
}

function mapMessage(wire: WireMessage, identity: string): Message {
  const authorId = localAuthor(wire.authorId, identity);
  return {
    id: wire.id,
    authorId,
    authorName: wire.authorName || authorId,
    text: wire.text,
    time: formatTime(new Date(wire.timestampMs || Date.now())),
    timestampMs: wire.timestampMs || 0,
    fresh: false,
    replyTo: wire.replyTo ?? null,
    replyPreview: wire.replyPreview ?? null,
    reactions: (wire.reactions ?? []).map((r) => ({
      emoji: r.emoji,
      userIds: r.userIds.map((id) => localAuthor(id, identity)),
    })),
    thread: (wire.thread ?? []).map((t) => mapThread(t, identity)),
  };
}

/** Unisce la directory ricevuta senza perdere le preferenze locali. */
function mergeServers(current: Server[], incoming: WireServer[]): Server[] {
  const out = current.map((s) => ({ ...s, channels: [...s.channels] }));
  for (const wire of incoming) {
    if (!wire.id) continue;
    const idx = out.findIndex((s) => s.id === wire.id);
    if (idx < 0) {
      out.push({
        id: wire.id,
        name: wire.name,
        color: wire.color,
        muted: false,
        channels: wire.channels.map(toChannel),
      });
      continue;
    }
    const target = out[idx]!;
    if (wire.name) target.name = wire.name;
    if (wire.color) target.color = wire.color;
    for (const channel of wire.channels) {
      const existing = target.channels.find((c) => c.id === channel.id);
      if (existing) {
        target.channels = target.channels.map((c) => c.id === channel.id
          ? { ...c, name: channel.name, kind: channel.kind, room: channel.room || c.room, description: channel.description ?? c.description }
          : c);
      } else {
        target.channels.push(toChannel(channel));
      }
    }
  }
  return out;
}

function replaceServers(current: Server[], incoming: WireServer[]): Server[] {
  const replacement = incoming.map((wire) => {
    const existing = current.find((server) => server.id === wire.id);
    return {
      id: wire.id,
      name: wire.name,
      color: wire.color,
      muted: existing?.muted ?? false,
      channels: wire.channels.map((channel) => {
        const old = existing?.channels.find((item) => item.id === channel.id);
        return {
          ...toChannel(channel),
          muted: old?.muted ?? false,
          unread: old?.unread ?? 0,
        };
      }),
    };
  });
  const privateServer = current.find((server) => server.id === DIRECT_SERVER_ID);
  return privateServer ? [...replacement, privateServer] : replacement;
}

function withDirectServer(servers: Server[], conversations: DirectConversation[]): Server[] {
  const direct: Server = {
    id: DIRECT_SERVER_ID,
    name: "Messaggi privati",
    color: "#9275DE",
    muted: false,
    channels: conversations.map((conversation) => ({
      id: conversation.room,
      name: conversation.peerName,
      room: conversation.room,
      kind: "text",
      directToken: conversation.token,
      muted: false,
      unread: 0,
    })),
  };
  return [...servers.filter((server) => server.id !== DIRECT_SERVER_ID), direct];
}

function toChannel(wire: WireChannel) {
  return {
    id: wire.id,
    name: wire.name,
    kind: wire.kind,
    room: wire.room,
    description: wire.description,
    muted: false,
    unread: 0,
  };
}

/** Restituisce la room condivisa del canale, anche per gli inviti ricevuti. */
function channelRoom(channel: Channel): string {
  return channel.room || `${channel.kind === "voice" ? "voice" : "chat"}-${channel.id}`;
}

/** Codifica un invito in un link `interlude://invite/…` sicuro per URL. */
export function inviteToLink(payload: WireInvite): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return "interlude://invite/" + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeInvite(code: string): WireInvite | null {
  try {
    const normalized = code.trim().replace(/^(?:interlude|lightchat):\/\/invite\//i, "").replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(normalized);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as WireInvite;
    return parsed.serverId && parsed.channelId && parsed.room ? parsed : null;
  } catch {
    return null;
  }
}

function useLightChatState() {
  const [directRooms, setDirectRooms] = useState<DirectConversation[]>(() => readLocal("lc-direct-rooms", []));
  const [me, setMe] = useState<Profile>(() =>
    readLocal("lc-profile", { name: "Colom", color: "#B7A1F3", status: "online", statusText: "" }),
  );
  const [servers, setServers] = useState<Server[]>(() => withDirectServer(readLocal("lc-servers", initialServers), readLocal("lc-direct-rooms", [])));
  const [serverId, setServerId] = useState(servers[0]?.id ?? "lightchat");
  const [serverPage, setServerPage] = useState(false);
  const [channelByServer, setChannelByServer] = useState<Record<string, string>>({});
  const server = servers.find((s) => s.id === serverId) ?? servers[0];
  const channelId = channelByServer[server?.id ?? ""] ?? server?.channels.find((c) => c.kind === "text")?.id ?? "";
  const channel = server?.channels.find((c) => c.id === channelId) ?? null;
  const [messages, setMessages] = useState<Record<string, Message[]>>(() => readLocal("lc-messages", {}));
  const [users, setUsers] = useState<Record<string, User>>({});
  const [typing, setTyping] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [invites, setInvites] = useState<WireInvite[]>([]);
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  const [voiceConnectingId, setVoiceConnectingId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<{ channelId: string; message: string; details: string } | null>(null);
  const [voicePeers, setVoicePeers] = useState<VoicePeer[]>([]);
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [deviceError, setDeviceError] = useState("");
  const [inputLevel, setInputLevel] = useState(0);
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [audio, setAudio] = useState({ muted: false, deafened: false, mutedBeforeDeafen: false });
  const [ticks, setTicks] = useState({ mute: 0, deafen: 0, mode: 0 });
  const [mode, setModeState] = useState<Mode>(() => {
    const saved = readLocal<Mode>("lc-mode", "ultra");
    return saved === "quality" ? "quality" : "ultra";
  });
  const [game, setGame] = useState(() => readLocal("lc-game-mode", false));
  const [share, setShare] = useState<ShareState | null>(null);
  const [settings, setSettings] = useState<Settings>(() => {
    const saved = readLocal<Partial<Settings>>("lc-settings", {});
    return {
      ...INITIAL_SETTINGS,
      ...saved,
      theme: normalizeTheme(saved.theme),
      accentColor: normalizeAccentColor(saved.accentColor),
      serverUrl: typeof saved.serverUrl === "string" ? saved.serverUrl : "",
      apiUrl: typeof saved.apiUrl === "string" ? saved.apiUrl : "",
      accessCode: typeof saved.accessCode === "string" ? saved.accessCode : "",
      shareFps: normalizeShareFps(saved.shareFps),
    };
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [search, setSearch] = useState({ open: false, query: "", tick: 0 });
  const [dialog, rawSetDialog] = useState<DialogName | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [chatAttempt, setChatAttempt] = useState(0);
  const [connectionError, setConnectionError] = useState("");
  const [identityState] = useState(loadClientIdentity);
  const identity = identityState.identity;
  const queue = useRef<Promise<void>>(Promise.resolve());
  const voiceBusy = useRef(false);
  const activeRoom = useRef("");
  const connectedRef = useRef(false);
  const revisionRef = useRef(0);
  const serversRef = useRef(servers);
  const settingsRef = useRef(settings);
  const profileRef = useRef(me);
  const serverPageRef = useRef(serverPage);
  const seenMessages = useRef(new Map<string, Set<string>>());
  const notificationAudio = useRef<AudioContext | null>(null);
  const typingTimer = useRef<number | null>(null);
  const room = channel ? channelRoom(channel) : "";
  serversRef.current = servers;
  settingsRef.current = settings;
  profileRef.current = me;
  serverPageRef.current = serverPage;

  useEffect(() => {
    saveLocal("lc-identity", identity);
  }, [identity]);

  useEffect(() => {
    saveLocal("lc-direct-rooms", directRooms);
    setServers((current) => withDirectServer(current, directRooms));
  }, [directRooms]);

  const toast = (title: string, body = "", tone: ToastTone = "info") => {
    const id = uid();
    setToasts((t) => [...t.slice(-3), { id, title, body, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  };
  const dismissToast = (id: string) => setToasts((t) => t.filter((x) => x.id !== id));
  const enqueue = (fn: () => Promise<void>) => {
    const next = queue.current.then(fn);
    queue.current = next.catch(() => {});
    return next;
  };

  useEffect(() => {
    saveLocal("lc-profile", me);
    saveLocal("lc-servers", servers);
    saveLocal("lc-messages", messages);
    saveLocal("lc-settings", settings);
  }, [me, servers, messages, settings]);

  useEffect(() => {
    saveLocal("lc-mode", mode);
  }, [mode]);

  useEffect(() => {
    saveLocal("lc-game-mode", game);
  }, [game]);

  // Inizializza l'audio delle notifiche dopo un gesto dell'utente.
  useEffect(() => {
    const enable = () => {
      try {
        const context = notificationAudio.current ?? new AudioContext();
        notificationAudio.current = context;
        if (context.state === "suspended") void context.resume().catch(() => {});
      } catch {
        // Il dispositivo può non supportare la riproduzione delle notifiche.
      }
    };
    window.addEventListener("pointerdown", enable);
    window.addEventListener("keydown", enable);
    return () => {
      window.removeEventListener("pointerdown", enable);
      window.removeEventListener("keydown", enable);
      if (notificationAudio.current) void notificationAudio.current.close().catch(() => {});
      notificationAudio.current = null;
    };
  }, []);

  const playNotification = () => {
    const context = notificationAudio.current;
    if (!context || context.state !== "running") return;
    try {
      const tone = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;
      tone.frequency.value = 660;
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      tone.connect(gain);
      gain.connect(context.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(now);
      tone.stop(now + 0.12);
    } catch {
      // La notifica visiva resta disponibile se l'audio non è utilizzabile.
    }
  };

  // Carica i dispositivi e applica i volumi salvati prima della prima chiamata.
  useEffect(() => {
    if (!desktop()) return;
    const s = settingsRef.current;
    void invoke<AudioDeviceInfo[]>("audio_devices")
      .then((available) => {
        setDevices(available);
        setDeviceError("");
      })
      .catch((error) => setDeviceError(errorText(error)));
    void Promise.all([
      invoke("audio_set_input_volume", { percent: s.inputVolume }),
      invoke("audio_set_output_volume", { percent: s.outputVolume }),
      invoke("audio_set_push_to_talk", { enabled: s.pushToTalk }),
    ]).catch((error) => toast("Impostazioni audio non applicate", errorText(error), "error"));
  }, []);

  // Push-to-talk: il tasto opera solo fuori dai campi di testo e durante una chiamata.
  useEffect(() => {
    if (!voiceChannelId || !desktop()) return;
    const matches = (e: KeyboardEvent) => {
      const key = settingsRef.current.pttKey.trim().toUpperCase();
      return key.length > 0 && (e.code.toUpperCase() === key || e.key.toUpperCase() === key);
    };
    const typing = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (e.repeat || typing(e.target) || !matches(e)) return;
      e.preventDefault();
      void invoke("audio_set_ptt_active", { active: true }).catch(() => {});
    };
    const up = (e: KeyboardEvent) => {
      if (!matches(e)) return;
      void invoke("audio_set_ptt_active", { active: false }).catch(() => {});
    };
    const release = () => void invoke("audio_set_ptt_active", { active: false }).catch(() => {});
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      release();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [voiceChannelId]);

  // Poll the shared state. The Rust side sends the full snapshot only when its
  // revision changes, so idle polling does not re-render the message list.
  useEffect(() => {
    if (!desktop()) {
      toast("Modalità browser", "Apri il client desktop per collegarti al server.", "error");
      return;
    }
    let disposed = false;
    let polling = false;
    const timer = window.setInterval(() => {
      if (polling || !activeRoom.current) return;
      polling = true;
      const target = activeRoom.current;
      void invoke<WireUpdate>("chat_poll")
        .then((update) => {
          if (disposed) return;
          if (update.connected !== connectedRef.current) {
            connectedRef.current = update.connected;
            setConnected(update.connected);
            if (!update.connected) {
              activeRoom.current = "";
              setReady(false);
              setConnectionError("Connessione al canale interrotta.");
              toast("Chat disconnessa", "Riseleziona il canale per riconnetterti.", "error");
            } else {
              toast("Chat riconnessa", "Cronologia sincronizzata con gli altri partecipanti.", "success");
              void invoke("chat_sync").catch(() => {});
            }
          }
          setCloudEnabled(update.cloudEnabled);
          setCloudConnected(update.cloudConnected);
          if (update.revision === revisionRef.current) return;
          revisionRef.current = update.revision;
          if (target !== activeRoom.current) return;
          const owner = serversRef.current.find((s) => s.channels.some((c) => channelRoom(c) === target));
          const activeChannel = owner?.channels.find((c) => channelRoom(c) === target);
          if (!activeChannel) return;
          const channelFromRoom = activeChannel.id;
          const previousIds = seenMessages.current.get(target);
          const ids = previousIds ?? new Set<string>();
          const muted = owner?.muted || activeChannel.muted;
          const preferences = settingsRef.current;
          const name = profileRef.current.name.trim().toLocaleLowerCase();
          const awayFromChannel = serverPageRef.current || !document.hasFocus();
          const unread = previousIds && awayFromChannel
            ? update.messages.filter((m) => !ids.has(m.id) && m.authorId !== identity).length
            : 0;
          if (unread && owner) {
            setServers((list) => list.map((s) => s.id === owner.id ? {
              ...s, channels: s.channels.map((c) => c.id === channelFromRoom ? { ...c, unread: c.unread + unread } : c),
            } : s));
          }
          const incoming = previousIds && !muted && awayFromChannel
            ? update.messages.filter((m) =>
                !ids.has(m.id) && m.authorId !== identity &&
                (!preferences.mentionsOnly || (name.length > 0 && m.text.toLocaleLowerCase().includes("@" + name))),
              )
            : [];
          update.messages.forEach((m) => ids.add(m.id));
          seenMessages.current.set(target, ids);
          if (incoming.length) {
            const latest = incoming[incoming.length - 1];
            if (preferences.toasts && latest) toast(latest.authorName || "Nuovo messaggio", latest.text);
            if (preferences.sounds) playNotification();
          }
          if (update.cloudEnabled) {
            const names: Record<string, string> = {};
            update.messages.forEach((m) => {
              if (m.authorName) names[localAuthor(m.authorId, identity)] = m.authorName;
            });
            if (Object.keys(names).length > 0) {
              setUsers((u) => {
                const next = { ...u };
                for (const [id, name] of Object.entries(names)) {
                  next[id] = { id, name, color: "#A78BFA", status: "online" };
                }
                return next;
              });
            }
            setMessages((prev) => ({
              ...prev,
              [channelFromRoom]: update.messages.map((wire) => mapMessage(wire, identity)),
            }));
          } else if (update.messages.length > 0) {
            const names: Record<string, string> = {};
            update.messages.forEach((m) => {
              if (m.authorName) names[localAuthor(m.authorId, identity)] = m.authorName;
            });
            if (Object.keys(names).length > 0) {
              setUsers((u) => {
                const next = { ...u };
                for (const [id, name] of Object.entries(names)) {
                  next[id] = { id, name, color: "#A78BFA", status: "online" };
                }
                return next;
              });
            }
            setMessages((prev) => {
              const byId = new Map((prev[channelFromRoom] ?? []).map((m) => [m.id, m]));
              update.messages.forEach((wire) => byId.set(wire.id, mapMessage(wire, identity)));
              const list = [...byId.values()].sort((a, b) => a.timestampMs - b.timestampMs).slice(-300);
              return { ...prev, [channelFromRoom]: list };
            });
          }
          setTyping(update.typing.map((id) => localAuthor(id, identity)));
          if (update.cloudEnabled) {
            setServers((prev) => replaceServers(prev, update.servers));
          } else if (update.servers.length > 0) {
            setServers((prev) => mergeServers(prev, update.servers));
          }
          if (update.invites.length > 0) setInvites(update.invites);
        })
        .catch(() => {})
        .finally(() => {
          polling = false;
        });
    }, 500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [identity]);

  // Open the text channel and seed the shared directory once per room.
  useEffect(() => {
    let cancelled = false;
    const directToken = channel?.directToken;
    setReady(false);
    setConnected(false);
    connectedRef.current = false;
    setCloudEnabled(Boolean(settings.apiUrl.trim() || settings.accessCode.trim()));
    setCloudConnected(false);
    setConnectionError("");
    setLoading(false);
    activeRoom.current = "";
    revisionRef.current = 0;
    if (!room || !desktop()) {
      if (!room && desktop()) void invoke("chat_close").catch((error) =>
        toast("Chiusura chat fallita", errorText(error), "error"));
      return;
    }
    setLoading(true);
    void enqueue(async () => {
      if (cancelled) return;
      try {
        await withTimeout(invoke("chat_open", {
          room,
          identity,
          name: me.name,
          serverUrl: settings.serverUrl,
          apiUrl: settings.apiUrl,
          accessCode: settings.accessCode,
          directToken,
        }), 20000, "Connessione non riuscita. Verifica LiveKit e il servizio INTERLUDE online, poi riprova.");
        if (cancelled) return;
        activeRoom.current = room;
        setReady(true);
        setConnected(true);
        connectedRef.current = true;
        if (shouldSeedLocalDirectory(settings.apiUrl, settings.accessCode)) {
          const snapshot = serversRef.current;
          for (const s of snapshot) {
            if (s.id === DIRECT_SERVER_ID) continue;
            await invoke("chat_upsert_server", {
              server: { id: s.id, name: s.name, color: s.color, channels: [] },
            });
            for (const c of s.channels) {
              await invoke("chat_upsert_channel", {
                channel: {
                  id: c.id,
                  serverId: s.id,
                  name: c.name,
                  kind: c.kind,
                  room: channelRoom(c),
                  description: c.description ?? "",
                },
              });
            }
          }
        }
        await invoke("chat_sync");
      } catch (e) {
        if (!cancelled) {
          if (!activeRoom.current) setConnectionError(errorText(e));
          toast("Connessione chat fallita", errorText(e), "error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [room, channel?.directToken, identity, me.name, chatAttempt, settings.serverUrl, settings.apiUrl, settings.accessCode]);

  /** Riapre il canale testuale dopo una connessione interrotta. */
  const reconnectChat = () => setChatAttempt((attempt) => attempt + 1);

  useEffect(() => {
    setVoicePeers([]);
    if (!voiceChannelId) return;
    let disposed = false;
    let polling = false;
    const poll = () => {
      if (polling) return;
      polling = true;
      void invoke<VoicePeer[]>("voice_status")
        .then((peers) => {
          if (disposed) return;
          setVoicePeers(peers);
          setVolumes((current) => {
            const next = { ...current };
            peers.forEach((p) => {
              next[p.local ? ME : "voice:" + p.identity] = p.volume;
            });
            return next;
          });
          setUsers((current) => {
            const next = { ...current };
            peers.filter((p) => !p.local).forEach((p) => {
              const id = "voice:" + p.identity;
              next[id] = { id, name: p.name || p.identity, color: "#A78BFA", status: "online" };
            });
            return next;
          });
        })
        .catch(() => {})
        .finally(() => {
          polling = false;
        });
    };
    poll();
    const timer = window.setInterval(poll, 1000);
    const meter = window.setInterval(() => {
      void invoke<number>("audio_input_level")
        .then(setInputLevel)
        .catch(() => setInputLevel(0));
    }, 250);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.clearInterval(meter);
      setInputLevel(0);
    };
  }, [voiceChannelId]);

  useEffect(() => {
    document.documentElement.setAttribute("data-mode", mode);
  }, [mode]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", settings.theme);
    root.classList.toggle("dark", settings.theme === "dark");
    root.style.setProperty("--user-accent", settings.accentColor);
    root.style.setProperty("--user-accent-foreground", accentForeground(settings.accentColor));
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content",
      settings.theme === "dark" ? "#000000" : "#F8F7FC",
    );
  }, [settings.theme, settings.accentColor]);

  useEffect(() => {
    const visibility = () => document.documentElement.setAttribute("data-paused", String(document.hidden));
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearch((s) => ({ ...s, open: true, tick: s.tick + 1 }));
      }
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", key);
    };
  }, []);

  const getUser = (id: string): User =>
    id === ME
      ? { id, name: me.name, color: me.color, status: me.status }
      : users[id] ?? {
          id,
          name: id.startsWith("remote:") ? id.slice(7) : "Utente",
          color: "#9275DE",
          status: "online",
        };

  const reset = () => {
    setReplyTo(null);
    setThreadId(null);
    setSearch((s) => ({ ...s, open: false, query: "" }));
  };

  const leaveVoice = () => {
    if (voiceBusy.current) return;
    setVoiceError(null);
    voiceBusy.current = true;
    void (async () => {
      try {
        try {
          await invoke("stop_screen_share");
        } catch {
          // Nessuna share attiva.
        }
        await invoke("leave_room");
        setVoiceChannelId(null);
        setShare(null);
        toast("Voce disconnessa");
      } catch (e) {
        toast("Errore voce", errorText(e), "error");
      } finally {
        voiceBusy.current = false;
      }
    })();
  };

  const joinVoice = (id: string) => {
    if (voiceBusy.current || id === voiceChannelId) return;
    const voice = serversRef.current.flatMap((s) => s.channels).find((c) => c.id === id && (c.kind === "voice" || Boolean(c.directToken)));
    if (!voice) return;
    if (!desktop()) {
      setVoiceError({ channelId: id, message: describeVoiceError("desktop", false), details: "" });
      return;
    }
    voiceBusy.current = true;
    setVoiceConnectingId(id);
    setVoiceError(null);
    void (async () => {
      let joined = false;
      try {
        if (voiceChannelId) {
          await invoke("leave_room");
          setVoiceChannelId(null);
          setShare(null);
        }
        await invoke("join_room", {
          room: channelRoom(voice),
          identity: identity + "-voice",
          name: me.name,
          inputDevice: deviceArg(settingsRef.current.inputDevice),
          outputDevice: deviceArg(settingsRef.current.outputDevice),
          serverUrl: settingsRef.current.serverUrl,
          apiUrl: settingsRef.current.apiUrl,
          accessCode: settingsRef.current.accessCode,
          memberIdentity: identity,
          directToken: voice.directToken,
        });
        joined = true;
        await invoke("set_muted", { muted: audio.muted });
        await invoke("set_deafened", { deafened: audio.deafened });
        setVoiceChannelId(id);
        toast("Voce connessa", "Microfono e ascolto attivi secondo i controlli.", "success");
      } catch (e) {
        if (joined) {
          try { await invoke("leave_room"); } catch { /* La sessione potrebbe essere già chiusa. */ }
          setVoiceChannelId(null);
        }
        const details = errorText(e);
        const configured = Boolean(settingsRef.current.serverUrl.trim() || settingsRef.current.apiUrl.trim());
        setVoiceError({ channelId: id, message: describeVoiceError(details, configured), details });
      } finally {
        voiceBusy.current = false;
        setVoiceConnectingId(null);
      }
    })();
  };

  const selectChannel = (id: string) => {
    const c = server?.channels.find((x) => x.id === id);
    if (!c) return;
    if (c.kind === "voice") {
      joinVoice(id);
      return;
    }
    setServerPage(false);
    if (id === channelId) {
      setServers((list) => list.map((s) => s.id === server?.id ? {
        ...s, channels: s.channels.map((ch) => ch.id === id ? { ...ch, unread: 0 } : ch),
      } : s));
      if (!ready) reconnectChat();
      return;
    }
    setChannelByServer((m) => ({ ...m, [server!.id]: id }));
    setServers((ss) =>
      ss.map((s) => (s.id === server!.id ? { ...s, channels: s.channels.map((ch) => (ch.id === id ? { ...ch, unread: 0 } : ch)) } : s)),
    );
    reset();
  };

  const selectServer = (id: string) => {
    if (!servers.some((s) => s.id === id)) return;
    setServerId(id);
    setServerPage(id !== DIRECT_SERVER_ID);
    reset();
  };

  const notifyTyping = () => {
    void invoke("chat_typing", { active: true }).catch(() => {});
    if (typingTimer.current) window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => {
      void invoke("chat_typing", { active: false }).catch(() => {});
      typingTimer.current = null;
    }, 1800);
  };

  const sendMessage = async (text: string): Promise<boolean> => {
    if (!text.trim()) return false;
    if (!ready || activeRoom.current !== room) {
      toast("Chat non connessa", "Riseleziona il canale per riprovare.", "error");
      return false;
    }
    const target = room;
    const targetChannel = channel?.id;
    if (!targetChannel) return false;
    const reply = replyTo;
    const preview = reply
      ? (messages[targetChannel] ?? []).find((m) => m.id === reply)
      : undefined;
    try {
      await enqueue(async () => {
        if (activeRoom.current !== target) throw new Error("Canale cambiato");
        const wire = await invoke<WireMessage>("chat_send", {
          id: uid(),
          text,
          replyTo: reply,
          replyPreview: preview ? { authorName: preview.authorName, text: preview.text } : null,
        });
        setMessages((prev) => {
          const byId = new Map((prev[targetChannel] ?? []).map((m) => [m.id, m]));
          const mapped = mapMessage(wire, identity);
          byId.set(mapped.id, { ...mapped, fresh: true });
          return { ...prev, [targetChannel]: [...byId.values()].sort((a, b) => a.timestampMs - b.timestampMs).slice(-300) };
        });
        if (activeRoom.current === target) setReplyTo(null);
      });
      return true;
    } catch (e) {
      toast("Invio fallito", errorText(e), "error");
      return false;
    }
  };

  const react = (id: string, emoji: string) => {
    if (!ready) return;
    const mine = (messages[channelId] ?? []).find((m) => m.id === id)?.reactions.some((r) => r.emoji === emoji && r.userIds.includes(ME)) ?? false;
    void invoke("chat_react", { messageId: id, emoji, remove: mine })
      .then(() => {
        setMessages((m) => ({
          ...m,
          [channelId]: (m[channelId] ?? []).map((x) => {
            if (x.id !== id) return x;
            const existing = x.reactions.find((r) => r.emoji === emoji);
            const alreadyApplied = existing?.userIds.includes(ME) ?? false;
            return alreadyApplied === mine ? { ...x, reactions: toggleReaction(x.reactions, emoji, ME) } : x;
          }),
        }));
      })
      .catch((e) => toast("Reazione non inviata", errorText(e), "error"));
  };

  const sendThreadReply = async (id: string, text: string): Promise<boolean> => {
    if (!text.trim() || !ready) return false;
    const replyId = uid();
    const clean = text.trim();
    const targetChannel = channelId;
    try {
        await invoke("chat_thread_reply", { rootId: id, replyId, text: clean });
        setMessages((m) => ({
          ...m,
          [targetChannel]: (m[targetChannel] ?? []).map((x) =>
            x.id === id
              ? {
                  ...x,
                  thread: [
                    ...x.thread,
                    {
                      id: replyId,
                      authorId: ME,
                      authorName: me.name,
                      text: clean,
                      time: formatTime(new Date()),
                      timestampMs: Date.now(),
                      fresh: true,
                    },
                  ],
                }
              : x,
          ),
        }));
        return true;
    } catch (e) {
      toast("Risposta non inviata", errorText(e), "error");
      return false;
    }
  };

  const createServer = (name: string, color: string) => {
    if (!slugifyChannel(name)) {
      toast("Nome non valido", "", "error");
      return;
    }
    const id = "server-" + uid();
    const next: Server = {
      id,
      name: name.trim(),
      color,
      muted: false,
      channels: [
        { id: id + "-general", name: "general", kind: "text", muted: false, unread: 0 },
        { id: id + "-voice", name: "voice", kind: "voice", muted: false, unread: 0 },
      ],
    };
    setServers((s) => [...s, next]);
    setServerId(id);
    setServerPage(true);
    reset();
    void enqueue(async () => {
      await invoke("chat_upsert_server", {
        server: { id: next.id, name: next.name, color: next.color, channels: [] },
      });
      for (const c of next.channels) {
        await invoke("chat_upsert_channel", {
          channel: {
            id: c.id,
            serverId: next.id,
            name: c.name,
            kind: c.kind,
            room: channelRoom(c),
            description: c.description ?? "",
          },
        });
      }
    }).catch((e) => toast("Server non condiviso", errorText(e), "error"));
  };

  const createChannel = (name: string, kind: ChannelKind) => {
    const slug = slugifyChannel(name);
    const id = server.id + "-" + slug;
    if (!slug || server.channels.some((c) => c.id === id)) {
      toast("Nome non disponibile", "", "error");
      return;
    }
    setServers((ss) =>
      ss.map((s) =>
        s.id === server.id
          ? { ...s, channels: [...s.channels, { id, name: slug, kind, muted: false, unread: 0 }] }
          : s,
      ),
    );
    if (kind === "text") {
      setChannelByServer((m) => ({ ...m, [server.id]: id }));
      setServerPage(false);
      reset();
    }
    void enqueue(async () => {
      await invoke("chat_upsert_channel", {
        channel: {
          id,
          serverId: server.id,
          name: slug,
          kind,
          room: kind === "voice" ? "voice-" + id : "chat-" + id,
          description: "",
        },
      });
    }).catch((e) => toast("Canale non condiviso", errorText(e), "error"));
  };

  /** Aggiorna il nome e il colore del server condiviso mantenendo gli ID dei canali. */
  const updateServer = async (name: string, color: string): Promise<boolean> => {
    const target = server?.id;
    const clean = name.trim();
    if (!target || clean.length < 2 || clean.length > 32) return false;
    try {
      await enqueue(async () => {
        await invoke("chat_upsert_server", { server: { id: target, name: clean, color, channels: [] } });
      });
      setServers((list) => list.map((s) => s.id === target ? { ...s, name: clean, color } : s));
      toast("Server aggiornato", clean, "success");
      return true;
    } catch (e) {
      toast("Server non aggiornato", errorText(e), "error");
      return false;
    }
  };

  /** Rinomina un canale senza cambiare la room usata per collegarsi. */
  const renameChannel = async (id: string, name: string): Promise<boolean> => {
    const target = server?.id;
    const current = server?.channels.find((c) => c.id === id);
    const clean = slugifyChannel(name);
    if (!target || !current || !clean || clean.length > 32) return false;
    try {
      await enqueue(async () => {
        await invoke("chat_upsert_channel", {
          channel: {
            id, serverId: target, name: clean, kind: current.kind,
            room: channelRoom(current), description: current.description ?? "",
          },
        });
      });
      setServers((list) => list.map((s) => s.id === target
        ? { ...s, channels: s.channels.map((c) => c.id === id ? { ...c, name: clean } : c) }
        : s));
      toast("Canale aggiornato", clean, "success");
      return true;
    } catch (e) {
      toast("Canale non aggiornato", errorText(e), "error");
      return false;
    }
  };

  const toggleChannelMuted = (id: string) =>
    setServers((ss) =>
      ss.map((s) => ({ ...s, channels: s.channels.map((c) => (c.id === id ? { ...c, muted: !c.muted } : c)) })),
    );
  const toggleServerMuted = (id: string) =>
    setServers((ss) => ss.map((s) => (s.id === id ? { ...s, muted: !s.muted } : s)));

  const audioAction = (action: "mute" | "deafen") => {
    const next = nextAudioState(audio, action);
    setAudio(next);
    setTicks((t) => ({ ...t, [action]: t[action] + 1 }));
    if (voiceChannelId) {
      void Promise.all([
        invoke("set_muted", { muted: next.muted }),
        invoke("set_deafened", { deafened: next.deafened }),
      ]).catch((e) => toast("Errore audio", errorText(e), "error"));
    }
  };
  const toggleMute = () => audioAction("mute");
  const toggleDeafen = () => audioAction("deafen");
  const setMode = (next: Mode, silent = false) => {
    setModeState(next);
    setTicks((t) => ({ ...t, mode: t.mode + 1 }));
    if (!silent) toast("Aspetto aggiornato", next === "ultra" ? "Ultra" : "Qualità");
  };
  const toggleMode = () => setMode(mode === "ultra" ? "quality" : "ultra");
  const toggleGame = () => {
    setGame(!game);
    toast(game ? "Modalità gioco disattivata" : "Modalità gioco attivata",
      game ? "Ripristinato il limite della modalità scelta." : "La condivisione sarà limitata a 720p.");
  };

  const createInvite = (): string => {
    if (!server || !channel) return "";
    const payload: WireInvite = {
      serverId: server.id,
      channelId: channel.id,
      room: channelRoom(channel),
      serverName: server.name,
      channelName: channel.name,
    };
    const link = inviteToLink(payload);
    void invoke("chat_invite", { invite: payload }).catch((e) =>
      toast("Invito non condiviso", errorText(e), "error"),
    );
    return link;
  };

  const acceptInvite = (link: string) => {
    const payload = decodeInvite(link);
    if (!payload) {
      toast("Link non valido", "Controlla il codice incollato.", "error");
      return;
    }
    setServers((current) => {
      const target = current.find((s) => s.id === payload.serverId);
      if (!target) {
        return [...current, {
          id: payload.serverId,
          name: payload.serverName,
          color: "#9275DE",
          muted: false,
          channels: [{ id: payload.channelId, name: payload.channelName, room: payload.room,
            kind: payload.room.startsWith("voice-") ? "voice" : "text", muted: false, unread: 0 }],
        }];
      }
      if (target.channels.some((c) => c.id === payload.channelId)) return current;
      return current.map((s) => s.id === target.id ? { ...s, channels: [...s.channels, {
        id: payload.channelId, name: payload.channelName, room: payload.room,
        kind: payload.room.startsWith("voice-") ? "voice" : "text", muted: false, unread: 0,
      }] } : s);
    });
    setServerId(payload.serverId);
    setServerPage(payload.room.startsWith("voice-"));
    if (!payload.room.startsWith("voice-")) setChannelByServer((m) => ({ ...m, [payload.serverId]: payload.channelId }));
    reset();
    toast("Invito accettato", `Canale ${payload.channelName} aggiunto.`, "success");
  };

  const createDirectConversation = async (peerName: string): Promise<string> => {
    if (!identityState.persisted) {
      throw new Error("Non posso salvare un'identità stabile su questo dispositivo. Abilita l'archiviazione locale prima di creare una chat privata.");
    }
    const clean = peerName.trim();
    if (clean.length < 1 || clean.length > 64) {
      throw new Error("Inserisci il nome del tuo amico (massimo 64 caratteri).");
    }
    const created = await invoke<{ room: string; credential: string; inviteCode: string }>("direct_create", {
      identity,
      name: me.name,
      peerName: clean,
      apiUrl: settingsRef.current.apiUrl,
      accessCode: settingsRef.current.accessCode,
    });
    setDirectRooms((rooms) => [...rooms.filter((room) => room.room !== created.room), {
      room: created.room,
      token: created.credential,
      peerName: clean,
    }]);
    setServerId(DIRECT_SERVER_ID);
    setChannelByServer((current) => ({ ...current, [DIRECT_SERVER_ID]: created.room }));
    setServerPage(false);
    reset();
    return `interlude://dm/${created.room}/${created.inviteCode}`;
  };

  const acceptDirectConversation = async (rawInvite: string): Promise<void> => {
    if (!identityState.persisted) {
      throw new Error("Non posso salvare un'identità stabile su questo dispositivo. Abilita l'archiviazione locale prima di accettare una chat privata.");
    }
    const match = rawInvite.trim().match(/(?:(?:interlude|lightchat):\/\/dm\/)?(dm-[a-f0-9]{32})[\/\s]+([a-f0-9]{64})$/i);
    if (!match) {
      throw new Error("Invito non valido. Incolla il link completo interlude://dm/… ricevuto dal tuo amico.");
    }
    const [, room, inviteCode] = match;
    const accepted = await invoke<{ room: string; credential: string; peerName: string }>("direct_accept", {
      room,
      inviteCode,
      identity,
      name: me.name,
      apiUrl: settingsRef.current.apiUrl,
      accessCode: settingsRef.current.accessCode,
    });
    setDirectRooms((rooms) => [...rooms.filter((item) => item.room !== accepted.room), {
      room: accepted.room,
      token: accepted.credential,
      peerName: accepted.peerName,
    }]);
    setServerId(DIRECT_SERVER_ID);
    setChannelByServer((current) => ({ ...current, [DIRECT_SERVER_ID]: accepted.room }));
    setServerPage(false);
    reset();
  };

  const setDialog = (next: DialogName | null) => rawSetDialog(next);
  const openSettings = (tab: SettingsTab = "general") => {
    setSettingsTab(tab);
    rawSetDialog("settings");
  };
  const patchSettings = (patch: Partial<Settings>) => {
    if (patch.serverUrl !== undefined && patch.serverUrl !== settingsRef.current.serverUrl && (voiceChannelId || voiceBusy.current)) {
      toast("Esci dalla chiamata", "Cambia server dopo aver lasciato la voce.", "error");
      return;
    }
    if (
      (patch.apiUrl !== undefined && patch.apiUrl !== settingsRef.current.apiUrl) ||
      (patch.accessCode !== undefined && patch.accessCode !== settingsRef.current.accessCode)
    ) {
      if (voiceChannelId || voiceBusy.current) {
        toast("Esci dalla chiamata", "Cambia archivio online dopo aver lasciato la voce.", "error");
        return;
      }
    }
    setSettings((s) => ({ ...s, ...patch }));
    if (!desktop()) return;
    if (patch.inputVolume !== undefined) {
      void invoke("audio_set_input_volume", { percent: patch.inputVolume }).catch((e) =>
        toast("Volume microfono non applicato", errorText(e), "error"));
    }
    if (patch.outputVolume !== undefined) {
      void invoke("audio_set_output_volume", { percent: patch.outputVolume }).catch((e) =>
        toast("Volume ascolto non applicato", errorText(e), "error"));
    }
    if (patch.pushToTalk !== undefined) {
      void invoke("audio_set_push_to_talk", { enabled: patch.pushToTalk }).catch((e) =>
        toast("Push-to-talk non applicato", errorText(e), "error"));
      if (!patch.pushToTalk) void invoke("audio_set_ptt_active", { active: false }).catch(() => {});
    }
  };
  const resetSettings = () => {
    if (voiceChannelId || voiceBusy.current) {
      toast("Esci dalla chiamata", "Puoi ripristinare le impostazioni dopo aver lasciato la voce.", "error");
      return;
    }
    patchSettings(INITIAL_SETTINGS);
    setMode("ultra", true);
    setGame(false);
    toast("Impostazioni ripristinate", "Preferenze e aspetto sono tornati ai valori predefiniti.", "success");
  };
  const setVolume = (id: string, value: number) => {
    setVolumes((current) => ({ ...current, [id]: value }));
    const peer = voicePeers.find((p) => (p.local ? ME : "voice:" + p.identity) === id);
    if (!peer || peer.local || !desktop()) return;
    void invoke("audio_set_peer_volume", { identity: peer.identity, percent: value }).catch((e) =>
      toast("Volume non impostato", errorText(e), "error"),
    );
  };

  const startShare = async (sourceId: string, kind: "screen" | "window", label: string) => {
    if (!voiceChannelId) {
      toast("Entra in vocale", "Per condividere devi prima entrare in un canale vocale.", "error");
      return;
    }
    try {
      const fps = Number(settings.shareFps);
      const maxHeight = mode === "ultra" || game ? 720 : 1080;
      await invoke("start_screen_share", {
        sourceId,
        kind,
        label,
        fps,
        maxHeight,
      });
      setShare({ kind, label, audio: false, fps, maxHeight });
      toast("Condivisione avviata", `${label} condiviso nel canale vocale.`, "success");
      setDialog(null);
    } catch (e) {
      toast("Condivisione non avviata", errorText(e), "error");
    }
  };

  const stopShare = async () => {
    try {
      await invoke("stop_screen_share");
      setShare(null);
      setDialog(null);
      toast("Condivisione interrotta");
    } catch (e) {
      toast("Condivisione non interrotta", errorText(e), "error");
    }
  };
  const openSearch = () => setSearch((s) => ({ ...s, open: true, tick: s.tick + 1 }));
  const closeSearch = () => setSearch((s) => ({ ...s, open: false, query: "" }));
  const setQuery = (query: string) => setSearch((s) => ({ ...s, query }));

  return {
    me,
    setMe,
    servers,
    server,
    serverId,
    serverPage,
    channel,
    channelId,
    channelMessages: messages[channelId] ?? [],
    loading,
    ready,
    connectionError,
    reconnectChat,
    typing,
    connected,
    cloudEnabled,
    cloudConnected,
    invites,
    voiceChannelId,
    voiceConnectingId,
    voiceError,
    desktopAvailable: Boolean(desktop()),
    voiceMembers: voiceChannelId
      ? { [voiceChannelId]: voicePeers.length ? voicePeers.map((p) => (p.local ? ME : "voice:" + p.identity)) : [ME] }
      : {},
    speaking: voicePeers.filter((p) => p.speaking).map((p) => (p.local ? ME : "voice:" + p.identity)),
    volumes,
    devices,
    deviceError,
    inputLevel,
    audio,
    ticks,
    mode,
    game,
    share,
    settings,
    toasts,
    replyTo,
    threadId,
    search,
    dialog,
    settingsTab,
    getUser,
    toast,
    dismissToast,
    selectChannel,
    selectServer,
    joinVoice,
    sendMessage,
    sendThreadReply,
    react,
    notifyTyping,
    createServer,
    createChannel,
    updateServer,
    renameChannel,
    toggleChannelMuted,
    toggleServerMuted,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    setVolume,
    setMode,
    toggleMode,
    toggleGame,
    startShare,
    stopShare,
    patchSettings,
    resetSettings,
    setReplyTo,
    setThreadId,
    openSearch,
    closeSearch,
    setQuery,
    setDialog,
    setSettingsTab,
    openSettings,
    createInvite,
    acceptInvite,
    createDirectConversation,
    acceptDirectConversation,
  };
}
type LightChat = ReturnType<typeof useLightChatState>;
const Context = createContext<LightChat | null>(null);
export function LightChatProvider({ children }: { children: ReactNode }) {
  const value = useLightChatState();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useLightChat(): LightChat {
  const value = useContext(Context);
  if (!value) throw new Error("LightChatProvider missing");
  return value;
}
