import { beforeEach, describe, expect, it } from "vitest";
import { applyEvent, createLineParser, historyForModel, loadChat, saveChat, type ChatMessage } from "../lib/chat";

describe("createLineParser", () => {
  it("joins lines split across network chunks and skips junk", () => {
    const parse = createLineParser();
    expect(parse('{"type":"delta","te')).toEqual([]);
    expect(parse('xt":"Hel"}\n{"type":"delta","text":"lo"}\nnot json\n')).toEqual([
      { type: "delta", text: "Hel" },
      { type: "delta", text: "lo" },
    ]);
    expect(parse('{"type":"done","stats":{"tokens":2}}')).toEqual([]);
    expect(parse("", true)).toEqual([{ type: "done", stats: { tokens: 2 } }]);
  });
});

describe("applyEvent", () => {
  it("appends text, then stats or an error", () => {
    let reply: ChatMessage = { role: "assistant", content: "" };
    reply = applyEvent(reply, { type: "delta", text: "Hi" });
    reply = applyEvent(reply, { type: "delta", text: " there" });
    expect(reply.content).toBe("Hi there");
    const stats = { tokens: 2, prompt_tokens: 1, seconds: 0.5, tokens_per_second: 4 };
    expect(applyEvent(reply, { type: "done", stats }).stats).toEqual(stats);
    expect(applyEvent(reply, { type: "error", error: "boom" })).toMatchObject({ content: "Hi there", error: "boom" });
  });
});

describe("history and storage", () => {
  beforeEach(() => localStorage.clear());

  it("leaves failed empty replies out of what the model sees", () => {
    const msgs: ChatMessage[] = [
      { role: "user", content: "a" },
      { role: "assistant", content: "", error: "Stopped" },
      { role: "user", content: "b" },
    ];
    expect(historyForModel(msgs).map((m) => m.content)).toEqual(["a", "b"]);
  });

  it("round trips the conversation and drops malformed entries", () => {
    saveChat([{ role: "user", content: "hello" }]);
    expect(loadChat()).toEqual([{ role: "user", content: "hello" }]);
    localStorage.setItem("fc.chat", JSON.stringify([{ role: "system", content: "x" }, { role: "assistant", content: "ok" }, null]));
    expect(loadChat()).toEqual([{ role: "assistant", content: "ok" }]);
    localStorage.setItem("fc.chat", "{broken");
    expect(loadChat()).toEqual([]);
    saveChat([]);
    expect(localStorage.getItem("fc.chat")).toBeNull();
  });
});
