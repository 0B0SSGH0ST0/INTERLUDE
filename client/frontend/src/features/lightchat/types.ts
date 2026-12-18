export type Mode = "ultra" | "quality";
export type Status = "online" | "idle" | "dnd" | "invisible";
export type ChannelKind = "text" | "voice";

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

export interface ThreadReply {
  id: string;
  authorId: string;
  text: string;
  time: string;
  fresh: boolean;
}

export interface Message extends ThreadReply {
  replyTo: string | null;
  reactions: Reaction[];
  thread: ThreadReply[];
}

export interface Channel {
  id: string;
  name: string;
  kind: ChannelKind;
  muted: boolean;
  unread: number;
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

export type NoiseLevel = "auto" | "off" | "rnnoise" | "dfn3";

export interface Settings {
  inputDevice: string;
  outputDevice: string;
  inputVolume: number;
  outputVolume: number;
  noise: NoiseLevel;
  pushToTalk: boolean;
  pttKey: string;
  camera: string;
  cameraPreview: boolean;
  shareFps: "30" | "60";
  systemAudio: boolean;
  autoUltra: boolean;
  toasts: boolean;
  sounds: boolean;
  mentionsOnly: boolean;
}

export interface ShareState {
  kind: "screen" | "window";
  label: string;
  audio: boolean;
}

export type DialogName =
  | "createServer"
  | "createChannel"
  | "invite"
  | "profile"
  | "settings"
  | "share";

export type SettingsTab = "audio" | "video" | "mode" | "notifications";
