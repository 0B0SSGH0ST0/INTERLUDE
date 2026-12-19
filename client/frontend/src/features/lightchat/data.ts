import type { Message, Server, Settings, User } from "./types";

export const ME = "me";

export const AVATAR_COLORS = ["#4752c4", "#2d7d46", "#a8324a", "#8a5a00", "#7a3fb0", "#1f6f8b"];

export const QUICK_EMOJI = ["👍", "❤️", "😂", "🔥", "🎮", "👀"];

export const USERS: Record<string, User> = {
  giulia: { id: "giulia", name: "Giulia", color: "#a8324a", status: "online" },
  marco: { id: "marco", name: "Marco", color: "#2d7d46", status: "online" },
  sara: { id: "sara", name: "Sara", color: "#7a3fb0", status: "idle" },
  tommy: { id: "tommy", name: "Tommy", color: "#8a5a00", status: "dnd" },
  elena: { id: "elena", name: "Elena", color: "#1f6f8b", status: "online" },
};

const ch = (id: string, name: string, kind: "text" | "voice", unread = 0) => ({
  id,
  name,
  kind,
  muted: false,
  unread,
});

export const INITIAL_SERVERS: Server[] = [
  {
    id: "tana",
    name: "La Tana",
    color: "#4752c4",
    muted: false,
    channels: [
      ch("tana-general", "general", "text"),
      ch("tana-offtopic", "off-topic", "text", 2),
      ch("tana-voice", "voice", "voice"),
      ch("tana-gaming", "gaming", "voice"),
    ],
  },
  {
    id: "rust",
    name: "Rust Devs",
    color: "#8a5a00",
    muted: false,
    channels: [
      ch("rust-general", "general", "text"),
      ch("rust-tauri", "tauri", "text"),
      ch("rust-standup", "standup", "voice"),
    ],
  },
  {
    id: "raid",
    name: "Raid del Venerdì",
    color: "#2d7d46",
    muted: false,
    channels: [ch("raid-general", "general", "text"), ch("raid-voice", "voice", "voice")],
  },
];

export const INITIAL_VOICE: Record<string, string[]> = {
  "tana-voice": ["giulia", "marco"],
  "tana-gaming": ["sara", "tommy", "elena"],
  "rust-standup": [],
  "raid-voice": [],
};

const msg = (
  id: string,
  authorId: string,
  time: string,
  text: string,
  extra: Partial<Message> = {},
): Message => ({
  id,
  authorId,
  authorName: "",
  time,
  timestampMs: 0,
  text,
  replyTo: null,
  replyPreview: null,
  reactions: [],
  thread: [],
  fresh: false,
  ...extra,
});

export const INITIAL_MESSAGES: Record<string, Message[]> = {
  "tana-general": [
    msg("m1", "giulia", "20:41", "Stasera ranked? Io ci sono dalle 21:30."),
    msg("m2", "marco", "20:42", "Presente. Stavolta però niente rush B al primo round 😅", {
      reactions: [{ emoji: "😂", userIds: ["giulia", "sara"] }],
    }),
    msg("m3", ME, "20:44", "Ci sono anch'io. Provo LightChat in modalità Ultra mentre giochiamo."),
    msg("m4", "sara", "20:45", "Com'è l'audio rispetto a prima? Ieri sentivo la tua tastiera.", {
      replyTo: "m3",
      thread: [
        {
          id: "m4-t1",
          authorId: ME,
          authorName: "Tu",
          time: "20:46",
          timestampMs: 0,
          text: "Con la riduzione del rumore attiva la tastiera sparisce quasi del tutto.",
          fresh: false,
        },
        {
          id: "m4-t2",
          authorId: "sara",
          authorName: "Sara",
          time: "20:47",
          timestampMs: 0,
          text: "Ottimo, allora stasera faccio da cavia per l'eco.",
          fresh: false,
        },
      ],
    }),
    msg("m5", "tommy", "20:49", "Io arrivo tardi, tenetemi un posto in squadra.", {
      reactions: [{ emoji: "👍", userIds: [ME, "marco"] }],
    }),
    msg("m6", "elena", "20:52", "Qualcuno condivide lo schermo per rivedere la partita di ieri?"),
    msg("m7", ME, "20:53", "Lo faccio io dopo la prima partita, in 1080p.", {
      replyTo: "m6",
      reactions: [{ emoji: "🔥", userIds: ["elena"] }],
    }),
  ],
  "tana-offtopic": [
    msg("o1", "marco", "18:10", "Ho finalmente montato la scrivania nuova."),
    msg("o2", "elena", "18:12", "Foto o non è successo."),
    msg("o3", "marco", "18:20", "Dopo cena, promesso."),
  ],
  "rust-general": [
    msg("r1", "elena", "10:02", "Qualcuno ha già provato Tauri 2 con WebView2 di sistema?"),
    msg("r2", "tommy", "10:05", "Sì, il pacchetto resta piccolo perché non include un browser."),
    msg("r3", ME, "10:09", "Confermo. Il grosso del lavoro è tenere bassa la RAM in idle."),
  ],
  "rust-tauri": [
    msg("t1", "sara", "09:30", "Promemoria: niente unwrap() nel codice di produzione."),
  ],
  "raid-general": [],
};

export const INPUT_DEVICES = ["Microfono predefinito", "Blue Yeti USB", "Cuffie HyperX (mic)"];
export const OUTPUT_DEVICES = ["Altoparlanti predefiniti", "Cuffie HyperX", "Monitor HDMI"];
export const CAMERAS = ["Nessuna videocamera", "Logitech C920", "Webcam integrata"];

export const SHARE_SOURCES = {
  screen: ["Schermo 1 — 2560×1440", "Schermo 2 — 1920×1080"],
  window: ["Editor di codice", "Browser", "Replay partita"],
};

export const INITIAL_SETTINGS: Settings = {
  serverUrl: "",
  apiUrl: "",
  accessCode: "",
  inputDevice: "Microfono predefinito",
  outputDevice: "Altoparlanti predefiniti",
  inputVolume: 80,
  outputVolume: 100,
  noise: "auto",
  pushToTalk: false,
  pttKey: "F8",
  camera: "Nessuna videocamera",
  cameraPreview: false,
  shareFps: "30",
  systemAudio: false,
  autoUltra: true,
  toasts: true,
  sounds: true,
  mentionsOnly: false,
};

/** Canned replies used to simulate other people answering. */
export const CANNED_REPLIES = [
  "Perfetto, ci sto.",
  "Ahah, vediamo come va stasera.",
  "Ricevuto 👍",
  "Aspetta, entro in vocale e ne parliamo.",
  "Ottima idea, facciamo così.",
];
