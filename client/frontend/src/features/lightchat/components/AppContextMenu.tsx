import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useLightChat } from "../store";

type Editable = HTMLInputElement | HTMLTextAreaElement;
type MenuState = {
  x: number;
  y: number;
  field: Editable | null;
  start: number;
  end: number;
  selection: string;
  range: Range | null;
  channelId: string | null;
  inDialog: boolean;
};

/** Replaces the WebView's page menu with actions for the current LightChat item. */
export function AppContextMenu() {
  const { server, voiceChannelId, selectChannel, leaveVoice, toggleChannelMuted, openSettings, toast } = useLightChat();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const show = (event: MouseEvent) => {
      event.preventDefault();
      if (!(event.target instanceof Element)) return;
      if (menuRef.current?.contains(event.target)) {
        return;
      }
      const target = event.target;
      // Message rows have their own richer Radix menu (reply, thread, reactions).
      // Suppress the WebView menu above, but leave that app menu to its trigger.
      if (target.closest("[data-lightchat-custom-context]")) return;
      const candidate = target.closest("input, textarea");
      const field = candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement ? candidate : null;
      const selection = window.getSelection();
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
      setMenu({
        x: event.clientX,
        y: event.clientY,
        field: field && field.selectionStart !== null ? field : null,
        start: field?.selectionStart ?? 0,
        end: field?.selectionEnd ?? 0,
        selection: field?.type === "password" ? "" : selection?.toString() ?? "",
        range,
        channelId: target.closest<HTMLElement>("[data-lightchat-channel]")?.dataset.lightchatChannel ?? null,
        inDialog: Boolean(target.closest("[role='dialog']")),
      });
    };
    document.addEventListener("contextmenu", show, true);
    return () => document.removeEventListener("contextmenu", show, true);
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const box = menuRef.current.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8)),
    });
    menuRef.current.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenu(null);
        menu.field?.focus();
      }
    };
    const resize = () => setMenu(null);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", resize);
    };
  }, [menu]);

  if (!menu) return null;
  const channel = server?.channels.find((item) => item.id === menu.channelId);
  const restoreSelection = () => {
    if (menu.field) {
      menu.field.focus();
      menu.field.setSelectionRange(menu.start, menu.end);
    } else if (menu.range) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(menu.range);
    }
  };
  const run = (action: () => void) => {
    setMenu(null);
    action();
  };
  const clipboard = (action: "copy" | "cut" | "paste") => {
    restoreSelection();
    if (action !== "paste") {
      if (!document.execCommand(action)) toast("Appunti non disponibili", "Usa Ctrl+C o Ctrl+X.", "error");
      return;
    }
    if (!navigator.clipboard?.readText) {
      toast("Appunti non disponibili", "Usa Ctrl+V nel campo di testo.", "error");
      return;
    }
    void navigator.clipboard.readText().then((text) => {
      restoreSelection();
      if (!document.execCommand("insertText", false, text)) {
        toast("Incolla non riuscito", "Usa Ctrl+V nel campo di testo.", "error");
      }
    }).catch(() => toast("Appunti non disponibili", "Usa Ctrl+V nel campo di testo.", "error"));
  };
  const hasSelection = menu.field ? menu.end > menu.start : Boolean(menu.selection);
  const writable = Boolean(menu.field && !menu.field.readOnly && !menu.field.disabled);
  const itemClass = "block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Azioni LightChat"
      className="fixed z-[10000] w-56 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
      style={{ left: position.left, top: position.top, pointerEvents: "auto" }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
        const current = buttons.findIndex((button) => button === document.activeElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}
    >
      {channel && <>
        <button role="menuitem" className={itemClass} onClick={() => run(() => {
          if (channel.kind === "voice" && voiceChannelId === channel.id) leaveVoice();
          else selectChannel(channel.id);
        })}>
          {channel.kind === "voice" ? (voiceChannelId === channel.id ? "Esci dalla voce" : "Entra nella voce") : "Apri conversazione"}
        </button>
        <button role="menuitem" className={itemClass} onClick={() => run(() => toggleChannelMuted(channel.id))}>
          {channel.muted ? "Attiva notifiche" : "Silenzia notifiche"}
        </button>
      </>}
      {(menu.field || hasSelection) && <>
        <button role="menuitem" className={itemClass} disabled={!hasSelection || menu.field?.type === "password"} onClick={() => run(() => clipboard("copy"))}>Copia</button>
        {menu.field && <>
          <button role="menuitem" className={itemClass} disabled={!writable || !hasSelection || menu.field.type === "password"} onClick={() => run(() => clipboard("cut"))}>Taglia</button>
          <button role="menuitem" className={itemClass} disabled={!writable} onClick={() => run(() => clipboard("paste"))}>Incolla</button>
          <button role="menuitem" className={itemClass} onClick={() => run(() => menu.field?.select())}>Seleziona tutto</button>
        </>}
      </>}
      {!channel && !menu.field && !hasSelection && !menu.inDialog && <>
        <button role="menuitem" className={itemClass} onClick={() => run(() => openSettings("general"))}>Impostazioni</button>
        <button role="menuitem" className={itemClass} onClick={() => run(() => openSettings("connection"))}>Connessione al server</button>
      </>}
      {!channel && !menu.field && !hasSelection && menu.inDialog &&
        <button role="menuitem" className={itemClass} onClick={() => setMenu(null)}>Chiudi menu</button>}
    </div>,
    document.body,
  );
}
