import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Envelope, TripsData, Visit } from "../api/types";
import { whenLine, whereLine } from "../lib/places";
import { GlobeWidget } from "../widgets/Globe";
import { renderWithProviders, testClient } from "./helpers";

// jsdom has no WebGL: the three.js scene is swapped for a stub that lists the pins it was handed
vi.mock("../widgets/GlobeScene", () => ({
  default: ({ visits, selectedId }: { visits: Visit[]; selectedId: number | null }) => (
    <div data-testid="scene">
      {visits.length} pins, selected {selectedId ?? "none"}
    </div>
  ),
}));

const NOW = "2026-10-20T12:00:00Z";
const visits: Visit[] = [
  {
    id: 1,
    place: "Barcelona",
    region: "Catalonia",
    country: "Spain",
    country_code: "ES",
    lat: 41.39,
    lon: 2.16,
    started: "2025-06-12",
    ended: "2025-06-18",
    companions: "Ayla",
    notes: "Tapas on Carrer de Blai.",
    created_at: NOW,
  },
  {
    id: 2,
    place: "Nashville",
    region: "Tennessee",
    country: "United States",
    country_code: "US",
    lat: 36.17,
    lon: -86.78,
    started: null,
    ended: null,
    companions: "",
    notes: "",
    created_at: NOW,
  },
];
const data: TripsData = { visits, places: 2, countries: ["Spain", "United States"] };
const envelope: Envelope<TripsData> = { module: "trips", status: "ok", configured: true, fetched_at: NOW, stale: false, error: null, data, setup_hint: null };

function mount(readOnly = false) {
  const qc = testClient();
  qc.setQueryData(["trips"], envelope);
  renderWithProviders(<GlobeWidget readOnly={readOnly} />, qc);
}

describe("Places globe", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("adds the top match when a city is typed and Add is pressed without clicking a result", async () => {
    const calls: { url: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body as string | undefined });
        if (url.startsWith("/api/trips/places")) {
          return new Response(
            JSON.stringify({ places: [{ name: "Lisbon", region: "Lisbon", country: "Portugal", country_code: "PT", lat: 38.7, lon: -9.1 }], error: null }),
            { status: 200 },
          );
        }
        if (init?.method !== "POST") return new Response(JSON.stringify(envelope), { status: 200 }); // the refresh after the save
        const visit = { ...visits[0], id: 9, place: "Lisbon", region: "Lisbon", country: "Portugal", country_code: "PT", lat: 38.7, lon: -9.1 };
        return new Response(JSON.stringify({ ok: true, visit }), { status: 200 });
      }),
    );
    mount();
    fireEvent.click(screen.getByText("Add a place"));
    fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
    expect(screen.getByRole("button", { name: "Add pin" })).toHaveProperty("disabled", false);
    fireEvent.submit(screen.getByRole("form", { name: "Add a place" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/trips" && c.body?.includes('"place":"Lisbon"'))).toBe(true));
    const sent = JSON.parse(calls.find((c) => c.url === "/api/trips")!.body!);
    expect(sent.lat).toBe(38.7);
    expect(sent.country).toBe("Portugal");
  });
  it("says the lookup is down instead of pretending there is no such city", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ places: [], error: "Place lookup failed (ConnectionError). Enter the coordinates instead." }), { status: 200 }),
      ),
    );
    mount();
    fireEvent.click(screen.getByText("Add a place"));
    fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisbon" } });
    fireEvent.submit(screen.getByRole("form", { name: "Add a place" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Place lookup failed"));
    expect(screen.getByLabelText("Latitude")).toBeTruthy();
  });
  it("pins the city, counts countries, and opens the details in place when a pin chip is clicked", () => {
    mount();
    expect(screen.getByText("2 places in 2 countries")).toBeTruthy();
    expect(screen.queryByTestId("visit-detail")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Barcelona/ }));
    const detail = screen.getByTestId("visit-detail");
    expect(detail.textContent).toContain("Catalonia, Spain");
    expect(detail.textContent).toContain("Jun 12 to 18, 2025");
    expect(detail.textContent).toContain("Ayla");
    expect(detail.textContent).toContain("Tapas on Carrer de Blai.");
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByTestId("visit-detail")).toBeNull();
  });
  it("says what is missing instead of showing blanks", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: /Nashville/ }));
    const detail = screen.getByTestId("visit-detail");
    expect(detail.textContent).toContain("Date not recorded");
    expect(detail.textContent).toContain("Solo, or not recorded");
    expect(detail.textContent).toContain("Nothing written down yet.");
  });
  it("hides add, edit and remove on the read only session", () => {
    mount(true);
    expect(screen.queryByText("Add a place")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Barcelona/ }));
    expect(screen.queryByText("Edit")).toBeNull();
    expect(screen.queryByLabelText("Remove pin")).toBeNull();
  });
  it("opens the add form with a city search and a coordinates fallback", () => {
    mount();
    fireEvent.click(screen.getByText("Add a place"));
    expect(screen.getByLabelText("Search for a city")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add pin" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByText("Enter coordinates instead"));
    expect(screen.getByLabelText("Latitude")).toBeTruthy();
  });
});

describe("place text", () => {
  it("does not take an empty or impossible coordinate for the equator", () => {
    mount();
    fireEvent.click(screen.getByText("Add a place"));
    fireEvent.click(screen.getByText("Enter coordinates instead"));
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const ready = () => !screen.getByRole<HTMLButtonElement>("button", { name: "Add pin" }).disabled;
    type("Town", "Sao Tome");
    type("Country", "Sao Tome and Principe");
    expect(ready()).toBe(false);
    type("Longitude", "6.7");
    expect(ready()).toBe(false);
    type("Latitude", "91");
    expect(ready()).toBe(false);
    type("Latitude", "0");
    expect(screen.getByLabelText<HTMLInputElement>("Latitude").value).toBe("0");
    expect(ready()).toBe(true);
  });
  it("writes where and when the way a person would", () => {
    expect(whereLine({ place: "Barcelona", region: "Catalonia", country: "Spain" })).toBe("Barcelona, Catalonia, Spain");
    expect(whereLine({ place: "Madrid", region: "Madrid", country: "Spain" })).toBe("Madrid, Spain");
    expect(whenLine(null, null)).toBe("");
    expect(whenLine("2025-06-12", null)).toBe("Jun 12, 2025");
    expect(whenLine("2025-06-12", "2025-06-12")).toBe("Jun 12, 2025");
    expect(whenLine("2025-06-12", "2025-06-18")).toBe("Jun 12 to 18, 2025");
    expect(whenLine("2024-03-28", "2024-04-02")).toBe("Mar 28 to Apr 2, 2024");
    expect(whenLine("2024-12-30", "2025-01-03")).toBe("Dec 30, 2024 to Jan 3, 2025");
  });
});
