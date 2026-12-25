"""The task board. Reading and moving a task work from the kiosk too (a read-only session); adding, editing and
deleting need the full session."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..auth import has_session, require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/tasks", tags=["tasks"], dependencies=[Depends(require_read)])


class TaskBody(BaseModel):
    title: str | None = None
    notes: str | None = None
    priority: str | None = None
    status: str | None = None
    due_date: str | None = None
    due_time: str | None = None
    category: str | None = None
    repeat: str | None = None


class NewTaskBody(TaskBody):
    client_id: str | None = Field(default=None, max_length=64)


@router.get("")
async def list_tasks(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return make_envelope("tasks", state.tasks.summary(), fetched_at=iso(utcnow()))


@router.post("", dependencies=[Depends(require_write)])
async def add_task(body: NewTaskBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        return {"ok": True, "task": state.tasks.add(body.model_dump(exclude_unset=True, exclude={"client_id"}), body.client_id)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/{task_id}")
async def update_task(task_id: int, body: TaskBody, request: Request, state: AppState = Depends(get_state)) -> dict[str, Any]:
    fields = body.model_dump(exclude_unset=True)
    if set(fields) - {"status"} and not has_session(request):
        raise HTTPException(status_code=403, detail="Kiosk sessions can move tasks but not edit them")
    try:
        return {"ok": True, "task": state.tasks.update(task_id, fields)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such task") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/{task_id}", dependencies=[Depends(require_write)])
async def delete_task(task_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.tasks.delete(task_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such task") from exc
    return {"ok": True}
