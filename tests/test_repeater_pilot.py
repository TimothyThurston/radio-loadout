import json
import re

import pytest
from fastapi.testclient import TestClient

from radio_loadout.repeater_directory import load_catalog
from radio_loadout.web import repeater_fixture
from radio_loadout.web.app import WEB_DIRECTORY, create_app, create_development_app
from radio_loadout.web.production import create_app as create_production_app
from radio_loadout.web.repeater_fixture import CATALOG_PATH, ZIP_ORIGINS_PATH


def loopback_client(app):
    return TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000))


def pilot_payload(page):
    return json.loads(re.search(r'id="repeater-pilot-fixture"[^>]*>(.*?)</script>', page.text)[1])


@pytest.fixture
def local_catalog(tmp_path):
    bundled = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    example = bundled["records"][0]
    records = [
        {
            **example,
            "id": f"local-{status}",
            "site_name": f"TEST LOCAL {status.upper()}",
            "source_ref": f"<b>Temporary {status} source</b>",
            "review_status": status,
            "last_verified_on": "2025-01-01" if status == "approved" else None,
        }
        for status in ("approved", "pending", "rejected")
    ]
    path = tmp_path / "private-local-catalog.json"
    path.write_text(json.dumps({"schema_version": 1, "records": records}), encoding="utf-8")
    return path


@pytest.mark.parametrize("value", [None, "0", "true"])
def test_development_pilot_requires_explicit_opt_in(monkeypatch, value, local_catalog):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_CATALOG_PATH", str(local_catalog))
    if value is None:
        monkeypatch.delenv("RADIO_LOADOUT_REPEATER_PILOT", raising=False)
    else:
        monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", value)
    with loopback_client(create_development_app()) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert "repeater-pilot" not in page.text
        assert 'id="trip-planner"' not in page.text
        assert client.get("/docs").status_code == 200


def test_opted_in_loopback_builder_is_independent_of_docs_and_has_no_lookup_api(monkeypatch):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    monkeypatch.delenv("RADIO_LOADOUT_REPEATER_CATALOG_PATH", raising=False)
    with loopback_client(create_development_app()) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert 'id="repeater-pilot"' in page.text
        assert 'id="trip-planner"' in page.text
        assert "Fictional DFW route." in page.text
        payload = pilot_payload(page)
        assert len(payload["trip"]["route"]) == 4
        assert payload["trip"]["records"] is None
        assert "Bundled synthetic catalog." in page.text
        assert "Synthetic test data — not for on-air use." in page.text
        for zipcode in ("75201", "76092", "76102"):
            assert f'"{zipcode}"' in page.text
        assert "2025 Census ZCTA representative points" in page.text
        assert '"00001"' not in page.text
        assert "dfw-west-other" in page.text
        assert "dfw-pending" not in page.text
        assert client.get("/static/repeater-catalog.v1.json").status_code == 404
        assert client.get(f"/static/{ZIP_ORIGINS_PATH.name}").status_code == 404
        assert client.get("/repeaters").status_code == 404
        assert client.get("/openapi.json").json() == create_app().openapi()
    with loopback_client(create_app(docs_enabled=False, repeater_pilot_enabled=True)) as client:
        assert 'id="repeater-pilot"' in client.get("/builder").text
        assert client.get("/docs").status_code == 404


def test_opted_in_builder_embeds_only_approved_local_catalog_rows(monkeypatch, local_catalog):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_CATALOG_PATH", str(local_catalog))
    with loopback_client(create_development_app()) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert "Local reviewed catalog." in page.text
        assert "Bundled synthetic catalog." not in page.text
        assert "TEST LOCAL APPROVED" in page.text
        assert "2025-01-01" in page.text
        assert r"\u003cb\u003eTemporary approved source\u003c/b\u003e" in page.text
        assert "TEST LOCAL PENDING" not in page.text
        assert "TEST LOCAL REJECTED" not in page.text
        payload = pilot_payload(page)
        assert [row["id"] for row in payload["catalog"]["records"]] == ["local-approved"]
        assert [row["id"] for row in payload["trip"]["records"]] == [
            record.id for record in load_catalog(CATALOG_PATH) if record.review_status == "approved"
        ]
        assert local_catalog.name not in page.text
        assert client.get(f"/static/{local_catalog.name}").status_code == 404
        assert client.get("/openapi.json").json() == create_app().openapi()


@pytest.mark.parametrize("fault", ["invalid-row", "invalid-json", "missing", "empty-path"])
def test_bad_local_override_hides_pilot_without_fallback(monkeypatch, local_catalog, caplog, fault):
    if fault == "invalid-row":
        payload = json.loads(local_catalog.read_bytes())
        del payload["records"][1]["source_ref"]
        local_catalog.write_text(json.dumps(payload), encoding="utf-8")
    elif fault == "invalid-json":
        local_catalog.write_text("{", encoding="utf-8")
    elif fault == "missing":
        local_catalog.unlink()

    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    override = "" if fault == "empty-path" else str(local_catalog)
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_CATALOG_PATH", override)
    with loopback_client(create_development_app()) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert 'id="channel-form"' in page.text
        assert 'id="generate-csv"' in page.text
        assert "repeater-pilot" not in page.text
        assert "SYNTH DFW EAST" not in page.text
        assert "TEST LOCAL APPROVED" not in page.text
        assert local_catalog.name not in page.text
    assert "Repeater pilot hidden. Catalog is missing, unreadable, or invalid." in caplog.messages
    assert local_catalog.name not in caplog.text


