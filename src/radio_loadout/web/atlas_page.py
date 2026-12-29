"""Local Atlas page. No Builder state, directory override or device access."""

import json
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from radio_loadout import input_limits
from radio_loadout.radio_settings import settings_catalog
from radio_loadout.web.repeater_fixture import repeater_pilot_fixture

ROOT = Path(__file__).with_name("atlas")
PROFILE = "baofeng-bf-f8hp-pro-v053-us"
POLICY = (
    "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; "
    "img-src 'self' data: https://basemap.nationalmap.gov https://tiles.maps.eox.at; "
    "connect-src 'self' https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/ "
    "https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/11/ "
    "https://photon.komoot.io/api/ https://router.project-osrm.org/route/v1/driving/; "
    "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
)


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


def register_atlas(application: FastAPI, templates: Jinja2Templates) -> None:
    files = StaticFiles(directory=ROOT)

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
                "limits": input_limits.public_limits(),
            }},
            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                     "Content-Security-Policy": POLICY, "X-Content-Type-Options": "nosniff",
                     "Permissions-Policy": "serial=(), geolocation=(), usb=()"},
        )
