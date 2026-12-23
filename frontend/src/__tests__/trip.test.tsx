import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Envelope, PlannedTrip, PlansData } from "../api/types";
import { homeLine, tripDates, tripHeadline } from "../lib/plans";
import { nextTrip } from "../ui/lib/home";
import { TripWidget } from "../widgets/Trip";
import { envelope, renderWithProviders, testClient } from "./helpers";

const NOW = "2027-01-08T13:00:00Z";
const lisbon: PlannedTrip = {
  id: 1,
  name: "Lisbon",
  place: "Lisbon",
  region: "Lisboa",
  country: "Portugal",
  country_code: "PT",
  lat: 38.7,
  lon: -9.1,
  starts: "2027-01-09",
  ends: "2027-01-15",
  kind: "vacation",
  depart: "TAP 204 from Newark, 7:35 PM",
  back: "TAP 203 lands Newark 2:10 PM",
  notes: "",
  created_at: NOW,
  items: [
    { id: 11, trip_id: 1, item: "Passport", packed: true, position: 0 },
    { id: 12, trip_id: 1, item: "Sunscreen", packed: false, position: 1 },
    { id: 13, trip_id: 1, item: "Adapter plug", packed: false, position: 2 },
  ],
  packing: { total: 3, packed: 1 },
  status: "upcoming",
  days_until: 1,
  day_of: null,
  days_left: null,
  nights: 6,
  mode: "VACATION",
};
const data: PlansData = {
  trips: [lisbon],
  next: {
    ...lisbon,
    weather: {
      current: null,
      units: "imperial",
      fetched_at: NOW,
      daily: [
        {
          date: "2027-01-09",
          hi: 61,
          lo: 48,
          pop: 10,
          precip: 0,
          code: 2,
          label: "Partly cloudy",
          icon: "cloud-sun",
          sunrise: null,
          sunset: null,
          uv: null,
          wind_max: null,
        },
        {
          date: "2027-01-10",
          hi: 58,
          lo: 47,
          pop: 70,
          precip: 0.3,
          code: 61,
          label: "Rain",
          icon: "rain",
          sunrise: null,
          sunset: null,
          uv: null,
          wind_max: null,
        },
      ],
    },
  },
};

function mount(readOnly = false, over: Partial<Envelope<PlansData>> = {}) {
  const qc = testClient();
  qc.setQueryData(["plans"], envelope("plans", data, over));
  renderWithProviders(<TripWidget readOnly={readOnly} />, qc);
  return qc;
}

describe("planned trip words", () => {
  it("counts down, then counts the days there", () => {
    expect(tripHeadline(lisbon)).toBe("Lisbon tomorrow");
    expect(tripHeadline({ ...lisbon, days_until: 17 })).toBe("Lisbon in 17 days");
    expect(tripHeadline({ ...lisbon, status: "away", day_of: 3, days_left: 4 })).toBe("Day 3 of 7 in Lisbon");
    expect(tripHeadline({ ...lisbon, status: "away", day_of: 7, days_left: 0 })).toBe("Last day in Lisbon");
    expect(tripDates(lisbon)).toBe("Jan 9 to 15, 6 nights");
    expect(tripDates({ ...lisbon, starts: "2027-01-30", ends: "2027-02-01", nights: 2 })).toBe("Jan 30 to Feb 1, 2 nights");
    expect(tripDates({ ...lisbon, ends: "2027-01-09", nights: 0 })).toBe("Jan 9, day trip");
    expect(homeLine(lisbon)).toBe("Home Fri Jan 15, TAP 203 lands Newark 2:10 PM");
  });
  it("feeds the Home trip tile from the plan before the calendar", () => {
    const glance = nextTrip(null, new Date(NOW), 14, data.next);
    expect(glance).toMatchObject({ title: "Lisbon", days: 1, packLeft: 2, place: "Lisbon", away: false });
    expect(nextTrip(null, new Date(NOW), 14, { ...data.next!, days_until: 40 })).toBeNull();
  });
});

describe("Trip card", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shows the countdown, the weather there and the packing list, and packs with one tap", async () => {
    const calls: { url: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body as string | undefined });
        if (init?.method) return new Response(JSON.stringify({ ok: true }), { status: 200 });
        return new Response(JSON.stringify(envelope("plans", data)), { status: 200 });
      }),
    );
    const qc = mount();
    expect(screen.getByText("Lisbon tomorrow")).toBeTruthy();
    expect(screen.getByText("Vacation, Jan 9 to 15, 6 nights, Lisboa, Portugal")).toBeTruthy();
    expect(screen.getByText("TAP 204 from Newark, 7:35 PM")).toBeTruthy();
    expect(screen.getByText("Home Fri Jan 15, TAP 203 lands Newark 2:10 PM")).toBeTruthy();
    expect(screen.getByText("2 of 3 left")).toBeTruthy();
    expect(screen.getByLabelText("Weather in Lisbon").textContent).toContain("70% rain");
    fireEvent.click(screen.getByRole("button", { name: "Pack Sunscreen" }));
    // local state flips on the click, the request follows
    expect(qc.getQueryData<Envelope<PlansData>>(["plans"])!.data!.next!.packing).toEqual({ total: 3, packed: 2 });
    await waitFor(() => expect(calls.some((c) => c.url === "/api/plans/items/12" && c.body === '{"packed":true}')).toBe(true));
  });
  it("hides the controls in the read only session", () => {
    mount(true);
    expect(screen.queryByRole("button", { name: "Plan a trip" })).toBeNull();
    expect(screen.queryByLabelText("Add to the packing list")).toBeNull();
    expect(screen.getByRole("button", { name: "Pack Sunscreen" })).toHaveProperty("disabled", true);
  });
  it("adds a trip from a picked place and the dates", async () => {
    const calls: { url: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body as string | undefined });
        if (url.startsWith("/api/trips/places")) {
          return new Response(
            JSON.stringify({
              places: [{ name: "Montauk", region: "New York", country: "United States", country_code: "US", lat: 41.03, lon: -71.95 }],
              error: null,
            }),
            {
              status: 200,
            },
          );
        }
        if (init?.method) return new Response(JSON.stringify({ ok: true, trip: lisbon }), { status: 200 });
        return new Response(JSON.stringify(envelope("plans", data)), { status: 200 });
      }),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Plan a trip" }));
    fireEvent.change(screen.getByLabelText("Search for a place"), { target: { value: "Montauk" } });
    fireEvent.click(await screen.findByText("Montauk, New York, United States"));
    fireEvent.change(screen.getByLabelText("Leaving"), { target: { value: "2027-06-04" } });
    fireEvent.change(screen.getByLabelText("Back"), { target: { value: "2027-06-06" } });
    fireEvent.click(screen.getByRole("radio", { name: "Weekend away" }));
    fireEvent.submit(screen.getByRole("form", { name: "Plan a trip" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/plans" && c.body)).toBe(true));
    const sent = JSON.parse(calls.find((c) => c.url === "/api/plans" && c.body)!.body!);
    expect(sent).toMatchObject({ place: "Montauk", lat: 41.03, lon: -71.95, starts: "2027-06-04", ends: "2027-06-06", kind: "weekend", name: "Montauk" });
  });
});
