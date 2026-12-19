import { Send, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { useLightChat } from "../store";
import type { ThreadReply } from "../types";
import { Avatar, IconButton } from "./ui";

function ThreadMessage({ item }: { item: ThreadReply }) {
  const { getUser } = useLightChat();
  const author = getUser(item.authorId);
  return (
    <div
      className={cn("flex gap-2.5 px-4 py-2", item.fresh && "lc-msg-in")}
      onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-msg-in")}
    >
      <Avatar user={author} size={28} />
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold">{author.name}</span>
          <time className="text-xs text-muted-foreground">{item.time}</time>
        </div>
        <p className="whitespace-pre-wrap break-words leading-relaxed">{item.text}</p>
      </div>
    </div>
  );
}

export function ThreadPanel() {
  const { threadId, channelMessages, setThreadId, sendThreadReply, ready } = useLightChat();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const text = threadId ? drafts[threadId] ?? "" : "";
  const root = channelMessages.find((m) => m.id === threadId);
  if (!root) return null;
  return (
    <aside
      className="lc-thread-panel lc-channel-in relative z-10 flex shrink-0 flex-col border-l border-glass bg-panel"
      aria-label="Thread"
      onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-channel-in")}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-glass px-4">
        <div>
          <span className="lc-audio-eyebrow">A MARGINE</span>
          <h2 className="text-base font-semibold">Discussione</h2>
        </div>
        <IconButton label="Chiudi thread" onClick={() => setThreadId(null)}>
          <X className="h-4 w-4" />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        <ThreadMessage item={root} />
        <div className="mx-4 my-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-surface" />
          {root.thread.length} {root.thread.length === 1 ? "risposta" : "risposte"}
          <span className="h-px flex-1 bg-surface" />
        </div>
        {root.thread.length === 0 ? (
          <p className="px-4 py-6 text-center text-muted-foreground">
            Ancora nessuna risposta. Aggiungi un pensiero per proseguire qui.
          </p>
        ) : (
          root.thread.map((t) => <ThreadMessage key={t.id} item={t} />)
        )}
      </div>
      <form
        className="flex shrink-0 items-center gap-2 border-t border-glass p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready || sending || !text.trim()) return;
          setSending(true);
          void sendThreadReply(root.id, text).then((sent) => {
            if (sent) setDrafts((current) => current[root.id] === text ? { ...current, [root.id]: "" } : current);
          }).finally(() => setSending(false));
        }}
      >
        <input
          value={text}
          onChange={(e) => {
            const value = e.target.value;
            setDrafts((current) => ({ ...current, [root.id]: value }));
          }}
          aria-label="Rispondi nel thread"
          placeholder="Rispondi nel thread"
          maxLength={2000}
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 placeholder:text-muted-foreground"
        />
        <IconButton label="Invia risposta nel thread" type="submit" active={text.trim().length > 0} disabled={!text.trim() || !ready || sending}>
          <Send className="h-4 w-4" />
        </IconButton>
      </form>
    </aside>
  );
}