@pytest.mark.parametrize(
    ("base_url", "peer"),
    [("http://localhost", "192.0.2.1"), ("http://staging.example.invalid", "127.0.0.1")],
)
def test_opted_in_pilot_does_not_render_for_non_loopback_requests(
    monkeypatch, local_catalog, base_url, peer,
):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_CATALOG_PATH", str(local_catalog))
    app = create_development_app()
    with TestClient(app, base_url=base_url, client=(peer, 50000)) as client:
        page = client.get("/builder")
        assert "repeater-pilot" not in page.text
        assert 'id="trip-planner"' not in page.text
        assert "TEST LOCAL APPROVED" not in page.text


@pytest.mark.parametrize("fault", ["invalid-json", "invalid-row", "duplicate-id", "too-deep", "missing"])
def test_invalid_bundle_hides_entire_pilot_but_keeps_builder(monkeypatch, tmp_path, fault):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    path = tmp_path / "catalog.json"
    valid = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    if fault == "invalid-row":
        valid["records"].append({"id": "invalid-record"})
        path.write_text(json.dumps(valid), encoding="utf-8")
    elif fault == "duplicate-id":
        valid["records"].append(valid["records"][0])
        path.write_text(json.dumps(valid), encoding="utf-8")
    elif fault == "invalid-json":
        path.write_text("{", encoding="utf-8")
    elif fault == "too-deep":
        path.write_text("[" * 2000 + "]" * 2000, encoding="utf-8")
    monkeypatch.setattr(repeater_fixture, "CATALOG_PATH", path)
    with loopback_client(create_development_app()) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert 'id="channel-form"' in page.text
        assert 'id="generate-csv"' in page.text
        assert "repeater-pilot" not in page.text
        assert valid["records"][0]["site_name"] not in page.text
        assert client.get("/static/builder.js").status_code == 200


@pytest.mark.parametrize(
    "origins",
    [
        None,
        [],
        {"1234": [32.8, -96.8]},
        {"１２３４５": [32.8, -96.8]},
        {"75201": None},
        {"75201": [32.8]},
        {"75201": [32.8, -96.8, 0]},
        {"75201": {"latitude": 32.8, "longitude": -96.8}},
        {"75201": ["32.8", -96.8]},
        {"75201": [True, -96.8]},
        {"75201": [float("nan"), -96.8]},
        {"75201": [32.8, float("inf")]},
        {"75201": [91, -96.8]},
        {"75201": [32.8, -181]},
    ],
)
def test_invalid_zip_origins_hide_entire_pilot_but_keep_builder(
    monkeypatch, tmp_path, caplog, origins,
):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    path = tmp_path / "origins.json"
    path.write_text(json.dumps({"origins": origins}), encoding="utf-8")
    monkeypatch.setattr(repeater_fixture, "ZIP_ORIGINS_PATH", path)

    with loopback_client(create_development_app()) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert 'id="channel-form"' in page.text
        assert 'id="generate-csv"' in page.text
        assert "repeater-pilot" not in page.text
        assert '"zip_origins"' not in page.text
        for record in load_catalog(CATALOG_PATH):
            assert record.site_name not in page.text
    assert "Repeater pilot hidden. Invalid offline ZIP bundle." in caplog.messages


@pytest.mark.parametrize("host", ["localhost", "stage.example.invalid"])
def test_production_and_staging_serve_no_pilot_catalog_with_both_flags_set(
    monkeypatch, host, local_catalog,
):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_CATALOG_PATH", str(local_catalog))
    monkeypatch.setenv("RADIO_LOADOUT_ALLOWED_HOSTS", "stage.example.invalid")
    markers = [
        *(f'"{zip_code}"' for zip_code in ("75201", "76092", "76102")),
        *(record.site_name for record in load_catalog(CATALOG_PATH)),
        *(record.site_name for record in load_catalog(local_catalog)),
        local_catalog.name,
    ]
    with TestClient(
        create_production_app(), base_url=f"http://{host}", client=("127.0.0.1", 50000)
    ) as client:
        page = client.get("/builder")
        assert page.status_code == 200
        assert "repeater-pilot" not in page.text
        assert 'id="trip-planner"' not in page.text
        for marker in markers:
            assert marker not in page.text
        static = WEB_DIRECTORY / "static"
        for asset in sorted(path for path in static.rglob("*") if path.is_file()):
            response = client.get(f"/static/{asset.relative_to(static).as_posix()}")
            assert response.status_code == 200
            for marker in markers:
                assert marker not in response.text, asset
        assert page.headers["cache-control"] == "no-store"
        assert client.get("/static/repeater-catalog.v1.json").status_code == 404
        assert client.get(f"/static/{ZIP_ORIGINS_PATH.name}").status_code == 404
        assert client.get(f"/static/{local_catalog.name}").status_code == 404
        assert client.get("/repeaters").status_code == 404
        assert client.get("/openapi.json").json() == create_app(docs_enabled=False).openapi()
