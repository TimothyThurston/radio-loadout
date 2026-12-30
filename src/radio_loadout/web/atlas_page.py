"""Local Atlas page. No Builder state, directory override or radio access."""

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import Field, StringConstraints

from radio_loadout import input_limits
from radio_loadout.radio_settings import settings_catalog
from radio_loadout.repeater_directory import CatalogFields, RepeaterRecord, validate_catalog
from radio_loadout.web.repeater_fixture import repeater_pilot_fixture

ROOT = Path(__file__).with_name("atlas")
PROFILE = "baofeng-bf-f8hp-pro-v053-us"
POLICY = (
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; style-src-attr 'unsafe-inline'; "
    "img-src 'self' data: blob: https://basemap.nationalmap.gov https://tiles.maps.eox.at; "
    "connect-src 'self' https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/ "
    "https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/11/ "
    "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/ "
    "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/ "
    "https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/ "
    "https://photon.komoot.io/api/ https://router.project-osrm.org/route/v1/driving/; "
    "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
)


class DigitalAccess(CatalogFields):
    network: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
    talkgroup: Annotated[int, Field(ge=1, le=16_777_214)]
    color_code: Annotated[int, Field(ge=0, le=15)]
    slot: Annotated[int, Field(ge=1, le=2)]


class DigitalRecord(RepeaterRecord):
    mode: Literal["DMR"]
    input_tone: None = None
    output_tone: None = None
    dmr: DigitalAccess


def atlas_records(payload):
    # Atlas v2 adds DMR only to this read-only workflow. Builder stays on v1.
    if not isinstance(payload, dict) or payload.get("schema_version") != 2:
        return validate_catalog(payload)
    rows = payload.get("records")
    if (type(payload["schema_version"]) is not int or set(payload) != {"schema_version", "records"}
            or not isinstance(rows, list)):
        raise ValueError("Invalid Atlas directory.")
    records = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            raise TypeError("Invalid Atlas record.")
        model = DigitalRecord if row.get("mode") == "DMR" else RepeaterRecord
        record = model.model_validate(row)
        if record.id in seen:
            raise ValueError("Duplicate record ID.")
        seen.add(record.id)
        records.append(record)
    return records


def atlas_available(request: Request) -> bool:
    return bool(
        request.app.state.atlas_enabled and request.client
        and request.client.host in {"127.0.0.1", "::1"}
        and request.url.hostname in {"localhost", "127.0.0.1", "::1"}
    )


@lru_cache(maxsize=1)
def _examples() -> dict:
    # Keep Atlas data off the home and channel builder paths.
    return {
        "drives": json.loads((ROOT / "drives.json").read_text(encoding="utf-8")),
        "tiles": list(json.loads((ROOT / "credits.json").read_text(encoding="utf-8"))),
    }


def register_atlas(application: FastAPI, templates: Jinja2Templates, directory: Path | None = None) -> None:
    files = StaticFiles(directory=ROOT)

    @application.get("/atlas/directory", include_in_schema=False)
    def directory_snapshot(request: Request) -> Response:
        if directory is None or not atlas_available(request):
            raise HTTPException(status_code=404)
        # Only the operator can choose the source. Never send a path, rejected
        # record, or a validation exception containing catalog data to the page.
        headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        try:
            if not directory.is_file():
                raise ValueError
            with directory.open("rb") as stream:
                raw = stream.read(5 * 1024 * 1024 + 1)
            if len(raw) > 5 * 1024 * 1024:
                raise ValueError
            payload = json.loads(raw.decode("utf-8"))
            if isinstance(payload, dict) and isinstance(payload.get("records"), list) and len(payload["records"]) > 10000:
                raise ValueError
            records = atlas_records(payload)
        except (OSError, ValueError, TypeError, RecursionError):
            raise HTTPException(status_code=503, detail="Local directory unavailable or invalid.", headers=headers) from None
        approved = [row.model_dump(mode="json") for row in records if row.review_status == "approved"]
        return JSONResponse({"catalog": {"schema_version": payload["schema_version"], "records": approved},
                             "excluded": len(records) - len(approved)}, headers=headers)

    @application.get("/atlas/files/{path:path}", include_in_schema=False)
    async def atlas_file(request: Request, path: str) -> Response:
        if not atlas_available(request):
            raise HTTPException(status_code=404)
        return await files.get_response(files.get_path({**request.scope, "path": "/" + path,
                                                        "root_path": ""}), request.scope)

    @application.get("/atlas", include_in_schema=False)
    def atlas(request: Request) -> Response:
        if not atlas_available(request):
            raise HTTPException(status_code=404)
        # The loopback Builder's optional local catalog is private to that workflow.
        fixture = repeater_pilot_fixture()
        if not fixture or len(fixture["catalog"]["records"]) != 5:
            raise HTTPException(status_code=503, detail="Atlas practice fixtures unavailable.")
        catalog = settings_catalog(PROFILE)
        if catalog["radio_profile"]["revision"] != 1:
            raise HTTPException(status_code=503, detail="Review the new Atlas profile revision.")
        return templates.TemplateResponse(
            request=request, name="atlas.html",
            context={"atlas": {
                **_examples(), "sites": fixture["catalog"]["records"],
                "origins": fixture["zip_origins"], "catalog": catalog,
                "limits": input_limits.public_limits(), "has_directory": directory is not None,
            }},
            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                     "Content-Security-Policy": POLICY, "X-Content-Type-Options": "nosniff",
                     "Permissions-Policy": "serial=(), geolocation=(self), usb=()"},
        )
