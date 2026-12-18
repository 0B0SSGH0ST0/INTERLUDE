import { Gamepad2, Mic, MicOff, MonitorUp, Settings, Sparkles, Volume2, VolumeX, Zap } from "lucide-react";

import { cn } from "@/lib/utils";

import { gamingReductions } from "../logic";
import { useLightChat } from "../store";
import { Avatar, IconButton, Tip, statusLabel } from "./ui";

export function BottomBar() {
  const {
    me,
    mode,
    audio,
    ticks,
    share,
    game,
    modeBeforeGame,
    settings,
    toggleMode,
    toggleMute,
    toggleDeafen,
    toggleGame,
    setDialog,
    openSettings,
  } = useLightChat();
  const ultra = mode === "ultra";
  const reductions = gamingReductions({
    modeBeforeGame,
    autoUltra: settings.autoUltra,
    noise: settings.noise,
    sharing: share !== null,
  });
  const micLabel = audio.muted ? "Riattiva microfono" : "Disattiva microfono";
  const deafenLabel = audio.deafened ? "Riattiva audio" : "Disattiva audio (casse)";
  const shareLabel = share ? "Condivisione attiva: gestisci" : "Condividi schermo";

  return (
    <footer
      className="flex h-[48px] shrink-0 items-center gap-1.5 border-t border-glass bg-rail px-3"
      aria-label="Profilo e controlli"
    >
      <Tip label="Modifica profilo">
        <button
          type="button"
          onClick={() => setDialog("profile")}
          aria-label={`Profilo: ${me.name}, ${statusLabel(me.status)}. Modifica`}
          className="flex h-10 w-[200px] items-center gap-2.5 rounded-md px-1.5 text-left hover:bg-surface"
        >
          <Avatar user={me} size={30} showStatus />
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold">{me.name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {me.statusText || statusLabel(me.status)}
            </span>
          </span>
        </button>
      </Tip>

      <span className="mx-1 h-6 w-px bg-surface" aria-hidden="true" />

      <Tip
        label={
          ultra
            ? "Ultra: massima leggerezza, niente sfocatura. Clicca per Qualità."
            : "Qualità: sfocatura e animazioni attive. Clicca per Ultra."
        }
      >
        <button
          type="button"
          onClick={toggleMode}
          aria-label={`Modalità prestazioni: ${ultra ? "Ultra" : "Qualità"}. Passa a ${ultra ? "Qualità" : "Ultra"}`}
          className="flex h-8 items-center gap-1.5 rounded-md bg-surface px-2.5 font-medium hover:bg-primary-hover"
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
          game ? (
            <div>
              <p className="font-semibold">Gioco in primo piano: carico ridotto</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {reductions.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <p className="mt-1">Clicca per simulare la chiusura del gioco.</p>
            </div>
          ) : (
            "Nessun gioco rilevato, nulla è stato ridotto. Clicca per simulare un gioco."
          )
        }
      >
        <button
          type="button"
          onClick={toggleGame}
          aria-pressed={game}
          aria-label={
            game
              ? `Gaming mode attivo. Ridotto: ${reductions.join("; ")}. Simula chiusura del gioco`
              : "Gaming mode non attivo. Simula un gioco in primo piano"
          }
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-2",
            game ? "bg-surface font-medium text-online" : "text-muted-foreground hover:bg-surface",
          )}
        >
          <Gamepad2 className="h-4 w-4" aria-hidden="true" />
          {game && <span className="text-xs">Gaming</span>}
        </button>
      </Tip>

      <div className="flex-1" />

      <Tip label="Impostazioni">
        <IconButton label="Impostazioni" onClick={() => openSettings("audio")}>
          <Settings className="h-4 w-4" />
        </IconButton>
      </Tip>
    </footer>
  );
}
