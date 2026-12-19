import { MonitorPlay, X } from "lucide-react";
import { useEffect, useState } from "react";

import { useLightChat } from "../store";
import { btnGhost, IconButton } from "./ui";

interface ScreenFrame {
  trackSid: string;
  participantIdentity: string;
  participantName: string;
  dataUrl: string;
}

type Listen = <T>(event: string, handler: (event: { payload: T }) => void) => Promise<() => void>;

/** Mostra le condivisioni remote ricevute dal client desktop. */
export function ScreenSharePanel() {
  const { voiceChannelId } = useLightChat();
  const [frames, setFrames] = useState<Record<string, ScreenFrame>>({});
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    setFrames({});
    setSelected(null);
    const listen = (window as unknown as { __TAURI__?: { event?: { listen: Listen } } }).__TAURI__?.event?.listen;
    if (!voiceChannelId || !listen) return;
    let disposed = false;
    const cleanup: (() => void)[] = [];
    const register = (unsubscribe: () => void) => {
      if (disposed) unsubscribe();
      else cleanup.push(unsubscribe);
    };
    void listen<ScreenFrame>("lightchat-screen-frame", ({ payload }) => {
      if (disposed || !payload || typeof payload.trackSid !== "string" ||
        typeof payload.dataUrl !== "string" || !payload.dataUrl.startsWith("data:image/jpeg;base64,")) return;
      setFrames((current) => ({ ...current, [payload.trackSid]: payload }));
    }).then(register).catch((error) => console.warn("Condivisione remota non disponibile", error));
    void listen<{ trackSid: string }>("lightchat-screen-ended", ({ payload }) => {
      if (disposed || !payload || typeof payload.trackSid !== "string") return;
      setFrames((current) => {
        const next = { ...current };
        delete next[payload.trackSid];
        return next;
      });
      setSelected((current) => current === payload.trackSid ? null : current);
    }).then(register).catch((error) => console.warn("Stato condivisione non disponibile", error));
    return () => {
      disposed = true;
      cleanup.forEach((unsubscribe) => unsubscribe());
    };
  }, [voiceChannelId]);

  const shares = Object.values(frames);
  const current = selected ? frames[selected] : undefined;
  if (!shares.length) return null;
  return (
    <section aria-label="Schermi condivisi" className="lc-screen-share shrink-0 border-b border-glass bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <MonitorPlay className="h-4 w-4 text-online" aria-hidden="true" />
        <span className="lc-audio-eyebrow">IN DIRETTA · SCHERMI</span>
        {shares.map((share) => (
          <button key={share.trackSid} type="button" className={btnGhost}
            aria-pressed={selected === share.trackSid}
            onClick={() => setSelected(selected === share.trackSid ? null : share.trackSid)}>
            {share.participantName || share.participantIdentity}
          </button>
        ))}
        {current && <IconButton label="Chiudi anteprima" onClick={() => setSelected(null)}><X className="h-4 w-4" /></IconButton>}
      </div>
      {current && <img src={current.dataUrl} alt={`Schermo di ${current.participantName || current.participantIdentity}`}
        className="mx-auto mt-2 max-h-[45vh] w-full rounded-md bg-background object-contain" />}
    </section>
  );
}
