import type { Message, Mode, NoiseLevel, Reaction } from "./types";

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

/** Noise suppression engine actually in use, given the setting, the mode and a detected game. */
export function effectiveNoise(noise: NoiseLevel, mode: Mode, game: boolean): string {
  if (noise === "off") return "Disattivata";
  if (noise === "rnnoise") return "RNNoise";
  if (noise === "dfn3") return game ? "RNNoise" : "DeepFilterNet 3";
  return mode === "quality" && !game ? "DeepFilterNet 3" : "RNNoise";
}

/** Limite richiesto alla cattura schermo nella modalità corrente. */
export function shareQuality(mode: Mode, game: boolean, fps = 30): string {
  const height = game || mode === "ultra" ? 720 : 1080;
  return `${height}p/${fps}`;
}

/** What the governor reduced when a game is in the foreground, shown in the gaming tooltip. */
export function gamingReductions(input: {
  modeBeforeGame: Mode;
  autoUltra: boolean;
  noise: NoiseLevel;
  sharing: boolean;
}): string[] {
  const out: string[] = [];
  const wasQuality = input.modeBeforeGame === "quality";
  if (wasQuality && input.autoUltra) out.push("Modalità passata da ✨ Qualità a ⚡ Ultra");
  const usedDfn = input.noise === "dfn3" || (input.noise === "auto" && wasQuality);
  if (usedDfn) out.push("Noise suppression: DeepFilterNet 3 → RNNoise");
  if (wasQuality) out.push("Compressore voce disattivato");
  out.push(
    input.sharing
      ? "Condivisione schermo limitata a 720p"
      : "Condivisione schermo: massimo 720p",
  );
  out.push("Priorità del processo ridotta (sotto il normale)");
  return out;
}

/** Parameters of the two performance modes (brief, section 5). */
export const MODE_SPEC: { label: string; ultra: string; quality: string }[] = [
  { label: "Screen share max", ultra: "1080p/30", quality: "2160p/60" },
  { label: "Noise suppression", ultra: "RNNoise", quality: "DeepFilterNet 3" },
  { label: "Compressore voce", ultra: "No", quality: "Sì (2:1, −20 dBFS)" },
  { label: "Bitrate Opus", ultra: "32 kbps", quality: "64 kbps" },
  { label: "Sfocatura sfondi", ultra: "Off (sfondi opachi)", quality: "On" },
  { label: "Animazioni continue", ultra: "Off", quality: "On (in pausa se nascosta)" },
];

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
