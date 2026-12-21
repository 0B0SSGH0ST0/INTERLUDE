import type { Message, Mode, Reaction, ShareFps, Theme } from "./types";

/** Describes a voice connection failure in terms of the next action available to the user. */
export function describeVoiceError(details: string, configured: boolean): string {
  if (details === "desktop") return "Apri INTERLUDE installato su Windows per usare il microfono.";
  if (/permission denied|access denied|access is denied|microphone access|privacy.*microphone|permesso.*microfon|accesso.*microfon/i.test(details)) {
    return "Windows ha negato l'accesso al microfono. In Impostazioni > Privacy e sicurezza > Microfono, consenti l'accesso alle app desktop, poi riavvia la chiamata.";
  }
  if (/chat privata.*(invito|partecipanti)|room.*(unauthorized|forbidden)|non sei uno dei due partecipanti/i.test(details)) {
    return "Questa chat privata o stanza non autorizza il tuo invito. Verifica di aver accettato l'invito personale corretto e che la stanza sia ancora attiva.";
  }
  if (/\b403\b|forbidden|accesso negato|non autorizzat/i.test(details)) {
    return "Il server ha rifiutato l'accesso alla stanza. Verifica l'invito e che il server LiveKit/API sia configurato per questa room.";
  }
  if (/microfon|microphone|cpal|audio device|input device|output device|dispositivo di (input|output) audio|configurazione audio|stream audio|wasapi/i.test(details)) {
    return "Controlla che microfono e uscita audio siano disponibili, poi riprova.";
  }
  if (/codice di accesso non valido|API online.*(?:401|unauthorized)/i.test(details)) {
    return "Il codice di accesso al servizio online non è valido. Verificalo nelle impostazioni di connessione.";
  }
  if (/API online.*\b(?:500|502|503|504)\b|bad gateway|gateway timeout|upstream connect error/i.test(details)) {
    return "Il server online è raggiungibile, ma il servizio INTERLUDE non risponde correttamente. Riprova tra poco o avvisa chi gestisce il server.";
  }
  if (/API online non raggiungibile|servizio online non raggiungibile|archivio online non raggiungibile/i.test(details)) {
    return "Il servizio online non risponde. Controlla l'indirizzo API e che il server sia avviato.";
  }
  if (/serverUrl non valido|parametri? di connessione non validi|parametro non valido/i.test(details)) {
    return "L'indirizzo del server non è valido. Nelle impostazioni usa un indirizzo ws:// o wss://.";
  }
  if (!configured) {
    return "INTERLUDE cerca un server sul tuo PC. Per chiamare gli amici configura il server condiviso nelle impostazioni.";
  }
  return "Impossibile entrare nel vocale. Controlla la connessione al server e riprova.";
}

/** Turns connection errors into a problem type and a concrete next step. */
export function describeChatError(details: string): { title: string; action: string } {
  if (/codice di accesso non valido|API online.*(?:401|unauthorized)/i.test(details)) {
    return {
      title: "Codice di accesso non valido",
      action: "Apri Impostazioni > Connessione e verifica il codice di accesso fornito dall'amministratore.",
    };
  }
  if (/chat privata.*(invito|inesistente|rimossa)|non sei uno dei due partecipanti|invito scaduto|codice invito errato|già il suo secondo partecipante/i.test(details)) {
    return {
      title: "Invito o chat privata non autorizzati",
      action: "Usa l'invito personale ricevuto dal tuo amico. Se è già stato usato o la chat non esiste più, chiedi al proprietario di crearne uno nuovo.",
    };
  }
  if (/\b403\b|forbidden|room.*(?:denied|unauthorized)|accesso negato|non autorizzat/i.test(details)) {
    return {
      title: "Accesso alla stanza rifiutato",
      action: "Verifica di usare l'invito corretto e che la room esista sul server configurato. Per i DM, accetta l'invito personale sul dispositivo corrente.",
    };
  }
  if (/configura sia l'indirizzo API|codice di accesso deve contenere|serverUrl non valido|parametri di connessione non validi/i.test(details)) {
    return {
      title: "Configurazione incompleta o non valida",
      action: "Apri Impostazioni > Connessione e controlla indirizzo LiveKit, indirizzo API e codice di accesso.",
    };
  }
  if (/API online.*\b(?:500|502|503|504)\b|bad gateway|gateway timeout|upstream connect error/i.test(details)) {
    return {
      title: "Servizio online temporaneamente indisponibile",
      action: "Il server HTTPS risponde, ma l'API o uno dei servizi interni non è pronto. Riprova tra poco e segnala l'ora dell'errore a chi gestisce INTERLUDE.",
    };
  }
  if (/API online non raggiungibile|servizio online non raggiungibile|archivio online non raggiungibile|timeout|scaduta/i.test(details)) {
    return {
      title: "Server non raggiungibile",
      action: "Controlla la connessione Internet, l'indirizzo del server e che i servizi INTERLUDE e LiveKit siano attivi.",
    };
  }
  if (/livekit|connessione a .*fallita|serverurl/i.test(details)) {
    return {
      title: "Connessione LiveKit non riuscita",
      action: "Controlla l'indirizzo LiveKit nelle impostazioni e verifica che il servizio accetti connessioni.",
    };
  }
  return {
    title: "Errore di connessione",
    action: "Verifica la connessione e le impostazioni del server. Se il problema continua, condividi i dettagli con chi gestisce INTERLUDE.",
  };
}

