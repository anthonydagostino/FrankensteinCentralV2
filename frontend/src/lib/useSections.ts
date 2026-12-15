import { useEffect, useState } from "react";
import { SECTIONS, activeSection, sectionId, type SectionKey } from "./sections";

const prefersStill = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Scroll the section into view under the sticky bar; the hash changes so a reload lands on the same section. */
export function jumpTo(key: SectionKey): void {
  const el = document.getElementById(sectionId(key));
  if (!el) return;
  el.scrollIntoView({ behavior: prefersStill() ? "auto" : "smooth", block: "start" });
  history.replaceState(null, "", `#${sectionId(key)}`);
}

/** The section under the reading line, kept current as the page scrolls (rAF throttled, one listener). */
export function useActiveSection(enabled: boolean): SectionKey {
  const [active, setActive] = useState<SectionKey>("today");
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const tops = SECTIONS.flatMap((s) => {
        const el = document.getElementById(sectionId(s.key));
        return el ? [{ key: s.key, top: el.getBoundingClientRect().top }] : [];
      });
      const bottomed = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setActive(bottomed && tops.length ? tops[tops.length - 1].key : activeSection(tops, window.innerHeight / 3));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled]);
  return active;
}

/** Keys 1 to 5 jump between sections, unless the person is typing. */
export function useSectionShortcuts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const hit = SECTIONS.find((s) => s.shortcut === e.key);
      if (hit) jumpTo(hit.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
