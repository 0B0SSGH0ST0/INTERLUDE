import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { INITIAL_SETTINGS, ME } from "./data";
import { formatTime, nextAudioState, slugifyChannel, toggleReaction } from "./logic";
import type { ChannelKind, DialogName, Message, Mode, Profile, Server, Settings, SettingsTab, ShareState, Toast, ToastTone, User } from "./types";

type WireMessage = { id: string; name: string; text: string; room: string; replyTo?: string | null };
type VoicePeer = { identity: string; name: string; speaking: boolean; local: boolean };
type Desktop = {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
};
const desktop = () => (window as unknown as { __TAURI__?: Desktop }).__TAURI__;
const invoke = <T,>(command: string, args?: Record<string, unknown>): Promise<T> => {
  const api = desktop();
  return api ? api.core.invoke<T>(command, args) : Promise.reject(new Error("Apri LightChat tramite Tauri"));
};
const uid = () => crypto.randomUUID();
const readLocal = <T,>(key: string, fallback: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; }
  catch { return fallback; }
};
const saveLocal = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be full. */ }
};
const initialServers: Server[] = [{
  id: "lightchat", name: "LightChat", color: "#4752c4", muted: false,
  channels: [
    { id: "lightchat-general", name: "general", kind: "text", muted: false, unread: 0 },
    { id: "lightchat-voice", name: "voice", kind: "voice", muted: false, unread: 0 },
  ],
}];
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

