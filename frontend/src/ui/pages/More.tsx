import {
  ChevronRight,
  Dumbbell,
  Gift,
  House,
  LayoutGrid,
  MessageSquare,
  Monitor,
  RotateCcw,
  Server,
  Settings,
  Swords,
  Waypoints,
  type LucideIcon,
  ListTodo,
  Footprints,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useLogout } from "../../api/hooks";
import { usePrivacy } from "../../lib/privacyContext";
import { Button } from "../components/Button";
import { SectionTitle, ThemeSwitch } from "../components/Bits";
import { writeUiChoice } from "../lib/prefs";

interface Row {
  to: string;
  label: string;
  note: string;
  icon: LucideIcon;
  hide?: boolean;
}

/** The occasional pages, the theme, the privacy switch, and the way back to the classic interface. */
export function MorePage({ readOnly }: { readOnly: boolean }) {
  const privacy = usePrivacy();
  const logout = useLogout();
  const rows: Row[] = [
    { to: "/tasks", label: "Tasks", note: "What you have to do, and when it is due", icon: ListTodo },
    { to: "/week", label: "Sunday reset", note: "The week in a minute, then one decision", icon: RotateCcw },
    { to: "/character", label: "Character", note: "Your level, your stats and the month's boss", icon: Swords },
    { to: "/systems", label: "Systems", note: "Containers, the vault, service checks", icon: Server },
    { to: "/smart-home", label: "Smart home", note: "Lights, the vacuum, the camera and the thermostat", icon: House },
    { to: "/benefits", label: "Card benefits", note: "Every credit, what is used and what is left", icon: Gift },
    { to: "/fitness", label: "Fitness", note: "Weight, consistency, volume and strength", icon: Dumbbell },
    { to: "/city", label: "The city", note: "Every block in Manhattan, lit once you have walked it", icon: Footprints, hide: readOnly },
    { to: "/modes", label: "Life modes", note: "History, simulator and rules", icon: Waypoints },
    { to: "/wall", label: "Wall view", note: "Big text for a monitor across the room", icon: Monitor },
    { to: "/chat", label: "Chat", note: "The local model on the box", icon: MessageSquare, hide: readOnly },
    { to: "/settings", label: "Settings", note: "Cards, locations, integrations", icon: Settings, hide: readOnly },
    { to: "/preview", label: "Component preview", note: "Every tile state in both themes", icon: LayoutGrid },
  ];
  return (
    <div className="space-y-6 pt-2">
      <SectionTitle>More</SectionTitle>
      <ul className="divide-y divide-raised rounded-tile bg-surface">
        {rows
          .filter((r) => !r.hide)
          .map((r) => (
            <li key={r.to}>
              <Link to={r.to} className="tap-ack flex min-h-[56px] items-center gap-3 px-4 py-2 hover:bg-raised/60">
                <r.icon aria-hidden className="h-5 w-5 text-txt2" />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-txt">{r.label}</span>
                  <span className="block text-small text-txt2">{r.note}</span>
                </span>
                <ChevronRight aria-hidden className="h-5 w-5 text-txt2" />
              </Link>
            </li>
          ))}
      </ul>
      <section aria-labelledby="appearance-title" className="space-y-3 rounded-tile bg-surface p-4">
        <h2 id="appearance-title" className="text-body font-semibold">
          Appearance
        </h2>
        <ThemeSwitch />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => privacy.toggle()} aria-pressed={privacy.blurred}>
            {privacy.blurred ? "Show amounts" : "Hide amounts"}
          </Button>
          <Button
            onClick={() => {
              writeUiChoice("classic");
              window.location.assign("/");
            }}
          >
            Switch to the classic interface
          </Button>
          {!readOnly && (
            <Button onClick={() => logout.mutate()} disabled={logout.isPending}>
              Sign out
            </Button>
          )}
        </div>
        <p className="text-small text-txt2">The new interface is on for this browser. Add ?ui=classic to any link to go back, or ?ui=new to come here.</p>
      </section>
    </div>
  );
}
