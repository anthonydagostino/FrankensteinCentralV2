import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { usePrivacy } from "../lib/privacyContext";
import { IconButton } from "./IconButton";

/**
 * The eye that blurs or reveals every amount.
 * Fitts: a 40px target. Pulse to confirm: one beat on press. Crossfade icons with blur: the swapped icon fades in
 * from a soft blur (keyed on state so it re-mounts). Doherty: the state flips on the click itself, nothing waits.
 */
export function PrivacyToggle({ size = 20 }: { size?: number }) {
  const { blurred, toggle } = usePrivacy();
  const [pulse, setPulse] = useState(0);
  return (
    <IconButton
      label={blurred ? "Show amounts" : "Hide amounts"}
      onClick={() => {
        toggle();
        setPulse((n) => n + 1);
      }}
      aria-pressed={blurred}
    >
      <span key={`${blurred}-${pulse}`} className={`inline-flex ${pulse ? "confirm-pulse icon-in" : ""}`}>
        {blurred ? <EyeOff size={size} /> : <Eye size={size} />}
      </span>
    </IconButton>
  );
}
