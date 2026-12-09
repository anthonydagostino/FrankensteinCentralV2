"""Local LLM chat: the streamed events, what Ollama's answers turn into, and who may chat."""

from __future__ import annotations

import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import auth as authlib
from app.main import app, build_state
from app.settings import Settings, get_settings

OLLAMA = "http://ollama:11434"


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    app.state.fc = build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "llm.db"))
    authlib._attempts.clear()
    c = TestClient(app)
    c.post("/api/auth/login", json={"password": "x"})
    yield c
    app.dependency_overrides.pop(get_settings, None)


def use(**values) -> Settings:
    settings = get_settings().model_copy(update=values)
    app.dependency_overrides[get_settings] = lambda: settings
    return settings


def events(resp: httpx.Response) -> list[dict]:
    return [json.loads(line) for line in resp.text.splitlines() if line.strip()]


def ask(client: TestClient, text: str = "hi", **extra) -> httpx.Response:
    return client.post("/api/llm/chat", json={"messages": [{"role": "user", "content": text}], **extra})


def test_mock_mode_streams_a_canned_reply(client):
    use(mock_llm=True)
    status = client.get("/api/llm").json()
    assert status["module"] == "llm" and status["status"] == "ok" and status["data"]["mocked"] is True
    resp = ask(client, "hello there")
    assert resp.status_code == 200 and resp.headers["content-type"].startswith("application/x-ndjson")
    evs = events(resp)
    assert evs[-1]["type"] == "done"
    assert "hello there" in "".join(e["text"] for e in evs if e["type"] == "delta")


def test_unconfigured_is_disabled_with_a_hint(client):
    use(mock_llm=False, ollama_url="")
    body = client.get("/api/llm").json()
    assert body["status"] == "disabled" and body["configured"] is False and "OLLAMA_URL" in body["setup_hint"]
    assert ask(client).status_code == 503


@respx.mock
def test_status_lists_installed_models_and_flags_a_missing_default(client):
    use(mock_llm=False, ollama_url="ollama:11434", ollama_model="llama:3b")
    respx.get(f"{OLLAMA}/api/tags").respond(json={"models": [{"name": "phi:2b"}, {"name": "llama:3b"}]})
    body = client.get("/api/llm").json()
    assert body["status"] == "ok" and body["data"]["models"] == ["llama:3b", "phi:2b"]
    use(mock_llm=False, ollama_url="ollama:11434", ollama_model="gone:7b")
    body = client.get("/api/llm").json()
    assert body["status"] == "degraded" and "gone:7b" in body["error"]


@respx.mock
def test_status_reports_an_unreachable_ollama_without_failing(client):
    use(mock_llm=False, ollama_url=OLLAMA)
    respx.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("refused"))
    body = client.get("/api/llm").json()
    assert body["status"] == "error" and "not reachable" in body["error"] and body["data"]["models"] == []


@respx.mock
def test_chat_relays_ollama_chunks_and_stats(client):
    use(mock_llm=False, ollama_url=OLLAMA, ollama_model="llama:3b")
    chunks = [
        {"message": {"role": "assistant", "content": "Hel"}, "done": False},
        {"message": {"role": "assistant", "content": "lo"}, "done": False},
        {
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "eval_count": 14,
            "eval_duration": 2_000_000_000,
            "total_duration": 3_500_000_000,
            "prompt_eval_count": 9,
        },
    ]
    route = respx.post(f"{OLLAMA}/api/chat").respond(content="\n".join(json.dumps(c) for c in chunks) + "\n")
    evs = events(ask(client, "say hello", model="phi:2b"))
    assert [e["text"] for e in evs if e["type"] == "delta"] == ["Hel", "lo"]
    assert evs[-1] == {"type": "done", "stats": {"tokens": 14, "prompt_tokens": 9, "seconds": 3.5, "tokens_per_second": 7.0}}
    sent = json.loads(route.calls.last.request.content)
    assert sent == {"model": "phi:2b", "messages": [{"role": "user", "content": "say hello"}], "stream": True}


@respx.mock
def test_chat_turns_ollama_errors_into_an_error_event(client):
    use(mock_llm=False, ollama_url=OLLAMA)
    respx.post(f"{OLLAMA}/api/chat").respond(404, json={"error": "model 'x' not found"})
    assert events(ask(client)) == [{"type": "error", "error": "Ollama: model 'x' not found"}]
    respx.post(f"{OLLAMA}/api/chat").mock(side_effect=httpx.ConnectError("refused"))
    assert events(ask(client))[-1]["type"] == "error"
    respx.post(f"{OLLAMA}/api/chat").respond(content=json.dumps({"message": {"content": "Hal"}, "done": False}) + "\n")
    assert events(ask(client))[-1] == {"type": "error", "error": "Ollama closed the stream before the reply finished"}


def test_chat_validates_the_conversation(client):
    use(mock_llm=True)
    assert client.post("/api/llm/chat", json={"messages": []}).status_code == 422
    assert client.post("/api/llm/chat", json={"messages": [{"role": "system", "content": "x"}]}).status_code == 422
    assert client.post("/api/llm/chat", json={"messages": [{"role": "assistant", "content": "x"}]}).status_code == 400
    assert ask(client, "x" * 20_001).status_code == 422
    assert ask(client, model="bad name; rm").status_code == 400


def test_kiosk_and_anonymous_cannot_chat(client):
    use(mock_llm=True)
    anon = TestClient(app)
    assert anon.get("/api/llm").status_code == 401
    assert ask(anon).status_code == 401
    kiosk = TestClient(app)
    kiosk.get(f"/kiosk?token={get_settings().kiosk_token}", follow_redirects=False)
    assert ask(kiosk).status_code == 403
