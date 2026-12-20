import type { Settings } from "./types";

export const ME = "me";

export const AVATAR_COLORS = ["#9275DE", "#A78BFA", "#B7A1F3", "#E6DFFA", "#F8F7FC", "#B8B3C5"];

export const QUICK_EMOJI = ["👍", "❤️", "😂", "🔥", "🎮", "👀"];

export const INITIAL_SETTINGS: Settings = {
  theme: "dark",
  accentColor: "#B7A1F3",
  serverUrl: "",
  apiUrl: "",
  accessCode: "",
  inputDevice: "Microfono predefinito",
  outputDevice: "Altoparlanti predefiniti",
  inputVolume: 80,
  outputVolume: 100,
  pushToTalk: false,
  pttKey: "F8",
  shareFps: "30",
  toasts: true,
  sounds: true,
  mentionsOnly: false,
};
