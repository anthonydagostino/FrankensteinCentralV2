import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ContainerRow, HomelabData } from "../api/types";
import { cardBox, clockWords, shortLine, connectionWords, connections, extraContainers, linkPath, liveFor, nodeBox, rightNow, screenOff } from "../lib/homelab";
import { HomelabWidget } from "../widgets/Homelab";
import { envelope, renderWithProviders, testClient } from "./helpers";

const data: HomelabData = {
  edit: "config/homelab.yaml",
  groups: [{ id: "rack", name: "Rack", detail: "", cells: [0, 0, 4, 9] }],
  nodes: [
    {
      id: "switch",
      kind: "switch",
      name: "Switch",
      model: "TP-Link TL-SG108",
      group: "rack",
      pos: [0, 1],
      ip: null,
      hostname: null,
      port: null,
      probe: null,
      container: null,
      sleep: null,
      wake: null,
      notes: "",
      ports: ["1 to 8"],
      plugs: [
        { port: "1", to: "box", label: "link light on" },
        { port: "2", to: null, label: "" },
      ],
      specs: {},
    },
    {
      id: "box",
      kind: "server",
      name: "OptiPlex",
      model: "Dell micro",
      group: "rack",
      pos: [0, 3],
      ip: "192.168.1.185",
      hostname: "optiplex",
      port: null,
      probe: null,
      container: null,
      sleep: null,
      wake: null,
      notes: "Runs everything.",
      ports: [],
      plugs: [],
      specs: { OS: "Ubuntu" },
    },
    {
      id: "lockin",
      kind: "service",
      name: "Lock-In",
      model: "container",
      group: "rack",
      pos: [2, 3],
      ip: null,
      hostname: null,
      port: 8090,
      probe: "Lock-In",
      container: "lockin",
      sleep: null,
      wake: null,
      notes: "",
      ports: [],
      plugs: [],
      specs: {},
    },
    {
      id: "mon",
      kind: "monitor",
      name: "Monitor 4",
      model: "kiosk",
      group: null,
      pos: [10, 8],
      ip: null,
      hostname: null,
      port: null,
      probe: null,
      container: null,
      sleep: "23:00",
      wake: "07:00",
      notes: "",
      ports: [],
      plugs: [],
      specs: {},
    },
  ],
  photos: [
    {
      src: "/homelab/rack.jpg",
      title: "The rack",
      caption: "Under monitor 1.",
      hotspots: [
        { node: "switch", box: [0.2, 0.4, 0.3, 0.1] },
        { node: "box", box: [0.2, 0.5, 0.3, 0.1] },
      ],
    },
    { src: "/homelab/desk.jpg", title: "The desk", caption: "", hotspots: [{ node: "mon", box: [0.1, 0.1, 0.3, 0.2] }] },
  ],
  links: [
    { from: "switch", to: "box", kind: "ethernet", label: "blue Cat6", from_port: "8", to_port: "" },
    { from: "box", to: "lockin", kind: "usb", label: "docker", from_port: "", to_port: "" },
    { from: "box", to: "mon", kind: "display", label: "kiosk screen", from_port: "", to_port: "" },
  ],
};

const row = (name: string, over: Partial<ContainerRow> = {}): ContainerRow => ({
  id: name,
  short_id: name.slice(0, 4),
  name: `/${name}`,
  display_name: name,
  image: `ghcr.io/x/${name}:latest`,
  state: "running",
  status: "Up 3 days",
  health: "none",
  uptime_seconds: 3 * 86400,
  started_at: null,
  restart_count: 0,
  restart_increased: false,
  exit_code: null,
  url: null,
  critical: false,
  hidden: false,
  project: "home",
  service: name,
  ports: [],
  ...over,
});

