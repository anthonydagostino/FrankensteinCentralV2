import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CityData } from "../api/types";
import { blockAt, fit, litDays, ownTracksLink, PIN, readPlaces, readStreets, share, shortStreet, zoomAt, type PlaceFile, type StreetFile } from "../lib/city";
import { CityPage } from "../pages/City";
import { drawLabels } from "../pages/city/labels";
import { envelope, renderWithProviders, testClient } from "./helpers";

// two streets that cross at (100, 100), and one far away in another neighborhood
const FILE: StreetFile = {
  hoods: ["Chelsea", "Inwood"],
  names: ["Main Street", ""],
  blocks: [
    [0, 0, [0, 100, 100, 0]],
    [1, 0, [100, 0, 0, 100], [110, 0, 0, 100]],
    [0, 1, [9000, 9000, 50, 50]],
  ],
  land: [[0, 0, 10000, 0, 0, 10000]],
  source: "test",
};
const data = (lit: CityData["lit"], token = false): CityData => ({
  map: "abc",
  blocks: 3,
  lit_total: Object.values(lit).flat().length,
  lit_week: 0,
  lit,
  hoods: [
    { name: "Chelsea", lit: Object.values(lit).flat().length, blocks: 2 },
    { name: "Inwood", lit: 0, blocks: 1 },
  ],
  tracker: { token_set: token, since: null, last_heard: null },
});

describe("the street map", () => {
  const s = readStreets(FILE);
  it("unpacks the streets with north up and finds the block under a finger", () => {
    expect([...s.lines[0][0]]).toEqual([0, 47900, 100, 47900]);
    expect(s.lines[1]).toHaveLength(2);
    expect(s.street(1)).toBe("Unnamed street");
    expect(blockAt(s, 50, 47905, 20)).toBe(0);
    expect(blockAt(s, 112, 47950, 20)).toBe(1); // the far side of a divided avenue is the same block
    expect(blockAt(s, 9020, 48000 - 9020, 20)).toBe(2);
    expect(blockAt(s, 3000, 3000, 20)).toBeNull();
    expect(s.hoodBox[0]).toEqual([0, 47900, 110, 48000]);
  });
  it("keeps the spot under the fingers while zooming, inside its limits", () => {
    const v = fit([0, 0, 1000, 1000], 500, 500, 0);
    expect(v).toEqual({ x: 500, y: 500, k: 0.5 });
    const under = (w: typeof v) => w.x + (100 - 250) / w.k;
    const z = zoomAt(v, 2, 100, 250, 500, 500, 0.1);
    expect(z.k).toBe(1);
    expect(under(z)).toBeCloseTo(under(v));
    expect(zoomAt(v, 0.001, 0, 0, 500, 500, 0.1).k).toBe(0.1);
  });
  it("never rounds up to all of it or down to none", () => {
    expect([share(0, 10), share(1, 82214), share(587, 82214), share(999, 1000), share(5, 5)]).toEqual(["0%", "under 0.1%", "0.7%", "99%", "100%"]);
    expect(litDays(data({ "2027-01-02": [2], "2027-01-03": [0] })).get(2)).toBe("2027-01-02");
  });
  it("puts the address and the token in the setup link", () => {
    const link = ownTracksLink("https://box.example/", "t0k/en+");
    const config = JSON.parse(atob(decodeURIComponent(link.split("inline=")[1])));
    expect(config).toMatchObject({ mode: 3, url: "https://box.example/api/city/track", auth: true, password: "t0k/en+", monitoring: 2 });
  });
});

const PLACES: PlaceFile = {
  groups: ["Food", "Coffee and sweets", "Bars", "Shops, gyms, hotels", "Sights and parks"],
  kinds: ["Landmark", "Restaurant", "Spanish", "Pharmacy"],
  places: [
    [150, 150, 4, 0, "The Arch"],
    [160, -60, 0, 2, "Boqueria"],
    [161, -59, 3, 3, "Corner Pharmacy"],
    [-150, -100, 0, 1, "Diner"],
  ],
  pins: [[50, 50, "The office", "1 Main Street"]],
};

