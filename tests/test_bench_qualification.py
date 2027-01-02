"""PGM-004-E uses synthetic files only. No radio, private records or network."""

import importlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "bench_qualification.py"


@pytest.fixture
def bench(monkeypatch):
    monkeypatch.syspath_prepend(str(SCRIPT.parent))
    return importlib.import_module("bench_qualification")


@pytest.fixture
def packet(bench, tmp_path):
    folder = tmp_path / "private-case"
    bench.rehearsal(folder)
    return folder, json.loads((folder / "record.json").read_text())


def save(folder, record):
    (folder / "record.json").write_text(json.dumps(record), encoding="utf-8")


def check(bench, folder, status):
    review = bench.report(folder)
    assert review["status"] == status
    assert review["physical_access"] == "HOLD"
    assert review["hardware_qualified"] is False
    return review


def cli(*args, code=0):
    run = subprocess.run(
        [sys.executable, "-I", str(SCRIPT), *args],
        capture_output=True,
        check=False,
        text=True,
        timeout=10,
    )
    assert run.returncode == code
    assert "Traceback" not in run.stderr
    return run


def test_offline_demo_and_private_initialization(tmp_path):
    demo = json.loads(cli("demo", "--json").stdout)
    assert demo["status"] == "SYNTHETIC_ONLY" and demo["physical_access"] == "HOLD"
    assert list(demo["comparisons"].values()) == ["MATCH"] * 4
    folder = tmp_path / "do-not-print"
    assert "INITIALIZED" in cli("init", folder).stdout
    file = folder / "record.json"
    before = file.read_bytes()
    template = json.loads(before)
    assert template["expected"]["firmware"] == "V0.53"
    assert template["expected"]["variant"] is None
    assert template["expected"]["bridge"] is None
    assert template["expected_bytes"] is None
    for session in ["first", "second"]:
        assert all(v is None for v in template[session]["observed"].values())
    if os.name == "posix":
        assert folder.stat().st_mode & 0o077 == 0
    assert "INVALID" in cli("init", folder, code=2).stdout
    assert file.read_bytes() == before
    review = json.loads(cli("report", folder, "--json", code=1).stdout)
    assert review["status"] == "INCOMPLETE"
    assert {"scope.owner_scope_ref", "first.model", "file.original"} <= set(review["missing"])
    assert set(review["comparisons"].values()) == {"NOT_CHECKED"}


def test_no_checkout_or_existing_directory_and_no_echo(bench, tmp_path):
    assert "INVALID" in cli("report", ROOT, code=2).stdout
    checkout = tmp_path / "private-checkout"
    checkout.mkdir()
    (checkout / ".git").touch()
    with pytest.raises(ValueError):
        bench.initialize(checkout / "new")
    assert not (checkout / "new").exists()
    assert "INVALID" in cli("init", tmp_path, code=2).stdout
    bad = cli("report", "--private-path", code=2)
    assert "private-path" not in bad.stdout + bad.stderr


def test_claims_require_review_and_no_private_values_leave_the_folder(bench, packet):
    folder, record = packet
    for name in ("first", "second"):
        record[name]["source"] = "bench"
        record[name]["operator_ref"] = "SENSITIVE operator reference"
    save(folder, record)
    before = {p.name: p.read_bytes() for p in folder.iterdir()}
    review = check(bench, folder, "REVIEW_REQUIRED")
    assert not review["missing"] and not review["conflicts"]
    assert all(v == "MATCH" for v in review["comparisons"].values())
    assert json.loads(cli("report", folder, "--json").stdout) == review
    text = cli("report", folder).stdout
    assert "HOLD" in text and "independent reviewer" in text
    for secret in [
        "SENSITIVE",
        "sample-",
        str(folder),
        record["original_sha256"],
        "NRF",
        "BF-F8HP",
    ]:
        assert secret not in text + json.dumps(review)
    assert {p.name: p.read_bytes() for p in folder.iterdir()} == before


@pytest.mark.parametrize(
    "key",
    [
        "model",
        "firmware",
        "hardware",
        "unit_ref",
        "region",
        "variant",
        "connector",
        "bridge",
        "cable_model",
        "cable_make",
        "driver_version",
        "usb_ids",
        "os_build",
        "browser_build",
        "project_commit",
    ],
)
def test_each_exact_setup_field_is_required_and_compared(bench, packet, key):
    folder, record = packet
    observed = record["second"]["observed"]
    observed[key] = "unknown"
    save(folder, record)
    assert "second." + key in check(bench, folder, "INCOMPLETE")["missing"]
    observed[key] = {
        "variant": "NRFB",
        "project_commit": "b" * 40,
        "firmware": "V0.53b",
        "usb_ids": "ABCD:0123",
    }.get(key, "Other")
    save(folder, record)
    assert "setup." + key in check(bench, folder, "CONFLICT")["conflicts"]


@pytest.mark.parametrize(
    "key,bad",
    [
        ("firmware", "V0.53-test"),
        ("variant", "NR"),
        ("model", "BF-F8HP"),
        ("region", "EU"),
        ("connector", "USB-C"),
        ("project_commit", "123abcd"),
        ("usb_ids", "COM3"),
    ],
)
def test_matching_out_of_scope_observations_still_conflict(bench, packet, key, bad):
    folder, record = packet
    for setup in [record["expected"], record["first"]["observed"], record["second"]["observed"]]:
        setup[key] = bad
    save(folder, record)
    assert "expected." + key in check(bench, folder, "CONFLICT")["conflicts"]


