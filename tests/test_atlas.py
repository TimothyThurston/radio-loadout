"""The Atlas pilot is a separate, explicitly requested development page."""

import gzip
import json
import re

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
    for path in ("/atlas", "/atlas/files/atlas.css", "/atlas/files/dfw-dem.gz", "/static/atlas/dfw-dem.gz"):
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
    assert "script-src 'self';" in page.headers["content-security-policy"]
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
    for path in paths:
        assert client.get(path).status_code == 200
    for tile in payload["tiles"]:
        assert client.get("/atlas/files/assets/" + tile).headers["content-type"].startswith("image/")
    for pack in ("dfw-dem", "dfw-cover", "austin-region", "places.json"):
        assert gzip.decompress(client.get(f"/atlas/files/{pack}.gz").content)
    assert client.get("/atlas/files/%2E%2E/app.py").status_code == 404
