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

/** Which period of the clock this is, counted just past the mark: on the mark itself a rounded value could go either way. */
const periodOf = (periodMs: number) => Math.floor((Date.now() - 50) / periodMs);

/**
 * A Date that refreshes on the clock, when a new `periodMs` has begun. It looks every second but redraws only on a change,
 * so it is right within a second of a laptop waking up, which one long timer would not be.
 */
export function useClock(periodMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let seen = periodOf(periodMs);
    const id = setInterval(() => {
      const period = periodOf(periodMs);
      if (period === seen) return;
      seen = period;
      setNow(new Date());
    }, 1000);
    return () => clearInterval(id);
  }, [periodMs]);
  return now;
}

/** For screens that show the time without seconds. */
export const useMinute = (): Date => useClock(60_000);