function mount(view: "map" | "setup" | "photo" = "map") {
  localStorage.setItem("fc.homelab.view", view);
  const qc = testClient();
  qc.setQueryData(["homelab"], envelope("homelab", data));
  qc.setQueryData(
    ["containers"],
    envelope("containers", {
      summary: { total: 6, running: 5, stopped: 1, paused: 0, restarting: 0, unhealthy: 0, server_version: "27", engine_total: 6 },
      groups: [
        {
          project: "home",
          containers: [
            row("lockin", { ports: ["8090:8090"], restart_count: 2, restart_increased: true }),
            row("pihole", { state: "exited", status: "Exited (0)", uptime_seconds: null }),
          ],
        },
      ],
      restart_allowed: false,
      portainer_url: null,
      generated_at: "",
    }),
  );
  qc.setQueryData(
    ["probes"],
    envelope("probes", {
      probes: [{ name: "Lock-In", url: null, ok: false, status_code: null, latency_ms: null, error: "refused" }],
      checked_at: "2026-12-24T05:00:00Z",
    }),
  );
  renderWithProviders(<HomelabWidget />, qc);
}

describe("homelab layout", () => {
  it("places boxes on the grid, routes lines from facing sides and keeps the card inside the canvas", () => {
    expect(nodeBox(data.nodes[0])).toEqual({ x: 12, y: 82, w: 176, h: 52 });
    const down = linkPath(nodeBox(data.nodes[0]), nodeBox(data.nodes[1]));
    expect(down.startsWith("M 100 134")).toBe(true); // leaves the bottom of the switch
    const side = linkPath(nodeBox(data.nodes[1]), nodeBox(data.nodes[2]));
    expect(side.startsWith("M 188 ")).toBe(true); // leaves the right edge of the box
    const corner = cardBox(nodeBox(data.nodes[3]), 320, 200);
    expect(corner.x + 320).toBeLessThanOrEqual(1400);
    expect(corner.y + 200).toBeLessThanOrEqual(648);
  });
  it("knows when the kiosk screen is dark, across midnight, and says what each node is doing right now", () => {
    const at = (iso: string) => new Date(iso);
    expect(screenOff(at("2026-12-24T04:30:00Z"), "23:00", "07:00")).toBe(true); // 11:30 PM in New York
    expect(screenOff(at("2026-12-24T11:30:00Z"), "23:00", "07:00")).toBe(true); // 6:30 AM
    expect(screenOff(at("2026-12-24T12:30:00Z"), "23:00", "07:00")).toBe(false); // 7:30 AM
    expect(screenOff(at("2026-12-24T18:00:00Z"), "09:00", "17:00")).toBe(true); // 1 PM, a daytime window is off between
    expect(screenOff(at("2026-12-24T18:00:00Z"), null, null)).toBe(false);
    expect(clockWords("07:00")).toBe("7:00 AM");
    expect(clockWords("23:05")).toBe("11:05 PM");
    expect(clockWords("00:15")).toBe("12:15 AM");
    expect(shortLine("container ollama, port 11434, CPU only")).toBe("container ollama");
    expect(shortLine("this dashboard, container frankenstein-central")).toBe("this dashboard");
    expect(shortLine("up 3 d")).toBe("up 3 d");
    const containers = envelope("containers", {
      summary: { total: 2, running: 1, stopped: 1, paused: 0, restarting: 0, unhealthy: 0, server_version: "27", engine_total: 2 },
      groups: [
        {
          project: "home",
          containers: [row("lockin", { restart_increased: true }), row("pihole", { state: "exited", status: "Exited (0)", uptime_seconds: null })],
        },
      ],
      restart_allowed: false,
      portainer_url: null,
      generated_at: "",
    });
    const probes = envelope("probes", { probes: [{ name: "Lock-In", url: null, ok: true, status_code: 200, latency_ms: 12, error: null }], checked_at: "" });
    expect(liveFor(data.nodes[2], containers, probes)).toEqual({ dot: "ok", line: "up 3 d, restarted" }); // the container wins over the probe
    expect(liveFor({ ...data.nodes[2], container: "pihole" }, containers, probes)).toEqual({ dot: "bad", line: "exited" });
    expect(liveFor({ ...data.nodes[2], container: "nothing" }, containers, probes)).toEqual({ dot: "ok", line: "up, 12 ms" }); // falls back to the probe
    expect(liveFor(data.nodes[3], containers, probes, at("2026-12-24T04:30:00Z"))).toEqual({ dot: null, line: "screen off until 7:00 AM" });
    expect(liveFor(data.nodes[3], containers, probes, at("2026-12-24T18:00:00Z"))).toEqual({ dot: null, line: "screen on, off at 11:00 PM" });
    expect(extraContainers(data, containers).map((n) => [n.id, n.name, n.container])).toEqual([["container:/pihole", "pihole", "/pihole"]]);
    expect(rightNow(data, containers, probes, at("2026-12-24T04:30:00Z"))).toEqual([
      "1 of 2 containers running",
      "all 1 services answering",
      "kiosk asleep until 7:00 AM",
    ]);
  });
  it("lists what a node is wired to, in words", () => {
    const c = connections(data.nodes[1], data.links, data.nodes);
    expect(c.map(connectionWords)).toEqual(["Ethernet to Switch, blue Cat6", "USB or Docker to Lock-In, docker", "Display to Monitor 4, kiosk screen"]);
    expect(connectionWords(connections(data.nodes[0], data.links, data.nodes)[0])).toBe("Ethernet to OptiPlex, blue Cat6, port 8");
  });
});

