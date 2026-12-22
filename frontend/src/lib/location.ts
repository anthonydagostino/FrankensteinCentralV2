import type { ModeLocationStatus } from "../api/types";

/** The URL the phone posts to, from the page the dashboard is open on. */
export function locationUrl(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/location`;
}

/** "arrived at office 8:52 AM" style text for the last event the phone sent. */
export function lastEventText(status: ModeLocationStatus, fmt: (iso: string) => string): string {
  const e = status.last_event;
  if (!e) return "No event from the phone yet.";
  return `${e.event === "arrive" ? "Arrived at" : "Left"} ${e.zone}, ${fmt(e.at)}`;
}

export interface ShortcutStep {
  title: string;
  detail: string;
}

/** The iPhone Shortcuts automation, one automation per zone and direction. */
export function shortcutSteps(url: string, zones: string[]): ShortcutStep[] {
  const [home, office, weekend] = zones;
  return [
    {
      title: "Open Shortcuts, Automation tab, plus button",
      detail: `Pick Arrive (or Leave), choose the location, set it to Run Immediately. Make one automation for each of: arrive ${home}, leave ${home}, arrive ${office}, leave ${office}, arrive ${weekend}.`,
    },
    {
      title: "Add the action Get Contents of URL",
      detail: `URL: ${url}. Method: POST. Headers: add Authorization with the value "Bearer" plus a space plus the token above. Request Body: JSON.`,
    },
    {
      title: "Add two JSON fields",
      detail: `zone as Text, for example ${office}. event as Text: arrive or leave. Nothing else: the dashboard refuses coordinates and any extra field.`,
    },
    {
      title: "Turn off Ask Before Running and Notify When Run",
      detail:
        "The automation then posts on its own. The dashboard drops a repeat of the same event and waits five minutes between location changes, so a flapping geofence does no harm.",
    },
    {
      title: "Check it",
      detail: "Run the automation once by hand. The mode badge shows the result within a few seconds, and the last event appears in this panel.",
    },
  ];
}
