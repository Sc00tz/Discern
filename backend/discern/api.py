"""The HTTP and WebSocket API the browser talks to."""

from __future__ import annotations

import asyncio
import base64
import secrets
from typing import Any, Protocol

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __version__, model, releases
from .paths import PathError
from .settings import Settings


class EngineLike(Protocol):
    settings: Settings
    revision: int
    busy: bool
    locked_options: dict[str, str]

    def submit(self, fn: Any, *args: Any, **kwargs: Any) -> Any: ...

    def submit_change(self, fn: Any, *args: Any, **kwargs: Any) -> Any: ...


class ActionRequest(BaseModel):
    action: str
    ids: list[str] = Field(default_factory=list)
    target: str | None = None
    text: str | None = None
    paths: list[str] = Field(default_factory=list)


class IdsRequest(BaseModel):
    ids: list[str] = Field(default_factory=list)


class EditRequest(BaseModel):
    ids: list[str]
    tag: str
    values: list[str] | None = None
    revert: bool = False


class NamingRequest(BaseModel):
    id: str | None = None
    title: str | None = None
    script: str | None = None


class SearchRequest(BaseModel):
    ids: list[str] = Field(default_factory=list)
    query: str | None = None


class UseReleaseRequest(BaseModel):
    ids: list[str]
    mbid: str


class PluginInstallRequest(BaseModel):
    url: str


class PluginEnableRequest(BaseModel):
    allow_desktop: bool = False


class SwitchRequest(BaseModel):
    mbid: str


class PreviewRequest(BaseModel):
    ids: list[str] = Field(default_factory=list)
    script: str | None = None


def _authorized(header: str | None, password: str) -> bool:
    if not header or not header.lower().startswith("basic "):
        return False
    try:
        _, _, given = base64.b64decode(header[6:]).decode("utf-8").partition(":")
    except (ValueError, UnicodeDecodeError):
        return False
    return secrets.compare_digest(given.encode(), password.encode())


