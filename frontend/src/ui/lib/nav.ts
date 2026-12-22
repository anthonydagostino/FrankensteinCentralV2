import type { LucideIcon } from "lucide-react";
import { Activity, CalendarDays, Home, Server, Wallet } from "lucide-react";

export interface Dest {
  to: string;
  label: string;
  icon: LucideIcon;
  area: string;
}

/** The five destinations. They never move, whatever the life mode does to the tiles. */
export const DESTINATIONS: Dest[] = [
  { to: "/", label: "Home", icon: Home, area: "text-schedule" },
  { to: "/money", label: "Money", icon: Wallet, area: "text-money" },
  { to: "/health", label: "Health", icon: Activity, area: "text-health" },
  { to: "/life", label: "Life", icon: CalendarDays, area: "text-travel" },
  { to: "/systems", label: "Systems", icon: Server, area: "text-systems" },
];