@pytest.mark.parametrize("model", ["PC03", "PC03 USB-A", "pc03"])
def test_pc03_ch340_mismatch_and_adapter_never_proves_identity(bench, packet, model):
    folder, record = packet
    setups = [record["expected"], record["first"]["observed"], record["second"]["observed"]]
    for setup in setups:
        setup.update(cable_model=model, bridge="CH340")
    save(folder, record)
    assert "expected.bridge" in check(bench, folder, "CONFLICT")["conflicts"]
    for setup in setups:
        setup.update(bridge="FT232RL", usb_ids="1234:ABCD")
    record["first"]["observed"]["variant"] = None
    save(folder, record)
    assert "first.variant" in check(bench, folder, "INCOMPLETE")["missing"]


def test_failure_or_missing_attestation_is_never_complete(bench, packet):
    folder, record = packet
    for group in [
        record["scope"],
        record["first"]["checks"],
        record["second"]["checks"],
        record["backup"],
    ]:
        for key, value in group.items():
            group[key] = None
            save(folder, record)
            check(bench, folder, "INCOMPLETE")
            if value is True:
                group[key] = False
                save(folder, record)
                check(bench, folder, "CONFLICT")
            group[key] = value


@pytest.mark.parametrize(
    "field,value,issue",
    [
        ("source", "bench", "session.source"),
        ("source", "CPS", "second.source"),
        ("session_ref", "run-1", "session.reused"),
        ("started_utc", "2000-01-01T00:01:00Z", "session.order"),
        ("started_utc", "1999-12-31T23:59:59Z", "session.order"),
    ],
)
def test_observations_need_separate_ordered_sessions(bench, packet, field, value, issue):
    folder, record = packet
    record["second"][field] = value
    save(folder, record)
    assert issue in check(bench, folder, "CONFLICT")["conflicts"]


@pytest.mark.parametrize("role", ["original", "repeat", "backup", "reopened"])
def test_every_file_is_required_and_checked_to_last_byte(bench, packet, role):
    folder, _ = packet
    file = folder / (role + ".bin")
    data = file.read_bytes()
    file.unlink()
    assert "file." + role in check(bench, folder, "INCOMPLETE")["missing"]
    for content in (b"", data[:-1], data + b"\0"):
        file.write_bytes(content)
        assert "length." + role in check(bench, folder, "CONFLICT")["conflicts"]
    file.write_bytes(data[:-1] + b"\xff")
    review = check(bench, folder, "CONFLICT")
    assert review["comparisons"][role] == ("WRONG_DIGEST" if role == "original" else "DIFFERENT")
    assert "CONFLICT" in cli("report", folder, code=1).stdout


def test_equal_files_cannot_replace_original_reference(bench, packet):
    folder, record = packet
    for path in folder.glob("*.bin"):
        path.write_bytes(b"X" * record["expected_bytes"])
    review = check(bench, folder, "CONFLICT")
    assert set(review["comparisons"].values()) == {"WRONG_DIGEST"}
    record["original_sha256"] = None
    save(folder, record)
    assert "original_sha256" in check(bench, folder, "INCOMPLETE")["missing"]


@pytest.mark.parametrize(
    "problem",
    [
        "key",
        "duplicate",
        "size",
        "bool",
        "number",
        "array",
        "date",
        "sha",
        "deep",
        "large",
        "utf8",
        "version",
        "missing-key",
        "oversize-image",
    ],
)
def test_malformed_records_fail_closed_without_disclosure(packet, problem):
    folder, record = packet
    record["first"]["operator_ref"] = "private-token"
    if problem == "key":
        record["private-token"] = True
    elif problem == "size":
        record["expected_bytes"] = 0
    elif problem == "bool":
        record["expected_bytes"] = True
    elif problem == "number":
        record["second"]["checks"]["safe_exit"] = 1
    elif problem == "array":
        record["backup"] = []
    elif problem == "date":
        record["second"]["started_utc"] = "2000-02-31T00:00:00Z"
    elif problem == "sha":
        record["original_sha256"] = "private-token"
    elif problem == "version":
        record["schema"] = 2
    elif problem == "missing-key":
        del record["scope"]
    elif problem == "oversize-image":
        with (folder / "repeat.bin").open("wb") as file:
            file.truncate(16 * 1024 * 1024 + 1)
    raw = json.dumps(record).encode()
    if problem == "duplicate":
        raw = raw.replace(b'"source":', b'"source":"bench","source":', 1)
    elif problem == "deep":
        raw = b"[" * 2000 + b"]" * 2000
    elif problem == "large":
        raw += b" " * 65536
    elif problem == "utf8":
        raw += b"\xff"
    (folder / "record.json").write_bytes(raw)
    run = cli("report", folder, "--json", code=2)
    assert json.loads(run.stdout)["status"] == "INVALID"
    assert all(secret not in run.stdout + run.stderr for secret in ["private-token", str(folder)])


@pytest.mark.skipif(os.name != "posix", reason="POSIX file types")
@pytest.mark.parametrize("kind", ["hardlink", "link", "folder", "fifo"])
def test_refuse_aliased_or_non_regular_evidence(packet, kind):
    folder, _ = packet
    file = folder / "reopened.bin"
    file.unlink()
    if kind == "hardlink":
        os.link(folder / "backup.bin", file)
    elif kind == "link":
        file.symlink_to(folder / "backup.bin")
    elif kind == "folder":
        file.mkdir()
    else:
        os.mkfifo(file)
    assert "INVALID" in cli("report", folder, code=2).stdout


def test_input_changed_during_review_is_invalid(bench, packet, monkeypatch):
    folder, _ = packet
    read = bench.read_file

    def change(path, limit, snapshots):
        data = read(path, limit, snapshots)
        if path.name == "reopened.bin":
            (folder / "original.bin").write_bytes(b"changed")
        return data

    monkeypatch.setattr(bench, "read_file", change)
    with pytest.raises(ValueError):
        bench.report(folder)
