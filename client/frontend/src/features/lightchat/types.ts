export type Mode = "ultra" | "quality";
export type Theme = "dark" | "light";
export type Status = "online" | "idle" | "dnd" | "invisible";
export type ChannelKind = "text" | "voice";
export type ShareFps = "15" | "30" | "60";

export interface User {
  id: string;
  name: string;
  color: string;
  status: Status;
}

export interface Profile {
  name: string;
  color: string;
  status: Status;
  statusText: string;
}

export interface Reaction {
  emoji: string;
  userIds: string[];
}

export interface ReplyPreview {
  authorName: string;
  text: string;
}

export interface ThreadReply {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  time: string;
  timestampMs: number;
  fresh?: boolean;
}

export interface Message extends ThreadReply {
  replyTo: string | null;
  replyPreview: ReplyPreview | null;
  reactions: Reaction[];
  thread: ThreadReply[];
}

/** Wire format produced by the Rust `protocol::Message`. */
export interface WireMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  timestampMs: number;
  replyTo?: string | null;
  replyPreview?: ReplyPreview | null;
  reactions?: Reaction[];
  thread?: WireThreadReply[];
}

export interface WireThreadReply {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  timestampMs: number;
}

/** Wire format produced by the Rust `protocol::ChatUpdate`. */
export interface WireUpdate {
  messages: WireMessage[];
  typing: string[];
  servers: WireServer[];
  invites: WireInvite[];
  connected: boolean;
  revision: number;
  cloudEnabled: boolean;
  cloudConnected: boolean;
}

export interface WireChannel {
  id: string;
  serverId: string;
  name: string;
  kind: ChannelKind;
  room: string;
  description: string;
}

export interface WireServer {
  id: string;
  name: string;
  color: string;
  channels: WireChannel[];
}

export interface WireInvite {
  serverId: string;
  channelId: string;
  room: string;
  serverName: string;
  channelName: string;
}

export interface Channel {
  id: string;
  name: string;
  kind: ChannelKind;
  room?: string;
  description?: string;
  muted: boolean;
  unread: number;
  /** Per-chat bearer credential; only the two registered participants receive one. */
  directToken?: string;
}

export interface Server {
  id: string;
  name: string;
  color: string;
  muted: boolean;
  channels: Channel[];
}

export type ToastTone = "info" | "success" | "error";

export interface Toast {
  id: string;
  title: string;
  body: string;
  tone: ToastTone;
}

export interface AudioDeviceInfo {
  name: string;
  kind: "input" | "output";
}

export interface WireVoicePeer {
  identity: string;
  name: string;
  speaking: boolean;
  local: boolean;
  volume: number;
}

export interface Settings {
  theme: Theme;
  accentColor: string;
  serverUrl: string;
  apiUrl: string;
  accessCode: string;
  inputDevice: string;
  outputDevice: string;
  inputVolume: number;
  outputVolume: number;
  pushToTalk: boolean;
  pttKey: string;
  shareFps: ShareFps;
  toasts: boolean;
  sounds: boolean;
  mentionsOnly: boolean;
}

export interface ShareState {
  kind: "screen" | "window";
  label: string;
  audio: boolean;
  fps: number;
  maxHeight: number;
}

/** Sorgente di condivisione schermo/finestra esposta dal backend. */
export interface ShareSourceInfo {
  id: string;
  title: string;
  kind: "screen" | "window";
}

export type DialogName =
  | "createServer"
  | "createChannel"
  | "invite"
  | "profile"
  | "settings"
  | "share"
  | "directMessage";

export type SettingsTab = "general" | "appearance" | "connection" | "audio" | "video" | "mode" | "notifications";