describe("names on the map", () => {
  // a pen that only remembers what it wrote: seven pixels a letter
  const pen = () => {
    const wrote: string[] = [];
    const nothingToDo = () => {};
    const ctx = {
      measureText: (t: string) => ({ width: t.length * 7 }),
      fillText: (t: string) => void wrote.push(t),
      ...Object.fromEntries(["strokeText", "beginPath", "arc", "fill", "stroke", "save", "restore", "translate", "rotate"].map((n) => [n, nothingToDo])),
    } as unknown as CanvasRenderingContext2D;
    return { ctx, wrote };
  };
  const streets = readStreets({ ...FILE, names: ["West Main Street", ""], blocks: [[0, 0, [-400, 100, 900, 0]]] });
  const places = readPlaces(PLACES);
  const scene = (k: number) => ({ view: { x: 50, y: 47940, k }, w: 600, h: 500, streets, places, hoodNames: [], hood: null, place: null });

  it("writes streets the way the signs do", () => {
    expect(["West 18th Street", "6th Avenue", "7th Avenue South", "West Street", "Avenue C", "Broadway", "East Houston Street"].map(shortStreet)).toEqual([
      "W 18th St",
      "6th Ave",
      "7th Ave South",
      "West St",
      "Avenue C",
      "Broadway",
      "E Houston St",
    ]);
  });
  it("puts pins first and says what each place is", () => {
    expect(places.map((p) => p.note)).toEqual(["1 Main Street", "Landmark", "Food: Spanish", "Pharmacy", "Restaurant"]);
    expect(places[0]).toMatchObject({ x: 50, y: 47950, group: PIN });
  });
  it("shows the pin from afar, and streets and places up close", () => {
    const far = pen();
    drawLabels(far.ctx, scene(0.03));
    expect(far.wrote).toEqual(["The office"]);
    const close = pen();
    const shown = drawLabels(close.ctx, scene(0.8));
    expect(close.wrote).toContain("W Main St");
    expect(shown.map((s) => s.place.name)).toContain("Boqueria");
    // two places on one spot: the better known one keeps it
    expect(close.wrote).not.toContain("Corner Pharmacy");
    const office = shown.find((s) => s.place.group === PIN)!;
    expect(office.box[2] - office.box[0]).toBeGreaterThan(70); // the name can be pressed, not only the dot
  });
});

describe("the city page", () => {
  let now: CityData;
  const sent: [string, string, unknown][] = [];
  beforeEach(() => {
    now = data({ "2027-01-02": [0] });
    sent.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "Path2D",
      class {
        moveTo() {}
        lineTo() {}
        closePath() {}
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method && init.method !== "GET") sent.push([init.method, url, init.body ? JSON.parse(String(init.body)) : null]);
        if (url.includes("/api/city/places")) return new Response(JSON.stringify(PLACES));
        if (url.includes("/api/city/map")) return new Response(JSON.stringify(FILE));
        if (url.includes("/api/city/token")) {
          now = data(now.lit, true);
          return new Response(JSON.stringify({ token: "secret-token" }));
        }
        if (url.includes("/api/city/block")) now = data({});
        return new Response(JSON.stringify(envelope("city", now)));
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists neighborhoods by how much is lit, and finds one", async () => {
    renderWithProviders(<CityPage />, testClient());
    const list = await screen.findByRole("region", { name: "Neighborhoods" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Chelsea50%", "Inwood0%"]);
    fireEvent.change(within(list).getByLabelText("Find a neighborhood"), { target: { value: "chel" } });
    expect(within(list).getAllByRole("listitem")[0].textContent).toBe("Chelsea50%");
    fireEvent.change(within(list).getByLabelText("Find a neighborhood"), { target: { value: "bronx" } });
    expect(list.textContent).toContain("No neighborhood by that name.");
  });

  it("picks the block in the middle with the keyboard and turns it dark", async () => {
    renderWithProviders(<CityPage />, testClient());
    const canvas = await screen.findByRole("application");
    fireEvent.keyDown(canvas, { key: "Enter" });
    const button = await screen.findByRole("button", { name: "Turn it dark" });
    expect(button.parentElement?.textContent).toContain("Main Street, Chelsea. Lit Jan 2, 2027.");
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "I walked this" })).toBeTruthy();
    expect(sent).toEqual([["POST", "/api/city/block", { block: 0, lit: false }]]);
  });

  it("makes the setup link once and asks before replacing it", async () => {
    renderWithProviders(<CityPage />, testClient());
    fireEvent.click(await screen.findByRole("button", { name: "Make the setup link" }));
    const link = await screen.findByRole("link", { name: "Set up OwnTracks" });
    expect(link.getAttribute("href")).toMatch(/^owntracks:\/\/\/config\?inline=/);
    expect(screen.getByText("secret-token")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(screen.queryByText("secret-token")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Make a new setup link" }));
    expect(sent.filter(([m]) => m === "POST")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Yes, replace the old one" })).toBeTruthy();
  });
});
