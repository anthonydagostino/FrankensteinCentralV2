import { useEffect, useState } from "react";

/** A Date that refreshes every `intervalMs`; 0 disables the timer (the value is then fixed at mount). */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (intervalMs <= 0) return;
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * A Date that refreshes on the clock, each time a whole `periodMs` begins, so every screen changes at the same moment.
 * It fires just past the mark: a rounded value sits exactly between two answers on the mark itself.
 */
export function useClock(periodMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setTimeout(() => setNow(new Date()), periodMs - (Date.now() % periodMs) + 50);
    return () => clearTimeout(id);
  }, [now, periodMs]);
  return now;
}

/** For screens that show the time without seconds. */
export const useMinute = (): Date => useClock(60_000);
