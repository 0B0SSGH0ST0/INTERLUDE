import { BellOff, ChevronDown, Hash, LayoutDashboard, Mic, MicOff, PhoneOff, Plus, UserPlus, VolumeX } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";

import { ME } from "../data";
import { useLightChat } from "../store";
import type { Channel } from "../types";
import { Avatar, IconButton, Tip, labelClass } from "./ui";

function SectionTitle({ title, onAdd, addLabel }: { title: string; onAdd: () => void; addLabel: string }) {
  return (
    <div className="mt-4 flex items-center justify-between px-2">
      <h3 className={labelClass}>{title}</h3>
      <Tip label={addLabel}>
        <IconButton label={addLabel} className="h-6 w-6" onClick={onAdd}>
          <Plus className="h-4 w-4" />
        </IconButton>
      </Tip>
    </div>
  );
}

function TextChannel({ channel }: { channel: Channel }) {
  const { channelId, selectChannel } = useLightChat();
  const active = channel.id === channelId;
  return (
    <li>
      <button
        type="button"
        onClick={() => selectChannel(channel.id)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left",
          active
            ? "lc-channel-in bg-surface font-medium text-foreground"
            : channel.unread > 0
              ? "font-semibold text-foreground hover:bg-surface"
              : "text-muted-foreground hover:bg-surface hover:text-foreground",
        )}
        onAnimationEnd={(e) => e.currentTarget.classList.remove("lc-channel-in")}
      >
        <Hash className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{channel.name}</span>
        {channel.muted && (
          <BellOff className="h-3.5 w-3.5 shrink-0" aria-label="Notifiche silenziate" />
        )}
        {channel.unread > 0 && (
          <span
            className="flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold text-destructive-foreground"
            aria-label={`${channel.unread} non letti`}
          >
            {channel.unread}
          </span>
        )}
      </button>
    </li>
  );
}

function VoiceMember({ userId }: { userId: string }) {
  const { getUser, speaking, volumes, setVolume, audio } = useLightChat();
  const user = getUser(userId);
  const isSpeaking = speaking.includes(userId);
  const isMe = userId === ME;
  const volume = volumes[userId] ?? 100;
  const row = (
    <>
      <Avatar user={user} size={24} speaking={isSpeaking} />
      <span className={cn("min-w-0 flex-1 truncate", isSpeaking && "text-foreground")}>
        {user.name}
        {isMe && " (tu)"}
      </span>
      {isSpeaking && <span className="sr-only">sta parlando</span>}
      {isMe && audio.muted && <MicOff className="h-3.5 w-3.5 text-destructive" aria-label="Microfono disattivato" />}
      {isMe && audio.deafened && <VolumeX className="h-3.5 w-3.5 text-destructive" aria-label="Audio disattivato" />}
      {!isMe && volume !== 100 && <span className="text-xs tabular-nums">{volume}%</span>}
    </>
  );
  const rowClass = "flex h-8 w-full items-center gap-2 rounded-md pl-3 pr-2 text-left text-muted-foreground";
  if (isMe) return <li className={rowClass}>{row}</li>;
  return (
    <li>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(rowClass, "hover:bg-surface hover:text-foreground")}
            aria-label={`${user.name}${isSpeaking ? ", sta parlando" : ""}. Volume ${volume}%. Apri regolazione volume`}
          >
            {row}
          </button>
        </PopoverTrigger>
        <PopoverContent side="right" align="start" className="w-64">
          <div className="flex items-center justify-between">
            <span className="font-medium">Volume di {user.name}</span>
            <span className="tabular-nums text-muted-foreground">{volume}%</span>
          </div>
          <Slider
            className="mt-4"
            min={0}
            max={200}
            step={5}
            value={[volume]}
            onValueChange={(v) => setVolume(userId, v[0] ?? 100)}
            aria-label={`Volume di ${user.name}`}
          />
          <p className="mt-3 text-xs text-muted-foreground">Da 0% a 200%. Vale solo per te.</p>
        </PopoverContent>
      </Popover>
    </li>
  );
}

function VoiceChannel({ channel }: { channel: Channel }) {
  const { voiceChannelId, voiceMembers, selectChannel } = useLightChat();
  const joined = channel.id === voiceChannelId;
  const members = voiceMembers[channel.id] ?? [];
  return (
    <li>
      <button
        type="button"
        onClick={() => selectChannel(channel.id)}
        aria-pressed={joined}
        aria-label={`Canale vocale ${channel.name}, ${members.length} partecipanti${joined ? ", sei connesso" : ". Entra"}`}
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left",
          joined
            ? "bg-surface font-medium text-foreground"
            : "text-muted-foreground hover:bg-surface hover:text-foreground",
        )}
      >
        <Mic className={cn("h-4 w-4 shrink-0", joined && "text-online")} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{channel.name}</span>
        {members.length === 0 && <span className="text-xs">vuoto</span>}
      </button>
      {members.length > 0 && (
        <ul className="ml-4 mt-0.5 space-y-0.5 border-l border-surface">
          {members.map((id) => (
            <VoiceMember key={id} userId={id} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ChannelColumn() {
  const { server, servers, voiceChannelId, leaveVoice, setDialog, toggleServerMuted, selectServer } = useLightChat();
  if (!server) return null;
  const text = server.channels.filter((c) => c.kind === "text");
  const voice = server.channels.filter((c) => c.kind === "voice");
  const voiceChannel = servers.flatMap((s) => s.channels).find((c) => c.id === voiceChannelId);
  const voiceServer = servers.find((s) => s.channels.some((c) => c.id === voiceChannelId));

  return (
    <aside className="flex w-[240px] shrink-0 flex-col bg-panel" aria-label={`Canali di ${server.name}`}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-12 w-full shrink-0 items-center justify-between gap-2 border-b border-glass px-4 text-left font-semibold hover:bg-surface"
          >
            <span className="min-w-0 truncate">{server.name}</span>
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="start">
          <DropdownMenuItem onSelect={() => selectServer(server.id)}>
            <LayoutDashboard className="h-4 w-4" /> Pagina del server
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("invite")}>
            <UserPlus className="h-4 w-4" /> Invita persone
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("createChannel")}>
            <Plus className="h-4 w-4" /> Crea canale
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={server.muted}
            onCheckedChange={() => toggleServerMuted(server.id)}
          >
            Silenzia notifiche del server
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <SectionTitle
          title="Canali testuali"
          addLabel="Crea canale"
          onAdd={() => setDialog("createChannel")}
        />
        <ul className="mt-1 space-y-0.5">
          {text.map((c) => (
            <TextChannel key={c.id} channel={c} />
          ))}
        </ul>
        <SectionTitle
          title="Canali vocali"
          addLabel="Crea canale vocale"
          onAdd={() => setDialog("createChannel")}
        />
        <ul className="mt-1 space-y-0.5">
          {voice.map((c) => (
            <VoiceChannel key={c.id} channel={c} />
          ))}
        </ul>
      </div>

      {voiceChannel && (
        <div className="flex shrink-0 items-center gap-2 border-t border-glass px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-online">Voce connessa</p>
            <p className="truncate text-xs text-muted-foreground">
              {voiceChannel.name} · {voiceServer?.name}
            </p>
          </div>
          <Tip label="Esci dal canale vocale">
            <IconButton label="Esci dal canale vocale" danger onClick={leaveVoice}>
              <PhoneOff className="h-4 w-4" />
            </IconButton>
          </Tip>
        </div>
      )}
    </aside>
  );
}