def create_app(engine: EngineLike) -> FastAPI:
    settings = engine.settings
    app = FastAPI(title="Discern", version=__version__, docs_url="/api/docs", openapi_url="/api/openapi.json")

    async def _wait(future: Any) -> Any:
        try:
            return await asyncio.wrap_future(future)
        except (model.ActionError, PathError) as err:
            raise HTTPException(status_code=400, detail=str(err)) from None

    async def run(fn: Any, *args: Any, **kwargs: Any) -> Any:
        """Read something on the Qt thread."""
        return await _wait(engine.submit(fn, *args, **kwargs))

    async def later(fn: Any, *args: Any, timeout: float = 60) -> Any:
        """Start something on the Qt thread that MusicBrainz answers later, and wait for the answer."""
        pending = await run(fn, *args)
        try:
            return await asyncio.wait_for(_wait(pending), timeout)
        except TimeoutError:
            raise HTTPException(status_code=504, detail="MusicBrainz didn't answer in time; try again") from None

    async def change(fn: Any, *args: Any, **kwargs: Any) -> Any:
        """Change something on the Qt thread; browsers then refresh."""
        return await _wait(engine.submit_change(fn, *args, **kwargs))

    if settings.password:

        @app.middleware("http")
        async def basic_auth(request: Request, call_next: Any) -> Any:
            if request.url.path != "/api/health" and not _authorized(request.headers.get("authorization"), settings.password or ""):
                return JSONResponse(
                    {"detail": "authentication required"},
                    status_code=401,
                    headers={"WWW-Authenticate": 'Basic realm="Discern"'},
                )
            return await call_next(request)

    @app.get("/api/health", include_in_schema=False)
    async def health() -> dict:
        return {"ok": True}

    @app.get("/api/info")
    async def info() -> dict:
        return {"version": __version__, "music_dirs": [str(p) for p in settings.music_dirs], "columns": model.columns_catalog()}

    @app.get("/api/state")
    async def state(cols: str = "") -> dict:
        snap = await run(engine.snapshot, [c for c in cols.split(",") if c])
        snap["revision"] = engine.revision
        return snap

    @app.post("/api/action")
    async def action(req: ActionRequest) -> dict:
        return await change(model.run_action, engine.ids, engine.roots, req.action, req.ids, req.target, req.text, req.paths)

    @app.post("/api/metadata")
    async def metadata(req: IdsRequest) -> dict:
        return await run(model.metadata_view, engine.ids, req.ids)

    @app.post("/api/metadata/edit")
    async def metadata_edit(req: EditRequest) -> dict:
        return await change(model.edit_tag, engine.ids, req.ids, req.tag, req.values, req.revert)

    @app.post("/api/releases/search")
    async def release_search(req: SearchRequest) -> dict:
        query = req.query
        out = await later(releases.search, engine.ids, req.ids, query)
        out["query"] = query if query is not None else await run(releases.default_query, engine.ids, req.ids)
        return out

    @app.post("/api/releases/use")
    async def release_use(req: UseReleaseRequest) -> dict:
        return await change(releases.use_release, engine.ids, req.ids, req.mbid)

    @app.get("/api/albums/{oid}/versions")
    async def album_versions(oid: str) -> dict:
        return await later(releases.versions, engine.ids, oid)

    @app.post("/api/albums/{oid}/switch")
    async def album_switch(oid: str, req: SwitchRequest) -> dict:
        return await change(releases.switch_version, engine.ids, oid, req.mbid)

    @app.get("/api/plugins")
    async def plugins_list() -> dict:
        return await run(lambda: engine.plugins.list())

    @app.post("/api/plugins/install")
    async def plugins_install(req: PluginInstallRequest) -> dict:
        return await change(lambda: engine.plugins.install(req.url))

    @app.post("/api/plugins/{uuid}/enable")
    async def plugins_enable(uuid: str, req: PluginEnableRequest) -> dict:
        return await change(lambda: engine.plugins.enable(uuid, req.allow_desktop))

    @app.post("/api/plugins/{uuid}/disable")
    async def plugins_disable(uuid: str) -> dict:
        return await change(lambda: engine.plugins.disable(uuid))

    @app.post("/api/plugins/{uuid}/update")
    async def plugins_update(uuid: str) -> dict:
        return await change(lambda: engine.plugins.update(uuid))

    @app.delete("/api/plugins/{uuid}")
    async def plugins_uninstall(uuid: str) -> dict:
        return await change(lambda: engine.plugins.uninstall(uuid))

    @app.put("/api/plugins/{uuid}/options")
    async def plugins_options(uuid: str, values: dict[str, Any]) -> dict:
        return await change(lambda: engine.plugins.set_options(uuid, values))

    @app.get("/api/image/{oid}/{which}/{index}")
    async def image(oid: str, which: str, index: int) -> Response:
        found = await run(model.image_bytes, engine.ids, oid, which, index)
        if found is None:
            raise HTTPException(status_code=404, detail="no such image")
        data, mime = found
        return Response(content=data, media_type=mime, headers={"Cache-Control": "private, max-age=300"})

    @app.get("/api/fs")
    async def fs(path: str | None = None) -> dict:
        exts = await run(engine.supported_extensions)
        try:
            return engine.roots.listing(path, exts)
        except (PathError, OSError) as err:
            raise HTTPException(status_code=400, detail=str(err)) from None

    @app.get("/api/options")
    async def options() -> dict:
        return await run(model.options_view, engine.locked_options)

    @app.get("/api/options/all")
    async def options_all(q: str | None = None) -> list[dict]:
        return await run(model.all_options, q, engine.locked_options)

    @app.put("/api/options")
    async def options_set(values: dict[str, Any]) -> dict:
        return await run(model.set_options, engine.roots, values, engine.locked_options)

    @app.put("/api/naming")
    async def naming_set(req: NamingRequest) -> dict:
        return await run(model.set_naming, req.id, req.title, req.script)

    @app.post("/api/naming/preview")
    async def naming_preview(req: PreviewRequest) -> list[dict]:
        return await run(model.naming_preview, engine.ids, engine.roots, req.ids, req.script)

    @app.websocket("/api/events")
    async def events(ws: WebSocket) -> None:
        if settings.password and not _authorized(ws.headers.get("authorization"), settings.password):
            await ws.close(code=4401)
            return
        await ws.accept()
        last = None
        try:
            while True:
                current = (engine.revision, engine.busy)
                if current != last:
                    last = current
                    await ws.send_json({"revision": current[0], "busy": current[1]})
                await asyncio.sleep(0.2)
        except (WebSocketDisconnect, RuntimeError):
            return

    if settings.static_dir and settings.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="ui")

    return app
