import { Command, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useModeOverride } from "../../api/hooks";
import type { ModeName } from "../../api/types";
import { MODE_LABEL } from "../../lib/modes";
import { usePrivacy } from "../../lib/privacyContext";
import { writeUiChoice } from "../lib/prefs";

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

/** Command or Control K on desktop: jump to a page, set the mode, toggle privacy, open the wall view, switch back to classic. */
export function CommandMenu({ readOnly }: { readOnly: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const navigate = useNavigate();
  const privacy = usePrivacy();
  const override = useModeOverride();

  const commands = useMemo<Cmd[]>(() => {
    const go = (to: string) => () => navigate(to);
    const list: Cmd[] = [
      { id: "home", label: "Go to Home", run: go("/") },
      { id: "money", label: "Go to Money", run: go("/money") },
      { id: "health", label: "Go to Health", run: go("/health") },
      { id: "life", label: "Go to Life", run: go("/life") },
      { id: "systems", label: "Go to Systems", run: go("/systems") },
      { id: "tasks", label: "Go to Tasks", run: go("/tasks") },
      { id: "smart-home", label: "Go to Smart home", run: go("/smart-home") },
      { id: "benefits", label: "Go to Benefits", run: go("/benefits") },
      { id: "fitness", label: "Go to Fitness", run: go("/fitness") },
      { id: "modes", label: "Go to Modes", run: go("/modes") },
      { id: "wall", label: "Open the wall view", run: go("/wall") },
      { id: "privacy", label: privacy.blurred ? "Show amounts" : "Hide amounts", run: () => privacy.toggle() },
      { id: "preview", label: "Component preview", run: go("/preview") },
      {
        id: "classic",
        label: "Switch to the classic interface",
        run: () => {
          writeUiChoice("classic");
          window.location.assign("/");
        },
      },
    ];
    if (!readOnly) {
      list.push({ id: "settings", label: "Go to Settings", run: go("/settings") });
      list.push({ id: "chat", label: "Go to Chat", run: go("/chat") });
      for (const [mode, label] of Object.entries(MODE_LABEL) as [ModeName, string][]) {
        list.push({ id: `mode:${mode}`, label: `Set mode: ${label}`, hint: "until end of day", run: () => override.set.mutate({ mode, until: "end_of_day" }) });
      }
    }
    return list;
  }, [navigate, privacy, readOnly, override]);

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? commands.filter((c) => c.label.toLowerCase().includes(needle)) : commands;
  }, [commands, q]);

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setIndex(0);
    opener.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) close();
        else setOpen(true);
      } else if (e.key === "Escape" && open) {
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
  }, [open]);
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  const run = (c: Cmd) => {
    c.run();
    close();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap-ack hidden h-11 min-w-[44px] items-center gap-2 rounded-control px-3 text-body text-txt2 hover:text-txt md:flex"
        aria-label="Open the command menu"
        aria-keyshortcuts="Meta+K Control+K"
      >
        <Command aria-hidden className="h-5 w-5" />
        <span className="hidden lg:inline">K</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Command menu"
            className="open-in w-full max-w-[560px] rounded-tile bg-surface p-2 shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-2">
              <Search aria-hidden className="h-5 w-5 text-txt2" />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setIndex((i) => Math.max(0, Math.min(matches.length - 1, i + 1)));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setIndex((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter" && matches[index]) {
                    run(matches[index]);
                  }
                }}
                placeholder="Type a page, a mode, or an action"
                aria-label="Command"
                role="combobox"
                aria-expanded
                aria-controls="command-list"
                aria-activedescendant={matches[index] ? `command-${matches[index].id}` : undefined}
                className="min-h-[44px] w-full bg-transparent text-body text-txt outline-none placeholder:text-txt2"
              />
            </div>
            <ul ref={list} id="command-list" role="listbox" aria-label="Commands" className="max-h-[50vh] overflow-y-auto">
              {matches.map((c, i) => (
                <li key={c.id} id={`command-${c.id}`} role="option" aria-selected={i === index}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseMove={() => setIndex(i)} // not on enter: the list also scrolls under a mouse that is still
                    onClick={() => run(c)}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-control px-3 text-left text-body ${i === index ? "bg-raised text-txt" : "text-txt2"}`}
                  >
                    {c.label}
                    {c.hint && <span className="text-small">{c.hint}</span>}
                  </button>
                </li>
              ))}
              {matches.length === 0 && <li className="px-3 py-3 text-body text-txt2">Nothing matches.</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
