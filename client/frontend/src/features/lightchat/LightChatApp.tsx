import { Search, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";

import { Ambient } from "./components/Ambient";
import { AppContextMenu } from "./components/AppContextMenu";
import { Avatar } from "./components/ui";
import { BottomBar } from "./components/BottomBar";
import { ChannelColumn } from "./components/ChannelColumn";
import { ChatArea } from "./components/ChatArea";
import { Dialogs } from "./components/Dialogs";
import { ServerRail } from "./components/ServerRail";
import { ServerOverview } from "./components/ServerOverview";
import { ScreenSharePanel } from "./components/ScreenSharePanel";
import { ThreadPanel } from "./components/ThreadPanel";
import { Toasts } from "./components/Toasts";
import { LightChatProvider, useLightChat } from "./store";
import { ME } from "./data";

function TopBar() {
  const {
    server,
    channel,
    serverPage,
    connected,
    cloudEnabled,
    cloudConnected,
    getUser,
    setDialog,
    openSettings,
    openSearch,
  } = useLightChat();
  const me = getUser(ME);
  const connectionLabel = connected ? "Chat connessa" : "Chat offline";
  const connectionDescription = cloudEnabled
    ? `${connectionLabel}; archivio ${cloudConnected ? "online" : "offline"}`
    : connected ? "Chat collegata a LiveKit" : "In attesa della connessione LiveKit";

  return (
    <header className="lc-topbar">
      <div className="lc-brand" aria-label="LightChat">
        <span className="lc-brand-icon">
          <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
            <path d="M7 8.5A4.5 4.5 0 0 1 11.5 4h9A4.5 4.5 0 0 1 25 8.5v10a4.5 4.5 0 0 1-4.5 4.5H17l-5 5v-5h-.5A4.5 4.5 0 0 1 7 18.5v-10Z" />
            <path d="M12 14h2l2-4 3 9 2-5h1" />
          </svg>
        </span>
        <span className="lc-brand-copy">
          <strong>LightChat</strong>
          <small>idee in movimento</small>
        </span>
      </div>
      <span className="lc-topbar-rule" aria-hidden="true" />
      <ServerRail />
      <div className="lc-location">
        <span>ORA IN</span>
        <strong>{serverPage ? "Il tuo spazio" : channel?.name ?? "Scegli una stanza"}</strong>
        <small>{server?.name ?? "Seleziona uno spazio"}</small>
      </div>
      <div className="lc-topbar-spacer" />
      <span
        className="lc-network-state"
        title={connectionDescription}
        role="status"
      >
        <span className={connected ? "lc-network-dot is-online" : "lc-network-dot"} aria-hidden="true" />
        {connectionLabel}
      </span>
      <button type="button" className="lc-search-button" onClick={openSearch} aria-label="Cerca messaggi">
        <Search className="h-4 w-4" aria-hidden="true" />
        <span>Cerca</span>
        <kbd>Ctrl F</kbd>
      </button>
      <button
        type="button"
        className="lc-profile-button"
        onClick={() => setDialog("profile")}
        aria-label={`Profilo: ${me.name}. Modifica`}
      >
        <Avatar user={me} size={32} showStatus />
        <span>{me.name}</span>
      </button>
      <button
        type="button"
        className="lc-settings-button"
        onClick={() => openSettings("general")}
        aria-label="Impostazioni"
        title="Impostazioni"
      >
        <Settings className="h-4 w-4" aria-hidden="true" />
      </button>
    </header>
  );
}

function Shell() {
  const { mode, serverPage, desktopAvailable, settings, openSettings } = useLightChat();
  const localConnection = !settings.serverUrl.trim() && !settings.apiUrl.trim();
  return (
    <div className="h-dvh min-w-0 overflow-hidden">
      <div className="lc-backdrop flex h-full min-w-0 flex-col overflow-hidden">
        <TopBar />
        {(!desktopAvailable || localConnection) && (
          <div className="flex shrink-0 items-center gap-3 border-b border-border bg-surface px-4 py-2 text-xs text-muted-foreground" role="status">
            <p className="min-w-0 flex-1">
              {desktopAvailable
                ? "Modalità locale. Per chiamare amici su altri PC, configura il server condiviso."
                : "Anteprima nel browser: i menu del browser (Indietro, Aggiorna e simili) sono controllati dal browser. Per usare LightChat come app e il microfono, installa e apri il client Windows."}
            </p>
            {desktopAvailable && <button type="button" className="shrink-0 font-semibold text-primary underline" onClick={() => openSettings("connection")}>Configura server</button>}
          </div>
        )}
        <div className="lc-workspace">
          <ChannelColumn />
          <main className="lc-stage relative flex min-w-0 flex-1">
            {mode === "quality" && <Ambient />}
            <div className="relative z-10 flex min-w-0 flex-1 flex-col">
              <ScreenSharePanel />
              {serverPage ? <ServerOverview /> : <ChatArea />}
            </div>
            {!serverPage && <ThreadPanel />}
          </main>
        </div>
        <BottomBar />
      </div>
      <Toasts />
      <Dialogs />
      <AppContextMenu />
    </div>
  );
}

function StartupSplashGate() {
  const { loading } = useLightChat();
  const [minimumDisplayElapsed, setMinimumDisplayElapsed] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setMinimumDisplayElapsed(true), 500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loading || !minimumDisplayElapsed) return;
    const splash = document.getElementById("startup-splash");
    if (!splash) return;
    splash.dataset.closing = "true";
    const timer = window.setTimeout(() => splash.remove(), 300);
    return () => window.clearTimeout(timer);
  }, [loading, minimumDisplayElapsed]);

  return null;
}

export function LightChatApp() {
  return (
    <LightChatProvider>
      <TooltipProvider delayDuration={300}>
        <StartupSplashGate />
        <Shell />
      </TooltipProvider>
    </LightChatProvider>
  );
}