describe("Hardware and network card", () => {
  it("draws every box and line, shows live state, and opens details in place on a click", () => {
    mount();
    expect(screen.getByRole("group", { name: "Hardware and network map" })).toBeTruthy();
    expect(screen.getAllByRole("button").filter((b) => b.getAttribute("aria-expanded") !== null)).toHaveLength(4);
    expect(screen.getByText("5 of 6 containers running")).toBeTruthy();
    expect(screen.getByText("up 3 d, restarted")).toBeTruthy(); // the container's own state, not the probe
    expect([...document.querySelectorAll("path.homelab-link title")].map((t) => t.textContent)).toContain("Ethernet: blue Cat6: Switch to OptiPlex");
    fireEvent.click(screen.getByRole("button", { name: "OptiPlex, Server" }));
    const dialog = screen.getByRole("dialog", { name: "OptiPlex details" });
    expect(dialog.textContent).toContain("optiplex · 192.168.1.185");
    expect(dialog.textContent).toContain("Runs everything.");
    expect(dialog.textContent).toContain("Ubuntu");
    expect(dialog.textContent).toContain("Display to Monitor 4, kiosk screen");
    expect(screen.getByRole("button", { name: "OptiPlex, Server" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // the keyboard works too
    fireEvent.keyDown(screen.getByRole("button", { name: "Switch, Switch" }), { key: "Enter" });
    const sw = screen.getByRole("dialog", { name: "Switch details" });
    expect(sw.textContent).toContain("1 to 8");
    // the port table names what is on each port
    expect(sw.querySelector("table")?.textContent).toContain("OptiPlex");
    expect(sw.querySelector("table")?.textContent).toContain("empty");
    expect(screen.getByText(/edit config\/homelab.yaml/)).toBeTruthy();
    // the status line above the picture and the zoom bar
    expect(screen.getByLabelText("Right now").textContent).toContain("5 of 6 containers running");
    expect(screen.getByLabelText("Right now").textContent).toContain("Lock-In not answering");
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeTruthy();
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("150%")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Hardware and network map" }).getAttribute("viewBox")).not.toBe("0 0 1400 648");
    fireEvent.click(screen.getByRole("button", { name: "Fit the whole picture" }));
    expect(screen.getByRole("group", { name: "Hardware and network map" }).getAttribute("viewBox")).toBe("0 0 1400 648");
    // full screen: with no Fullscreen API (jsdom) the picture becomes a fixed overlay; Escape or the button leaves
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    const root = document.querySelector("[data-fullscreen=on]");
    expect(root?.className).toContain("fixed inset-0");
    expect(screen.getByRole("button", { name: "Exit full screen" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.querySelector("[data-fullscreen=on]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    fireEvent.click(screen.getByRole("button", { name: "Exit full screen" }));
    expect(document.querySelector("[data-fullscreen=on]")).toBeNull();
  });
  it("shows a service's container in its details", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Lock-In, Service" }));
    const d = screen.getByRole("dialog", { name: "Lock-In details" });
    expect(d.textContent).toContain("ghcr.io/x/lockin:latest");
    expect(d.textContent).toContain("Up 3 days");
    expect(d.textContent).toContain("8090:8090");
    expect(d.textContent).toContain("up 3 d, restarted");
  });
});

describe("The photo", () => {
  it("lays hotspots over the real picture and opens the same details", () => {
    mount("photo");
    expect(screen.getByRole("button", { name: "Photo" }).getAttribute("aria-pressed")).toBe("true");
    const group = screen.getByRole("group", { name: "Photo: The rack" });
    expect(group.querySelector("image")?.getAttribute("href")).toBe("/homelab/rack.jpg");
    expect(screen.getByText("Under monitor 1.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "OptiPlex" }));
    expect(screen.getByRole("dialog", { name: "OptiPlex details" }).textContent).toContain("Runs everything.");
    // more than one photo gives tabs; switching closes the card and swaps the picture and its hotspots
    fireEvent.click(screen.getByRole("tab", { name: "The desk" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("group", { name: "Photo: The desk" }).querySelector("image")?.getAttribute("href")).toBe("/homelab/desk.jpg");
    expect(screen.getByRole("button", { name: "Monitor 4" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "OptiPlex" })).toBeNull();
  });
});

describe("The setup picture", () => {
  it("draws every node that has a part, offers the rest as chips, and opens the same details in place", () => {
    mount("setup");
    expect(screen.getByRole("group", { name: "The desk, front on" })).toBeTruthy();
    // the switch, the box and the kiosk monitor are furniture in the picture; the Lock-In chip sits on the wall
    expect(screen.getByRole("button", { name: "OptiPlex" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lock-In" })).toBeTruthy();
    expect(screen.getByText("Not in the picture:")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Monitor 4" })).toBeTruthy();
    // a container no yaml node names gets a chip of its own under "also on the box"
    expect(screen.getByText("ALSO ON THE BOX")).toBeTruthy();
    expect(screen.getByRole("button", { name: "pihole" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "OptiPlex" }));
    expect(screen.getByRole("dialog", { name: "OptiPlex details" }).textContent).toContain("5 of 6 containers running");
    // a drag across the picture ends without a click on it; the chips below must not take that for theirs
    const picture = screen.getByRole("group", { name: "The desk, front on" });
    fireEvent.pointerDown(picture, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(picture, { pointerId: 1, clientX: 90, clientY: 90 });
    fireEvent.pointerUp(picture, { pointerId: 1, clientX: 90, clientY: 90 });
    fireEvent.click(screen.getByRole("button", { name: "Monitor 4" }));
    expect(screen.getByRole("dialog", { name: "Monitor 4 details" }).textContent).toContain("Screen schedule: off at 11:00 PM, on at 7:00 AM");
    fireEvent.click(screen.getByRole("button", { name: "pihole" }));
    expect(screen.getByRole("dialog", { name: "pihole details" }).textContent).toContain("Exited (0)");
    expect(screen.getByRole("button", { name: "Download as PNG" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Full screen" })).toBeTruthy();
    // the toggle swaps to the map and remembers it
    fireEvent.click(screen.getByRole("button", { name: "Wiring map" }));
    expect(screen.getByRole("group", { name: "Hardware and network map" })).toBeTruthy();
    expect(localStorage.getItem("fc.homelab.view")).toBe("map");
  });
});
