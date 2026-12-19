import { CornerUpLeft, MessagesSquare, SmilePlus } from "lucide-react";
import { useState } from "react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { ME, QUICK_EMOJI } from "../data";
import { useLightChat } from "../store";
import type { Message } from "../types";
import { Avatar, IconButton, Tip } from "./ui";

export function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const pattern = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  return (
    <>
      {text.split(pattern).map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark key={i} className="rounded bg-idle px-0.5 text-background">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip label="Aggiungi reazione">
        <PopoverTrigger asChild>
          <IconButton label="Aggiungi reazione" className="h-7 w-7">
            <SmilePlus className="h-4 w-4" />
          </IconButton>
        </PopoverTrigger>
      </Tip>
      <PopoverContent className="flex w-auto gap-1 p-1" side="top">
        {QUICK_EMOJI.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={`Reagisci con ${emoji}`}
            className="flex h-8 w-8 items-center justify-center rounded-md text-lg hover:bg-surface"
            onClick={() => {
              onPick(emoji);
              setOpen(false);
            }}
          >
            {emoji}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function MessageItem({ message, query }: { message: Message; query: string }) {
  const { getUser, channelMessages, react, setReplyTo, setThreadId, toast } = useLightChat();
  const author = getUser(message.authorId);
  const own = message.authorId === ME;
  const parent = message.replyTo
    ? channelMessages.find((m) => m.id === message.replyTo)
    : undefined;

  const copy = () => {
    void navigator.clipboard?.writeText(message.text).catch(() => undefined);
    toast("Testo copiato");
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <article
          aria-label={`Messaggio di ${author.name} alle ${message.time}`}
          className={cn(
            "group flex gap-3 px-4 py-1.5",
            own && "flex-row-reverse",
            message.fresh && "lc-msg-in",
          )}
          onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-msg-in")}
        >
          <Avatar user={author} size={36} />
          <div className={cn("flex min-w-0 max-w-[72%] flex-col", own ? "items-end" : "items-start")}>
            <div className="mb-1 flex items-baseline gap-2">
              <span className="font-semibold">{author.name}</span>
              <time className="text-xs text-muted-foreground">{message.time}</time>
            </div>
            <div
              className={cn(
                "rounded-2xl px-3.5 py-2 leading-relaxed",
                own
                  ? "lc-bubble-own rounded-tr-sm text-primary-foreground"
                  : "lc-bubble-other rounded-tl-sm",
              )}
            >
              {(parent || message.replyPreview) && (
                <p className="mb-1.5 line-clamp-1 border-l-2 border-foreground/60 pl-2 text-xs">
                  <span className="font-semibold">
                    {parent ? getUser(parent.authorId).name : message.replyPreview?.authorName}
                  </span>{" "}
                  {parent ? parent.text : message.replyPreview?.text}
                </p>
              )}
              <p className="whitespace-pre-wrap break-words">
                <Highlight text={message.text} query={query} />
              </p>
            </div>
            {(message.reactions.length > 0 || message.thread.length > 0) && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {message.reactions.map((r) => {
                  const mine = r.userIds.includes(ME);
                  return (
                    <button
                      key={r.emoji}
                      type="button"
                      aria-pressed={mine}
                      aria-label={`Reazione ${r.emoji}, ${r.userIds.length}${mine ? ", tua. Rimuovi" : ". Aggiungi la tua"}`}
                      onClick={() => react(message.id, r.emoji)}
                      className={cn(
                        "flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums",
                        mine ? "border-primary bg-primary/30" : "border-glass bg-surface",
                      )}
                    >
                      <span>{r.emoji}</span>
                      {r.userIds.length}
                    </button>
                  );
                })}
                {message.thread.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setThreadId(message.id)}
                    className="flex h-6 items-center gap-1 rounded-full px-2 text-xs font-medium text-accent-text hover:bg-surface"
                  >
                    <MessagesSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    {message.thread.length} {message.thread.length === 1 ? "risposta" : "risposte"}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-0.5 self-center opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
            <EmojiPicker onPick={(emoji) => react(message.id, emoji)} />
            <Tip label="Rispondi">
              <IconButton label="Rispondi" className="h-7 w-7" onClick={() => setReplyTo(message.id)}>
                <CornerUpLeft className="h-4 w-4" />
              </IconButton>
            </Tip>
            <Tip label="Apri thread">
              <IconButton label="Apri thread" className="h-7 w-7" onClick={() => setThreadId(message.id)}>
                <MessagesSquare className="h-4 w-4" />
              </IconButton>
            </Tip>
          </div>
        </article>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuItem onSelect={() => setReplyTo(message.id)}>Rispondi</ContextMenuItem>
        <ContextMenuItem onSelect={() => setThreadId(message.id)}>Apri thread</ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>Aggiungi reazione</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {QUICK_EMOJI.map((emoji) => (
              <ContextMenuItem key={emoji} onSelect={() => react(message.id, emoji)}>
                <span className="text-base">{emoji}</span> Reagisci con {emoji}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={copy}>Copia testo</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
