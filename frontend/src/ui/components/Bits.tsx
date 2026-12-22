import { AlertTriangle, CircleAlert, Info, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTheme } from "../lib/useTheme";
import type { Theme } from "../lib/prefs";

/** A status word with its icon: never color alone. Healthy status gets no mark at all. */
export function Status({ level, children }: { level: "info" | "warning" | "urgent"; children: ReactNode }) {
  const Icon: LucideIcon = level === "urgent" ? CircleAlert : level === "warning" ? AlertTriangle : Info;
  const color = level === "urgent" ? "text-urgent" : level === "warning" ? "text-warning" : "text-txt2";
  return (
    <span className={`inline-flex items-center gap-1 text-small font-semibold ${color}`}>
      <Icon aria-hidden className="h-4 w-4" />
      {children}
    </span>
  );
}

/** A section heading in sentence case, with an optional count or one short note on the right. */
export function SectionTitle({ children, note, id }: { children: ReactNode; note?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-title text-txt">
        {children}
      </h2>
      {note && <span className="text-small text-txt2">{note}</span>}
    </div>
  );
}

/** Light, dark or automatic. Three labeled buttons, the chosen one marked by text and the area color. */
export function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  const options: { value: Theme; label: string }[] = [
    { value: "auto", label: "Automatic" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex gap-1 rounded-control bg-raised p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          onClick={() => setTheme(o.value)}
          className={`tap-ack min-h-[40px] rounded-control px-3 text-body ${theme === o.value ? "bg-surface font-semibold text-schedule" : "text-txt2"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
