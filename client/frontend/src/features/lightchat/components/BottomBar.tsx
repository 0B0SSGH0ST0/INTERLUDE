import { Gamepad2, Mic, MicOff, MonitorUp, Sparkles, Volume2, VolumeX, Zap } from "lucide-react";

import { cn } from "@/lib/utils";

import { useLightChat } from "../store";
import { IconButton, Tip } from "./ui";

export function BottomBar() {
  const {
    servers,
    mode,
    audio,
    ticks,
    share,
    game,
    voiceChannelId,
    toggleMode,
    toggleMute,
    toggleDeafen,
    toggleGame,
    setDialog,
  } = useLightChat();
  const ultra = mode === "ultra";
  const voiceChannel = servers.flatMap((server) => server.channels).find((channel) => channel.id === voiceChannelId);
  const voiceServer = servers.find((server) => server.channels.some((channel) => channel.id === voiceChannelId));
  const micLabel = audio.muted ? "Riattiva microfono" : "Disattiva microfono";
  const deafenLabel = audio.deafened ? "Riattiva audio" : "Disattiva audio (casse)";
  const shareLabel = share ? "Condivisione attiva: gestisci" : "Condividi schermo";

  return (
    <footer className="lc-bottom-bar shrink-0" aria-label="Studio audio">
      <div className="lc-call-summary" aria-live="polite">
        <span className={cn("lc-call-indicator", voiceChannel && "is-connected")} aria-hidden="true">
          <span className="lc-audio-bars"><i /><i /><i /><i /></span>
        </span>
        <span className="min-w-0">
          <span className="lc-audio-eyebrow">{voiceChannel ? "IN DIRETTA" : "STUDIO AUDIO"}</span>
          <strong>{voiceChannel ? "Sessione attiva" : "Pronto quando vuoi"}</strong>
          <small className="block truncate">
            {voiceChannel ? `${voiceServer?.name ?? "Spazio"} · ${voiceChannel.name}` : "Scegli un canale vocale per iniziare"}
          </small>
        </span>
      </div>

      <div className="lc-control-dock">
        <Tip
          label={
            ultra
              ? "Ultra: massima leggerezza. Clicca per Qualità."
              : "Qualità: effetti visivi attivi. Clicca per Ultra."
          }
        >
          <button
            type="button"
            onClick={toggleMode}
            aria-label={`Modalità prestazioni: ${ultra ? "Ultra" : "Qualità"}. Passa a ${ultra ? "Qualità" : "Ultra"}`}
            className="lc-mode-button"
          >
            <span
              key={ticks.mode}
              className={cn("inline-flex", ticks.mode > 0 && "lc-mode-spin")}
              onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-mode-spin")}
            >
              {ultra ? (
                <Zap className="h-4 w-4 text-idle" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 text-accent-text" aria-hidden="true" />
              )}
            </span>
            {ultra ? "Ultra" : "Qualità"}
          </button>
        </Tip>

        <span className="lc-control-divider" aria-hidden="true" />

        <Tip label={micLabel}>
          <IconButton label={micLabel} aria-pressed={audio.muted} danger={audio.muted} onClick={toggleMute}>
            <span
              key={ticks.mute + ticks.deafen}
              className={cn("inline-flex", ticks.mute + ticks.deafen > 0 && "lc-pop")}
              onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-pop")}
            >
              {audio.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </span>
          </IconButton>
        </Tip>

        <Tip label={deafenLabel}>
          <IconButton
            label={deafenLabel}
            aria-pressed={audio.deafened}
            danger={audio.deafened}
            onClick={toggleDeafen}
          >
            <span
              key={ticks.deafen}
              className={cn("inline-flex", ticks.deafen > 0 && "lc-pop")}
              onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-pop")}
            >
              {audio.deafened ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </span>
          </IconButton>
        </Tip>

        <Tip label={share ? `Stai condividendo: ${share.label}` : "Condividi schermo o finestra"}>
          <IconButton
            label={shareLabel}
            aria-pressed={share !== null}
            active={share !== null}
            onClick={() => setDialog("share")}
          >
            <MonitorUp className="h-4 w-4" />
          </IconButton>
        </Tip>

        <Tip
          label={
            game
              ? "Modalità gioco attiva. La condivisione è limitata a 720p."
              : "Attiva la modalità gioco per limitare la condivisione a 720p."
          }
        >
          <button
            type="button"
            onClick={toggleGame}
            aria-pressed={game}
            aria-label={
              game
                ? "Modalità gioco attiva. Disattiva il limite di 720p"
                : "Attiva modalità gioco con limite di 720p"
            }
            className={cn("lc-game-button", game && "is-active")}
          >
            <Gamepad2 className="h-4 w-4" aria-hidden="true" />
            {game && <span>Gioco</span>}
          </button>
        </Tip>
      </div>
    </footer>
  );
}
