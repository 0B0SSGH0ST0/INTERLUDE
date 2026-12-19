import { TooltipProvider } from "@/components/ui/tooltip";

import { Ambient } from "./components/Ambient";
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

function Shell() {
  const { mode, serverPage } = useLightChat();
  return (
    <div className="h-dvh overflow-x-auto">
      <div className="lc-backdrop flex h-full min-w-[960px] flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1">
          <ServerRail />
          <ChannelColumn />
          <main className="relative flex min-w-0 flex-1">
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
    </div>
  );
}

export function LightChatApp() {
  return (
    <LightChatProvider>
      <TooltipProvider delayDuration={300}>
        <Shell />
      </TooltipProvider>
    </LightChatProvider>
  );
}