function useLightChatState() {
  const [me, setMe] = useState<Profile>(() => readLocal("lc-profile", { name: "Colom", color: "#4752c4", status: "online", statusText: "" }));
  const [servers, setServers] = useState<Server[]>(() => readLocal("lc-servers", initialServers));
  const [serverId, setServerId] = useState(servers[0]?.id ?? "lightchat");
  const [channelByServer, setChannelByServer] = useState<Record<string, string>>({});
  const server = servers.find(s => s.id === serverId) ?? servers[0];
  const channelId = channelByServer[server?.id ?? ""] ?? server?.channels.find(c => c.kind === "text")?.id ?? "";
  const channel = server?.channels.find(c => c.id === channelId) ?? null;
  const [messages, setMessages] = useState<Record<string, Message[]>>(() => readLocal("lc-messages", {}));
  const [users, setUsers] = useState<Record<string, User>>({});
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  const [voicePeers, setVoicePeers] = useState<VoicePeer[]>([]);
  const [audio, setAudio] = useState({ muted: false, deafened: false, mutedBeforeDeafen: false });
  const [ticks, setTicks] = useState({ mute: 0, deafen: 0, mode: 0 });
  const [mode, setModeState] = useState<Mode>("ultra");
  const [game, setGame] = useState(false);
  const [modeBeforeGame, setModeBeforeGame] = useState<Mode>("ultra");
  const [share, setShare] = useState<ShareState | null>(null);
  const [settings, setSettings] = useState<Settings>(() => readLocal("lc-settings", INITIAL_SETTINGS));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [search, setSearch] = useState({ open: false, query: "", tick: 0 });
  const [dialog, rawSetDialog] = useState<DialogName | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("audio");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [identity] = useState(() => "lc-" + uid());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const voiceBusy = useRef(false);
  const activeRoom = useRef("");
  const room = channel ? "chat-" + channel.id : "";
  const toast = (title: string, body = "", tone: ToastTone = "info") => {
    const id = uid();
    setToasts(t => [...t.slice(-3), { id, title, body, tone }]);
    window.setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500);
  };
  const dismissToast = (id: string) => setToasts(t => t.filter(x => x.id !== id));
  const enqueue = (fn: () => Promise<void>) => {
    const next = queue.current.then(fn);
    queue.current = next.catch(() => {});
    return next;
  };
  const addWire = (msg: WireMessage, own: boolean, reply: string | null = null) => {
    const id = msg.room.slice(5);
    const authorId = own ? ME : "remote:" + msg.name;
    if (!own) setUsers(u => ({ ...u, [authorId]: { id: authorId, name: msg.name, color: "#1f6f8b", status: "online" } }));
    const message: Message = { id: msg.id, authorId, text: msg.text, time: formatTime(new Date()), replyTo: msg.replyTo ?? reply, reactions: [], thread: [], fresh: true };
    setMessages(m => (m[id] ?? []).some(x => x.id === msg.id) ? m : ({ ...m, [id]: [...(m[id] ?? []), message].slice(-300) }));
  };
  useEffect(() => {
    saveLocal("lc-profile", me); saveLocal("lc-servers", servers);
    saveLocal("lc-messages", messages); saveLocal("lc-settings", settings);
  }, [me, servers, messages, settings]);
  useEffect(() => {
    if (!desktop()) { toast("Modalità browser", "Apri il client desktop per collegarti al server.", "error"); return; }
    let polling = false, disposed = false;
    const timer = window.setInterval(() => {
      if (polling || !activeRoom.current) return;
      polling = true;
      const target = activeRoom.current;
      void invoke<[WireMessage[], boolean]>("chat_poll").then(([incoming, connected]) => {
        if (disposed || target !== activeRoom.current) return;
        incoming.forEach(m => addWire(m, false));
        if (!connected) { activeRoom.current = ""; setReady(false); toast("Chat disconnessa", "Riseleziona il canale per riconnetterti.", "error"); }
      }).catch(() => {}).finally(() => { polling = false; });
    }, 750);
    return () => { disposed = true; window.clearInterval(timer); };
  }, []);
  const [reconnect, setReconnect] = useState(0);
  useEffect(() => {
    setVoicePeers([]);
    if (!voiceChannelId) return;
    let disposed = false, polling = false;
    const poll = () => {
      if (polling) return;
      polling = true;
      void invoke<VoicePeer[]>("voice_status").then(peers => {
        if (disposed) return;
        setVoicePeers(peers);
        setUsers(current => {
          const next = { ...current };
          peers.filter(p => !p.local).forEach(p => {
            const id = "voice:" + p.identity;
            next[id] = { id, name: p.name || p.identity, color: "#1f6f8b", status: "online" };
          });
          return next;
        });
      }).catch(() => {}).finally(() => { polling = false; });
    };
    poll();
    const timer = window.setInterval(poll, 1000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [voiceChannelId]);
  useEffect(() => {
    let cancelled = false;
    setReady(false); activeRoom.current = "";
    if (!room || !desktop()) return;
    setLoading(true);
    void enqueue(async () => {
      if (cancelled) return;
      try {
        await invoke("chat_open", { room, identity, name: me.name });
        if (!cancelled) { activeRoom.current = room; setReady(true); }
      } catch (e) { if (!cancelled) toast("Connessione chat fallita", errorText(e), "error"); }
      finally { if (!cancelled) setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [room, identity, me.name, reconnect]);
  useEffect(() => {
    document.documentElement.setAttribute("data-mode", mode);
  }, [mode]);
  useEffect(() => {
    const visibility = () => document.documentElement.setAttribute("data-paused", String(document.hidden));
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); setSearch(s => ({ ...s, open: true, tick: s.tick + 1 })); } };
    document.addEventListener("visibilitychange", visibility); window.addEventListener("keydown", key);
    return () => { document.removeEventListener("visibilitychange", visibility); window.removeEventListener("keydown", key); };
  }, []);
  const getUser = (id: string): User => id === ME ? { id, name: me.name, color: me.color, status: me.status } : users[id] ?? { id, name: id.startsWith("remote:") ? id.slice(7) : "Utente", color: "#4752c4", status: "online" };
  const reset = () => { setReplyTo(null); setThreadId(null); setSearch(s => ({ ...s, open: false, query: "" })); };
  const leaveVoice = () => {
    if (voiceBusy.current) return;
    voiceBusy.current = true;
    void invoke("leave_room").then(() => { setVoiceChannelId(null); setShare(null); toast("Voce disconnessa"); })
      .catch(e => toast("Errore voce", errorText(e), "error")).finally(() => { voiceBusy.current = false; });
  };
  const joinVoice = (id: string) => {
    if (voiceBusy.current) return;
    if (id === voiceChannelId) return;
    voiceBusy.current = true;
    void (async () => {
      try {
        if (voiceChannelId) { await invoke("leave_room"); setVoiceChannelId(null); }
        await invoke("join_room", { room: "voice-" + id, identity: identity + "-voice", name: me.name });
        setVoiceChannelId(id);
        await invoke("set_muted", { muted: audio.muted });
        await invoke("set_deafened", { deafened: audio.deafened });
        toast("Voce connessa", "Microfono e ascolto attivi secondo i controlli.", "success");
      } catch (e) { toast("Connessione voce fallita", errorText(e), "error"); }
      finally { voiceBusy.current = false; }
    })();
  };
  const selectChannel = (id: string) => {
    const c = server?.channels.find(x => x.id === id);
    if (!c) return;
    if (c.kind === "voice") { joinVoice(id); return; }
    if (id === channelId) { if (!ready) setReconnect(n => n + 1); return; }
    setChannelByServer(m => ({ ...m, [server.id]: id })); reset();
  };
  const selectServer = (id: string) => { setServerId(id); reset(); };
  const sendMessage = (text: string) => {
    if (!text.trim()) return;
    if (!ready || activeRoom.current !== room) { toast("Chat non connessa", "Riseleziona il canale per riprovare.", "error"); return; }
    const target = room, reply = replyTo;
    void enqueue(async () => {
      if (activeRoom.current !== target) throw new Error("Canale cambiato");
      const msg = await invoke<WireMessage>("chat_send", { id: uid(), text, replyTo: reply });
      addWire(msg, true, reply); setReplyTo(null);
    }).catch(e => toast("Invio fallito", errorText(e), "error"));
  };
  const sendThreadReply = (id: string, text: string) => {
    if (!text.trim()) return;
    setMessages(m => ({ ...m, [channelId]: (m[channelId] ?? []).map(x => x.id === id ? { ...x, thread: [...x.thread, { id: uid(), authorId: ME, text: text.trim(), time: formatTime(new Date()), fresh: true }] } : x) }));
    toast("Risposta locale", "I thread sono salvati su questo dispositivo.");
  };
  const react = (id: string, emoji: string) => setMessages(m => ({ ...m, [channelId]: (m[channelId] ?? []).map(x => x.id === id ? { ...x, reactions: toggleReaction(x.reactions, emoji, ME) } : x) }));
  const createServer = (name: string, color: string) => {
    const id = slugifyChannel(name);
    if (!id || servers.some(s => s.id === id)) { toast("Nome non disponibile", "", "error"); return; }
    setServers(s => [...s, { id, name: name.trim(), color, muted: false, channels: [
      { id: id + "-general", name: "general", kind: "text", muted: false, unread: 0 },
      { id: id + "-voice", name: "voice", kind: "voice", muted: false, unread: 0 },
    ] }]); setServerId(id); reset();
  };
  const createChannel = (name: string, kind: ChannelKind) => {
    const slug = slugifyChannel(name), id = server.id + "-" + slug;
    if (!slug || server.channels.some(c => c.id === id)) { toast("Nome non disponibile", "", "error"); return; }
    setServers(ss => ss.map(s => s.id === server.id ? { ...s, channels: [...s.channels, { id, name: slug, kind, muted: false, unread: 0 }] } : s));
    if (kind === "text") { setChannelByServer(m => ({ ...m, [server.id]: id })); reset(); }
  };
  const toggleChannelMuted = (id: string) => setServers(ss => ss.map(s => ({ ...s, channels: s.channels.map(c => c.id === id ? { ...c, muted: !c.muted } : c) })));
  const toggleServerMuted = (id: string) => setServers(ss => ss.map(s => s.id === id ? { ...s, muted: !s.muted } : s));
  const audioAction = (action: "mute" | "deafen") => {
    const next = nextAudioState(audio, action);
    setAudio(next); setTicks(t => ({ ...t, [action]: t[action] + 1 }));
    if (voiceChannelId) {
      void Promise.all([invoke("set_muted", { muted: next.muted }), invoke("set_deafened", { deafened: next.deafened })])
        .catch(e => toast("Errore audio", errorText(e), "error"));
    }
  };
  const toggleMute = () => audioAction("mute");
  const toggleDeafen = () => audioAction("deafen");
  const setMode = (next: Mode, silent = false) => { setModeState(next); setTicks(t => ({ ...t, mode: t.mode + 1 })); if (!silent) toast("Aspetto aggiornato", next === "ultra" ? "Ultra" : "Qualità"); };
  const toggleMode = () => setMode(mode === "ultra" ? "quality" : "ultra");
  const toggleGame = () => { setModeBeforeGame(mode); setGame(g => !g); toast("Simulazione modalità gioco", "Il rilevamento automatico non è disponibile."); };
  const setDialog = (next: DialogName | null) => {
    if (next === "share") { toast("Condivisione non disponibile", "La cattura schermo non è ancora implementata.", "info"); return; }
    rawSetDialog(next);
  };
  const openSettings = (tab: SettingsTab = "audio") => { setSettingsTab(tab); rawSetDialog("settings"); };
  const patchSettings = (patch: Partial<Settings>) => setSettings(s => ({ ...s, ...patch }));
  const setVolume = (_id: string, _value: number) => toast("Volume individuale", "Non disponibile in questa versione.");
  const openSearch = () => setSearch(s => ({ ...s, open: true, tick: s.tick + 1 }));
  const closeSearch = () => setSearch(s => ({ ...s, open: false, query: "" }));
  const setQuery = (query: string) => setSearch(s => ({ ...s, query }));
  return {
    me, setMe, servers, server, serverId, channel, channelId, channelMessages: messages[channelId] ?? [],
    loading, typing: [] as string[], voiceChannelId, voiceMembers: voiceChannelId ? { [voiceChannelId]: voicePeers.length ? voicePeers.map(p => p.local ? ME : "voice:" + p.identity) : [ME] } : {},
    speaking: voicePeers.filter(p => p.speaking).map(p => p.local ? ME : "voice:" + p.identity), volumes: {} as Record<string, number>, audio, ticks, mode, game, modeBeforeGame,
    share, settings, toasts, replyTo, threadId, search, dialog, settingsTab, getUser, toast, dismissToast,
    selectChannel, selectServer, sendMessage, sendThreadReply, react, createServer, createChannel,
    toggleChannelMuted, toggleServerMuted, leaveVoice, toggleMute, toggleDeafen, setVolume, setMode,
    toggleMode, toggleGame, setShare, patchSettings, setReplyTo, setThreadId, openSearch, closeSearch,
    setQuery, setDialog, setSettingsTab, openSettings,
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
