"""The Atlas pilot is a separate, explicitly requested development page."""

import gzip
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from radio_loadout.radio_settings import settings_catalog
from radio_loadout.web.app import create_app, create_development_app
from radio_loadout.web.production import create_app as create_production_app
from radio_loadout.web.repeater_fixture import repeater_pilot_fixture


def local(app, host="localhost", client="127.0.0.1"):
    return TestClient(app, base_url=f"http://{host}", client=(client, 50000))


def assert_hidden(client):
    for path in ("/", "/builder"):
        response = client.get(path)
        assert response.status_code == 200
        assert "/atlas" not in response.text
        assert "atlas-review" not in response.text
    for path in ("/atlas", "/atlas/files/atlas.css", "/atlas/files/itm.wasm", "/atlas/files/dfw-dem.gz", "/static/atlas/dfw-dem.gz"):
        assert client.get(path).status_code == 404


def test_atlas_requires_explicit_development_opt_in(monkeypatch):
    monkeypatch.delenv("RADIO_LOADOUT_ATLAS", raising=False)
    assert_hidden(local(create_development_app()))
    monkeypatch.setenv("RADIO_LOADOUT_ATLAS", "1")
    assert_hidden(local(create_app()))
    assert_hidden(local(create_production_app()))
    dev = local(create_development_app())
    for path in ("/", "/builder"):
        page = dev.get(path).text
        assert 'href="/atlas"' in page
        assert "/atlas/files/" not in page
        assert "repeater-pilot-fixture" not in page
    builder = dev.get("/builder").text
    assert 'id="atlas-review"' in builder
    for filename in ("atlas-bridge.js", "atlas-builder.js", "atlas-review.css"):
        assert f"/static/{filename}" in builder
        assert dev.get(f"/static/{filename}").status_code == 200
    assert "/atlas" not in dev.get("/openapi.json").text


@pytest.mark.parametrize(("host", "client"), [("localhost", "192.0.2.1"), ("example.org", "127.0.0.1")])
def test_atlas_requires_local_host_and_peer(host, client):
    assert_hidden(local(create_app(atlas_enabled=True), host, client))


