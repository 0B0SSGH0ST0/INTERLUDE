import type { Settings } from "./types";

export const ME = "me";

export const AVATAR_COLORS = ["#677d3c", "#b96c4b", "#597c76", "#bc8a45", "#88749f", "#54789a"];

export const QUICK_EMOJI = ["👍", "❤️", "😂", "🔥", "🎮", "👀"];

export const INITIAL_SETTINGS: Settings = {
  theme: "dark",
  accentColor: "#b58aff",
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