export function getOrCreateClientIdentity(
  storage: Pick<Storage, "getItem" | "setItem">,
  createId: () => string,
): { identity: string; persisted: boolean } {
  let saved: string | null = null;
  try {
    saved = storage.getItem("lc-identity");
  } catch {
    // Keep the rest of the client usable when browser storage is unavailable.
  }
  if (saved && /^lc-[a-zA-Z0-9-]{1,125}$/.test(saved)) {
    return { identity: saved, persisted: true };
  }
  const identity = `lc-${createId()}`;
  try {
    storage.setItem("lc-identity", identity);
    return { identity, persisted: true };
  } catch {
    return { identity, persisted: false };
  }
}

/** Adds the user's reaction, or removes it when they already reacted with that emoji. */
export function toggleReaction(reactions: Reaction[], emoji: string, userId: string): Reaction[] {
  const existing = reactions.find((r) => r.emoji === emoji);
  if (!existing) return [...reactions, { emoji, userIds: [userId] }];
  const userIds = existing.userIds.includes(userId)
    ? existing.userIds.filter((id) => id !== userId)
    : [...existing.userIds, userId];
  return reactions
    .map((r) => (r.emoji === emoji ? { ...r, userIds } : r))
    .filter((r) => r.userIds.length > 0);
}

/** Case-insensitive search over message text and thread replies. */
export function searchMessages(messages: Message[], query: string): Message[] {
  const q = query.trim().toLowerCase();
  if (!q) return messages;
  return messages.filter(
    (m) =>
      m.text.toLowerCase().includes(q) || m.thread.some((t) => t.text.toLowerCase().includes(q)),
  );
}

/** Deafening also mutes the microphone, like Discord; un-deafening restores the previous mic state. */
export function nextAudioState(
  state: { muted: boolean; deafened: boolean; mutedBeforeDeafen: boolean },
  action: "mute" | "deafen",
): { muted: boolean; deafened: boolean; mutedBeforeDeafen: boolean } {
  if (action === "mute") {
    // Un-muting while deafened also un-deafens.
    if (state.deafened) return { muted: false, deafened: false, mutedBeforeDeafen: false };
    return { ...state, muted: !state.muted };
  }
  if (state.deafened) {
    return { muted: state.mutedBeforeDeafen, deafened: false, mutedBeforeDeafen: false };
  }
  return { muted: true, deafened: true, mutedBeforeDeafen: state.muted };
}

/** Limite richiesto alla cattura schermo nella modalità corrente. */
export function shareQuality(mode: Mode, game: boolean, fps = 30): string {
  const height = game || mode === "ultra" ? 720 : 1080;
  return `${height}p/${fps}`;
}

/** Retains only supported frame-rate values from persisted or user-provided settings. */
export function normalizeShareFps(value: unknown): ShareFps {
  if (value === "15" || value === 15) return "15";
  if (value === "60" || value === 60) return "60";
  return "30";
}

export function normalizeTheme(value: unknown): Theme {
  return value === "light" ? "light" : "dark";
}

export function normalizeAccentColor(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#B7A1F3";
}

export function accentForeground(color: string): string {
  const normalized = normalizeAccentColor(color);
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  return luminance > 0.179 ? "#09090D" : "#F8F7FC";
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const second = parts.length > 1 ? (parts[1]?.[0] ?? "") : (parts[0]?.[1] ?? "");
  return (first + second).toUpperCase();
}

export function formatTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function slugifyChannel(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9àèéìòù_-]/g, "")
    .slice(0, 32);
}

/** Limita l'attesa dell'interfaccia. L'operazione nativa continua fino alla sua conclusione. */
export function withTimeout<T>(operation: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), milliseconds);
    operation.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Normalizza l'indirizzo LiveKit; la stringa vuota seleziona il server locale. */
export function normalizeServerUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (!/^wss?:\/\//.test(trimmed) || /\s/.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    return url.hostname && !url.hash ? trimmed : null;
  } catch {
    return null;
  }
}

export function shouldSeedLocalDirectory(apiUrl: string, accessCode: string): boolean {
  return !apiUrl.trim() && !accessCode.trim();
}