def test_atlas_uses_only_bundled_examples_and_host_profile(tmp_path):
    client = local(create_app(atlas_enabled=True, repeater_pilot_enabled=True,
                              repeater_catalog_path=tmp_path / "unavailable.json"))
    page = client.get("/atlas")
    assert page.status_code == 200
    assert page.headers["cache-control"] == "no-store"
    assert "script-src 'self' 'wasm-unsafe-eval';" in page.headers["content-security-policy"]
    assert page.headers["referrer-policy"] == "no-referrer"
    payload = json.loads(re.search(r'id="atlas-data">(.*?)</script>', page.text)[1])
    assert payload["sites"] == repeater_pilot_fixture()["catalog"]["records"]
    assert len(payload["sites"]) == 5
    assert payload["catalog"] == json.loads(json.dumps(settings_catalog("baofeng-bf-f8hp-pro-v053-us")))
    assert len(payload["tiles"]) == 55
    paths = re.findall(r'(?:src|href)="(/[^"]+\.(?:js|css))"', page.text)
    assert "/static/loadout-format.js" in paths
    assert "/atlas/files/bootstrap.js" in paths
    assert "/atlas/files/atlas.css" in paths
    assert "/atlas/files/projects.css" in paths
    orbit_scripts = ["satellite.min.js", "orbit.js", "orbit-map.js", "orbit-ui.js", "ui.js"]
    positions = [paths.index("/atlas/files/" + name) for name in orbit_scripts]
    assert positions == sorted(positions)
    assert paths.index("/atlas/files/grid-jobs.js") < paths.index("/atlas/files/coverage.js")
    worker = client.get("/atlas/files/grid-worker.js")
    assert worker.status_code == 200
    assert "javascript" in worker.headers["content-type"]
    assert "/atlas/files/grid-worker.js" not in paths
    assert "/atlas/files/validation.css" in paths
    study_scripts = ["field.js", "field-ui.js", "validation.js", "validation-ui.js", "ui.js"]
    indices = [paths.index("/atlas/files/" + script) for script in study_scripts]
    assert indices == sorted(indices)
    assert "/atlas/files/emergency.css" in paths
    plan_scripts = ["network-ui.js", "emergency.js", "emergency-ui.js", "ui.js"]
    indices = [paths.index("/atlas/files/" + script) for script in plan_scripts]
    assert indices == sorted(indices)
    assert "/atlas/files/hf.css" in paths
    hf_scripts = ["orbit-map.js", "hf.js", "hf-ui.js", "ui.js"]
    indices = [paths.index("/atlas/files/" + script) for script in hf_scripts]
    assert indices == sorted(indices)
    assert gzip.decompress(client.get("/atlas/files/hf-ccir.gz").content).startswith(b"ATLHF001")
    assert "/atlas/files/orbit.css" in paths
    rings = json.loads(gzip.decompress(client.get("/atlas/files/world-land.gz").content))
    assert len(rings) > 100
    assert "/atlas/files/terrain.js" in paths
    assert "/atlas/files/terrain-render.js" in paths
    assert "/atlas/files/terrain-ui.js" in paths
    assert "/atlas/files/terrain.css" in paths
    assert "/atlas/files/itm.css" in paths
    assert paths.index("/atlas/files/itm.js") < paths.index("/atlas/files/radio.js")
    assert paths.index("/atlas/files/itm-ui.js") < paths.index("/atlas/files/ui.js")
    binary = client.get("/atlas/files/itm.wasm")
    assert binary.content.startswith(b"\0asm")
    assert "'unsafe-eval'" not in page.headers["content-security-policy"]
    assert "/atlas/files/dmr.css" in paths
    assert paths.index("/atlas/files/dmr.js") < paths.index("/atlas/files/discovery.js") < paths.index("/atlas/files/dmr-ui.js")
    assert page.headers["permissions-policy"] == "serial=(), geolocation=(self), usb=()"
    assert "/atlas/files/switching.css" in paths
    assert paths.index("/atlas/files/switching.js") < paths.index("/atlas/files/switching-ui.js") < paths.index("/atlas/files/tracking-ui.js")
    assert "/atlas/files/tracking.css" in paths
    assert paths.index("/atlas/files/tracking.js") < paths.index("/atlas/files/tracking-ui.js") < paths.index("/atlas/files/ui.js")
    assert "/atlas/files/offline.css" in paths
    assert paths.index("/atlas/files/offline-store.js") < paths.index("/atlas/files/tiles.js")
    assert paths.index("/atlas/files/ui.js") < paths.index("/atlas/files/offline-ui.js")
    assert paths.index("/atlas/files/ui.js") < paths.index("/atlas/files/project-store.js") < paths.index("/atlas/files/projects.js")
    for path in paths:
        assert client.get(path).status_code == 200
    for tile in payload["tiles"]:
        assert client.get("/atlas/files/assets/" + tile).headers["content-type"].startswith("image/")
    for pack in ("dfw-dem", "dfw-cover", "austin-region", "places.json"):
        assert gzip.decompress(client.get(f"/atlas/files/{pack}.gz").content)
    assert client.get("/atlas/files/%2E%2E/app.py").status_code == 404


