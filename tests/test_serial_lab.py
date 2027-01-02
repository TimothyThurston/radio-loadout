import pytest
from fastapi.testclient import TestClient

from radio_loadout.web.app import create_app, create_development_app
from radio_loadout.web.production import create_app as production_app

LAB = "/dev/serial"
ASSETS = (
    "lab/lab.css", "lab/lab.mjs", "lab/controller.mjs", "lab/simulator.mjs",
    "lab/virtual-radio.mjs", "lab/radio-link.mjs",
    "lab/driver.mjs", "lab/lab-drivers.mjs",
    "lab/device-image.mjs", "lab/device-image-backup.mjs", "lab/device-image-diff.mjs",
    "lab/image-panel.mjs", "lab/configuration-decoder.mjs", "lab/rl-sim-01-decoder.mjs",
    "lab/configuration-panel.mjs",
    "lab/configuration-encoder.mjs", "lab/rl-sim-01-encoder.mjs", "lab/encoding-panel.mjs",
    "helpers/byte-transport.mjs", "helpers/mock-web-serial.mjs", "helpers/read-only-transport.mjs",
)


def client(app, host="localhost", peer="127.0.0.1"):
    return TestClient(app, base_url=f"http://{host}", client=(peer, 50000))


def assert_fixtures_hidden(http):
    for name in ("rl-sim-03.mjs", "rl-sim-03-fixture.mjs"):
        assert http.get(f"{LAB}/lab/{name}").status_code == 404
        assert http.get(f"/static/{name}").status_code == 404


def assert_hidden(http):
    assert_fixtures_hidden(http)
    assert http.get(f"{LAB}/lab/programming-safety.mjs").status_code == 404
    assert http.get(f"{LAB}/lab/simulated-programming.mjs").status_code == 404
    assert http.get(f"{LAB}/lab/device-driver.mjs").status_code == 404
    assert http.get(LAB).status_code == 404
    for asset in ASSETS:
        assert http.get(f"{LAB}/{asset}").status_code == 404
        assert http.get(f"/static/{asset}").status_code == 404
        assert http.get(f"/static/{asset.split('/')[-1]}").status_code == 404
    assert "serial-lab" not in http.get("/builder").text
    assert LAB not in http.get("/openapi.json").text


@pytest.mark.parametrize("value", [None, "true", "0"])
def test_dedicated_opt_in_required(monkeypatch, value):
    monkeypatch.setenv("RADIO_LOADOUT_REPEATER_PILOT", "1")
    if value is None:
        monkeypatch.delenv("RADIO_LOADOUT_SERIAL_LAB", raising=False)
    else:
        monkeypatch.setenv("RADIO_LOADOUT_SERIAL_LAB", value)
    with client(create_development_app()) as http:
        assert_hidden(http)


@pytest.mark.parametrize(("host", "peer"), [
    ("localhost", "192.0.2.8"), ("stage.example.invalid", "127.0.0.1"),
])
def test_lab_requires_both_local_host_and_peer(monkeypatch, host, peer):
    monkeypatch.setenv("RADIO_LOADOUT_SERIAL_LAB", "1")
    with client(create_development_app(), host, peer) as http:
        assert_hidden(http)


@pytest.mark.parametrize("host", ["localhost", "stage.example.invalid"])
def test_production_and_staging_ignore_lab_flag(monkeypatch, host):
    monkeypatch.setenv("RADIO_LOADOUT_SERIAL_LAB", "1")
    monkeypatch.setenv("RADIO_LOADOUT_ALLOWED_HOSTS", "stage.example.invalid")
    for application in (create_app(), production_app()):
        with client(application, host) as http:
            assert http.get("/builder").status_code == 200
            assert_hidden(http)


