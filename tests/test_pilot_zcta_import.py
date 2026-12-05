import hashlib
import importlib
import io
import json
import sys
import zipfile
from pathlib import Path

import pytest

from radio_loadout.web.repeater_fixture import ZIP_ORIGINS_PATH

ROOT = Path(__file__).resolve().parents[1]
HEADER = "GEOID|GEOIDFQ|INTPTLAT|INTPTLONG\n"


@pytest.fixture
def importer(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    return importlib.import_module("import_pilot_zctas")


def archive_bytes(importer, records):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(importer.MEMBER, HEADER + records)
    return buffer.getvalue()


def test_importer_preserves_leading_zero_and_skips_unlisted_or_absent_zctas(importer):
    data = archive_bytes(importer, "01001|860Z200US01001|42.1|-72.6\n75201|860Z200US75201|32.7|-96.8\n")
    assert importer.extract_origins(data, frozenset({"01001", "01002"})) == {
        "01001": [42.1, -72.6],
    }


def test_importer_writes_reproducible_bundle_and_rejects_a_changed_archive(
    importer, monkeypatch, tmp_path,
):
    data = archive_bytes(importer, "76102||32.7|-97.3\n75201||32.8|-96.8\n01001||42.1|-72.6\n")
    digest = hashlib.sha256(data).hexdigest()
    monkeypatch.setattr(importer, "ARCHIVE_SHA256", digest)
    source, output = tmp_path / "source.zip", tmp_path / "origins.json"
    source.write_bytes(data)
    monkeypatch.setattr(sys, "argv", ["import_pilot_zctas.py", str(source), str(output)])
    importer.main()
    first = output.read_bytes()
    assert json.loads(first) == {
        "origins": {"75201": [32.8, -96.8], "76102": [32.7, -97.3]},
        "sha256": digest,
        "source": importer.SOURCE,
        "vintage": 2025,
    }
    assert first.index(b'"75201"') < first.index(b'"76102"')
    importer.main()
    assert output.read_bytes() == first
    source.write_bytes(data + b"changed")
    with pytest.raises(SystemExit) as error:
        importer.main()
    assert error.value.code == 2
    assert output.read_bytes() == first


def test_bundled_origins_are_the_three_pilot_zctas(importer):
    bundle = json.loads(ZIP_ORIGINS_PATH.read_bytes())
    assert bundle["source"] == importer.SOURCE
    assert bundle["sha256"] == importer.ARCHIVE_SHA256
    assert bundle["vintage"] == 2025
    assert bundle["origins"].keys() == importer.DFW_ZCTAS