def test_directory_snapshot_is_opt_in_approved_only_and_separate_from_builder(monkeypatch):
    path = Path(__file__).parent / "e2e" / "fixtures" / "atlas-directory.json"
    endpoint = "/atlas/directory"
    monkeypatch.setenv("RADIO_LOADOUT_ATLAS_CATALOG_PATH", str(path))
    monkeypatch.setenv("RADIO_LOADOUT_ATLAS", "1")
    monkeypatch.delenv("RADIO_LOADOUT_REPEATER_PILOT", raising=False)
    dev = create_development_app()
    client = local(dev)
    page = client.get("/atlas").text
    assert 'value="host"' in page and "study-east" not in page and str(path) not in page
    assert "study-east" not in client.get("/builder").text
    assert endpoint not in client.get("/openapi.json").text
    response = client.get(endpoint)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["excluded"] == 2
    records = response.json()["catalog"]["records"]
    assert len(records) == 4 and all(row["review_status"] == "approved" for row in records)
    assert records[0]["source_ref"] == "Test bulletin <u>East</u>"
    assert records[0]["last_verified_on"] == "2025-04-02"
    assert "HIDDEN" not in response.text
    assert local(dev, client="192.0.2.1").get(endpoint).status_code == 404
    assert local(dev, host="example.org").get(endpoint).status_code == 404
    assert local(create_app(atlas_enabled=True, repeater_catalog_path=path)).get(endpoint).status_code == 404
    assert local(create_production_app()).get(endpoint).status_code == 404
    monkeypatch.delenv("RADIO_LOADOUT_ATLAS")
    assert local(create_development_app()).get(endpoint).status_code == 404


def test_directory_revalidates_every_snapshot_with_no_partial_results(tmp_path):
    path = tmp_path / "private-path.json"
    client = local(create_app(atlas_enabled=True, atlas_catalog_path=path))
    endpoint = "/atlas/directory"
    assert client.get(endpoint).status_code == 503
    first = repeater_pilot_fixture()["catalog"]["records"][0]
    hidden = dict(first, id="second", review_status="pending", last_verified_on=None)
    for invalid in (dict(hidden, output_hz=0), dict(hidden, id=first["id"]),
                    dict(hidden, review_status="approved"), dict(hidden, last_verified_on="2999-12-31")):
        path.write_text(json.dumps({"schema_version": 1, "records": [first, invalid]}), encoding="utf-8")
        response = client.get(endpoint)
        assert response.status_code == 503
        assert response.headers["cache-control"] == "no-store"
        assert path.name not in response.text and first["callsign"] not in response.text
    path.write_text(json.dumps({"schema_version": 1, "records": [hidden]}), encoding="utf-8")
    assert client.get(endpoint).json() == {"catalog": {"schema_version": 1, "records": []}, "excluded": 1}
    path.write_bytes(b" " * (5 * 1024 * 1024 + 1))
    assert client.get(endpoint).status_code == 503
    assert client.get("/atlas").status_code == 200


def test_atlas_v2_directory_validates_digital_access_and_filters_review_status(tmp_path):
    path = tmp_path / "dmr.json"
    client = local(create_app(atlas_enabled=True, atlas_catalog_path=path))
    first = repeater_pilot_fixture()["catalog"]["records"][0]
    access = {"network": "Practice", "talkgroup": 91, "color_code": 0, "slot": 2}
    digital = dict(first, id="digital", mode="DMR", input_tone=None, output_tone=None, dmr=access)

    def fetch(records, version=2):
        path.write_text(json.dumps({"schema_version": version, "records": records}))
        return client.get("/atlas/directory")

    response = fetch([first, digital, dict(digital, id="hidden", review_status="pending")])
    assert response.status_code == 200
    assert response.json()["excluded"] == 1
    catalog = response.json()["catalog"]
    assert catalog["schema_version"] == 2
    assert len(catalog["records"]) == 2 and catalog["records"][1]["dmr"] == access
    assert fetch([digital], version=1).status_code == 503
    assert fetch([digital, digital]).status_code == 503
    assert fetch([dict(digital, output_tone={"kind": "ctcss", "frequency_hz": 100})]).status_code == 503
    for change in ({"slot": 3}, {"slot": True}, {"color_code": 16}, {"talkgroup": 0},
                   {"network": "bad name"}, {"other": 1}):
        assert fetch([first, dict(digital, dmr=access | change)]).status_code == 503