def test_local_lab_serves_only_reviewed_files_and_leaves_builder_independent(monkeypatch):
    monkeypatch.setenv("RADIO_LOADOUT_SERIAL_LAB", "1")
    monkeypatch.delenv("RADIO_LOADOUT_REPEATER_PILOT", raising=False)
    with client(create_development_app()) as http:
        page = http.get(LAB)
        assert page.status_code == 200
        assert "No physical radio is connected." in page.text
        assert "Device Image Management" in page.text
        assert "Decoded Configuration" in page.text
        assert "Configuration Encoding" in page.text
        assert page.headers["permissions-policy"] == "serial=()"
        assert "connect-src 'none'" in page.headers["content-security-policy"]
        for asset in ASSETS:
            response = http.get(f"{LAB}/{asset}")
            assert response.status_code == 200
            assert response.headers["cache-control"] == "no-store"
            if asset.endswith(".mjs"):
                assert "javascript" in response.headers["content-type"]
        assert http.get(f"{LAB}/helpers/test_transport_contract.mjs").status_code == 404
        assert http.get(f"{LAB}/lab/test_device_image.mjs").status_code == 404
        assert http.get(f"{LAB}/lab/test_configuration_decoder.mjs").status_code == 404
        assert http.get(f"{LAB}/lab/test_configuration_encoder.mjs").status_code == 404
        assert http.get(f"{LAB}/lab/programming-safety.mjs").status_code == 404
        assert http.get(f"{LAB}/lab/simulated-programming.mjs").status_code == 404
        assert http.get(f"{LAB}/lab/device-driver.mjs").status_code == 404
        assert_fixtures_hidden(http)
        assert http.get(f"{LAB}/lab/lab.html").status_code == 404
        assert http.get("/static/serial-lab/lab.mjs").status_code == 404
        assert http.get("/openapi.json").json() == create_app().openapi()
        builder = http.get("/builder").text
        assert LAB not in builder
        assert "repeater-pilot" not in builder


PROGRAMMER = "/dev/programming"
PRIVATE = (
    "programming.css", "programming.mjs", "channel-editor.mjs", "channel-draft.mjs",
    "programming-safety.mjs", "simulated-programming.mjs",
)


def assert_programmer_hidden(http):
    assert http.get(PROGRAMMER).status_code == 404
    for name in (*PRIVATE, "lab-drivers.mjs"):
        assert http.get(f"{PROGRAMMER}/lab/{name}").status_code == 404
    assert PROGRAMMER not in http.get("/builder").text
    assert PROGRAMMER not in http.get("/openapi.json").text


@pytest.mark.parametrize("value", [None, "0", "true"])
def test_programming_requires_separate_opt_in(monkeypatch, value):
    monkeypatch.setenv("RADIO_LOADOUT_SERIAL_LAB", "1")
    if value is None:
        monkeypatch.delenv("RADIO_LOADOUT_PROGRAMMING_SIM", raising=False)
    else:
        monkeypatch.setenv("RADIO_LOADOUT_PROGRAMMING_SIM", value)
    with client(create_development_app()) as http:
        assert http.get(LAB).status_code == 200
        assert_programmer_hidden(http)


@pytest.mark.parametrize(("host", "peer"), [
    ("localhost", "192.0.2.8"), ("stage.example.invalid", "127.0.0.1"),
])
def test_programmer_requires_local_host_and_peer(monkeypatch, host, peer):
    monkeypatch.setenv("RADIO_LOADOUT_PROGRAMMING_SIM", "1")
    with client(create_development_app(), host, peer) as http:
        assert_programmer_hidden(http)


def test_programmer_unavailable_in_normal_and_production_apps(monkeypatch):
    monkeypatch.setenv("RADIO_LOADOUT_PROGRAMMING_SIM", "1")
    monkeypatch.setenv("RADIO_LOADOUT_ALLOWED_HOSTS", "stage.example.invalid")
    for app in (create_app(), production_app()):
        for host in ("localhost", "stage.example.invalid"):
            with client(app, host) as http:
                assert_programmer_hidden(http)


@pytest.mark.parametrize("lab", ["0", "1"])
def test_programmer_asset_isolation(monkeypatch, lab):
    monkeypatch.setenv("RADIO_LOADOUT_SERIAL_LAB", lab)
    monkeypatch.setenv("RADIO_LOADOUT_PROGRAMMING_SIM", "1")
    with client(create_development_app()) as http:
        assert http.get(LAB).status_code == (200 if lab == "1" else 404)
        for path in [PROGRAMMER, *(f"{PROGRAMMER}/lab/{name}" for name in PRIVATE)]:
            response = http.get(path)
            assert response.status_code == 200
            assert response.headers["permissions-policy"] == "serial=()"
            assert "connect-src 'none'" in response.headers["content-security-policy"]
            assert response.headers["cache-control"] == "no-store"
        for name in PRIVATE:
            assert http.get(f"/static/{name}").status_code == 404
            assert http.get(f"{LAB}/lab/{name}").status_code == 404
        for name in ("lab.mjs", "device-driver.mjs", "rl-sim-03-fixture.mjs", "programming.html"):
            assert http.get(f"{PROGRAMMER}/lab/{name}").status_code == 404
        assert http.get("/openapi.json").json() == create_app().openapi()
        assert PROGRAMMER not in http.get("/builder").text
