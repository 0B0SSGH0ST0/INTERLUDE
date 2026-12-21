import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/features/lightchat/logic.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const logic = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("voice errors explain desktop, audio and server failures", () => {
  assert.match(logic.describeVoiceError("desktop", false), /Windows/);
  assert.match(logic.describeVoiceError("CPAL: input device unavailable", false), /microfono/);
  assert.match(logic.describeVoiceError("errore audio: nessun dispositivo di input audio disponibile", true), /microfono/);
  assert.match(logic.describeVoiceError("connection timeout", false), /server sul tuo PC/);
  assert.match(logic.describeVoiceError("connection timeout", true), /connessione al server/);
  assert.match(logic.describeVoiceError("API online (401): codice di accesso non valido", true), /codice di accesso/);
  assert.match(logic.describeVoiceError("API online: richiesta rifiutata (502)", true), /servizio INTERLUDE non risponde/);
  assert.match(logic.describeVoiceError("API online non raggiungibile", true), /indirizzo API/);
  assert.match(logic.describeVoiceError("audio input: Access denied", true), /Privacy e sicurezza.*Microfono/);
  assert.match(logic.describeVoiceError("la chat privata accetta solo il tuo invito personale", true), /invito personale/);
  assert.match(logic.describeVoiceError("LiveKit 403 Forbidden", true), /server ha rifiutato/);
});

test("chat errors identify a problem type and actionable next step", () => {
  assert.deepEqual(
    logic.describeChatError("API online (401): codice di accesso non valido"),
    {
      title: "Codice di accesso non valido",
      action: "Apri Impostazioni > Connessione e verifica il codice di accesso fornito dall'amministratore.",
    },
  );
  assert.match(logic.describeChatError("connessione scaduta").title, /Server non raggiungibile/);
  assert.match(logic.describeChatError("API online: richiesta rifiutata (502)").title, /temporaneamente indisponibile/);
  assert.match(logic.describeChatError("connessione a LiveKit fallita").title, /LiveKit/);
  assert.match(logic.describeChatError("codice invito errato o già utilizzato").title, /invito|chat privata/i);
  assert.match(logic.describeChatError("LiveKit 403 Forbidden").title, /stanza rifiutato/);
  assert.match(logic.describeChatError("errore sconosciuto").action, /condividi i dettagli/);
});

test("direct-chat identity survives app restarts and reports unavailable storage", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const first = logic.getOrCreateClientIdentity(storage, () => "first-id");
  const reopened = logic.getOrCreateClientIdentity(storage, () => "new-id");
  assert.deepEqual(first, { identity: "lc-first-id", persisted: true });
  assert.deepEqual(reopened, first);

  const unavailable = logic.getOrCreateClientIdentity({
    getItem: () => null,
    setItem: () => { throw new Error("storage disabled"); },
  }, () => "temporary-id");
  assert.deepEqual(unavailable, { identity: "lc-temporary-id", persisted: false });
});

test("reaction toggles one user without removing other users", () => {
  const first = logic.toggleReaction([], "👍", "a");
  const second = logic.toggleReaction(first, "👍", "b");
  assert.deepEqual(logic.toggleReaction(second, "👍", "a"), [{ emoji: "👍", userIds: ["b"] }]);
  assert.deepEqual(logic.toggleReaction(first, "👍", "a"), []);
});

test("deafen restores the previous microphone setting", () => {
  const original = { muted: true, deafened: false, mutedBeforeDeafen: false };
  const deafened = logic.nextAudioState(original, "deafen");
  assert.deepEqual(deafened, { muted: true, deafened: true, mutedBeforeDeafen: true });
  assert.deepEqual(logic.nextAudioState(deafened, "deafen"), original);
  assert.deepEqual(logic.nextAudioState(deafened, "mute"), {
    muted: false, deafened: false, mutedBeforeDeafen: false,
  });
});

test("screen sharing uses the selected limit and frame rate", () => {
  assert.equal(logic.shareQuality("ultra", false, 15), "720p/15");
  assert.equal(logic.shareQuality("quality", false, 30), "1080p/30");
  assert.equal(logic.shareQuality("quality", true, 60), "720p/60");
  assert.equal(logic.shareQuality("quality", false, 60), "1080p/60");
});

test("screen share settings retain 60 fps and safely normalize unsupported values", () => {
  assert.equal(logic.normalizeShareFps("60"), "60");
  assert.equal(logic.normalizeShareFps(60), "60");
  assert.equal(logic.normalizeShareFps("15"), "15");
  assert.equal(logic.normalizeShareFps("120"), "30");
});

test("theme and accent settings safely normalize persisted values", () => {
  assert.equal(logic.normalizeTheme("light"), "light");
  assert.equal(logic.normalizeTheme("unknown"), "dark");
  assert.equal(logic.normalizeAccentColor("#c46a52"), "#c46a52");
  assert.equal(logic.normalizeAccentColor("red"), "#B7A1F3");
  assert.equal(logic.accentForeground("#ffffff"), "#09090D");
  assert.equal(logic.accentForeground("#000000"), "#F8F7FC");
});

test("search includes thread replies and ignores case", () => {
  const messages = [
    { text: "Ciao", thread: [{ text: "Ci vediamo domani" }] },
    { text: "Buonasera", thread: [] },
  ];
  assert.deepEqual(logic.searchMessages(messages, " DOMANI "), [messages[0]]);
  assert.deepEqual(logic.searchMessages(messages, ""), messages);
});

test("channel names are normalized and limited", () => {
  assert.equal(logic.slugifyChannel("  Caffè & chat  "), "caffè--chat");
  assert.equal(logic.slugifyChannel("a".repeat(50)).length, 32);
});

test("connection wait returns results and propagates errors", async () => {
  assert.equal(await logic.withTimeout(Promise.resolve("ok"), 100, "timeout"), "ok");
  await assert.rejects(logic.withTimeout(Promise.reject(new Error("failed")), 100, "timeout"), /failed/);
});

test("connection wait ends when the deadline expires", async () => {
  await assert.rejects(logic.withTimeout(new Promise(() => {}), 5, "timeout"), /timeout/);
});

test("server address accepts WebSocket URLs and defaults to local", () => {
  assert.equal(logic.normalizeServerUrl("  "), "");
  assert.equal(logic.normalizeServerUrl(" ws://localhost:7880 "), "ws://localhost:7880");
  assert.equal(logic.normalizeServerUrl("wss://example.test"), "wss://example.test");
  assert.equal(logic.normalizeServerUrl("http://localhost:7880"), null);
  assert.equal(logic.normalizeServerUrl("ws://"), null);
  assert.equal(logic.normalizeServerUrl("ws://local host"), null);
});

test("online mode never reseeds the authoritative directory from stale local cache", () => {
  assert.equal(logic.shouldSeedLocalDirectory("", ""), true);
  assert.equal(logic.shouldSeedLocalDirectory("https://chat.example.test", "access-code"), false);
  assert.equal(logic.shouldSeedLocalDirectory("", "partial-configuration"), false);
});
