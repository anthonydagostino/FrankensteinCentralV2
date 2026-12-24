import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { HomelabData } from "../api/types";
import { cardBox, connectionWords, connections, linkPath, nodeBox } from "../lib/homelab";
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
      notes: "",
      ports: ["1 to 8"],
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
      notes: "Runs everything.",
      ports: [],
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
      notes: "",
      ports: [],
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
      notes: "",
      ports: [],
      specs: {},
    },
  ],
  links: [
    { from: "switch", to: "box", kind: "ethernet", label: "blue Cat6", from_port: "8", to_port: "" },
    { from: "box", to: "lockin", kind: "usb", label: "docker", from_port: "", to_port: "" },
    { from: "box", to: "mon", kind: "display", label: "kiosk screen", from_port: "", to_port: "" },
  ],
};

function mount(view: "map" | "setup" = "map") {
  localStorage.setItem("fc.homelab.view", view);
  const qc = testClient();
  qc.setQueryData(["homelab"], envelope("homelab", data));
  qc.setQueryData(
    ["containers"],
    envelope("containers", {
      summary: { total: 6, running: 5, stopped: 1, paused: 0, restarting: 0, unhealthy: 0, server_version: "27", engine_total: 6 },
      containers: [],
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
    expect(screen.getByText("refused")).toBeTruthy();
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
    expect(screen.getByRole("dialog", { name: "Switch details" }).textContent).toContain("1 to 8");
    expect(screen.getByText(/edit config\/homelab.yaml/)).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "OptiPlex" }));
    expect(screen.getByRole("dialog", { name: "OptiPlex details" }).textContent).toContain("5 of 6 containers running");
    fireEvent.click(screen.getByRole("button", { name: "Monitor 4" }));
    expect(screen.getByRole("dialog", { name: "Monitor 4 details" })).toBeTruthy();
    // the toggle swaps to the map and remembers it
    fireEvent.click(screen.getByRole("button", { name: "Wiring map" }));
    expect(screen.getByRole("group", { name: "Hardware and network map" })).toBeTruthy();
    expect(localStorage.getItem("fc.homelab.view")).toBe("map");
  });
});
