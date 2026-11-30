import json

import pytest

from radio_loadout.repeater_directory import load_catalog, main, validate_catalog
from radio_loadout.web.repeater_fixture import CATALOG_PATH


def catalog(*rows, version=1):
    return {"schema_version": version, "records": list(rows)}


def record(record_id="example-1", **fields):
    return {
        "id": record_id, "callsign": "TEST01", "site_name": "Synthetic site",
        "latitude": 32.8, "longitude": -96.8, "output_hz": 146123000, "input_hz": 145523000,
        "band": "2m", "mode": "FM", "source_ref": "Synthetic intake test",
        "review_status": "approved", "last_verified_on": "2026-11-01",
        **fields,
    }


@pytest.mark.parametrize("version", [0, 2, "1", 1.0, True])
def test_catalog_rejects_unsupported_versions(version):
    with pytest.raises(ValueError, match="Unsupported schema_version"):
        validate_catalog(catalog(record(), version=version))


@pytest.mark.parametrize(
    ("fields", "message"),
    [
        ({"callsign": "test 1"}, "callsign"),
        ({"latitude": 91}, "latitude"),
        ({"longitude": "96.8"}, "longitude"),
        ({"latitude": float("nan")}, "latitude"),
        ({"output_hz": 146123000.0}, "output_hz"),
        ({"input_hz": 445000000}, "Both frequencies must be in the 2m band"),
        ({"input_hz": 146123000}, "input and output frequencies must differ"),
        ({"mode": "DMR"}, "mode"),
        ({"source_ref": "  "}, "source_ref"),
        ({"input_tone": {"kind": "dcs", "code": "089", "polarity": "N"}}, "input_tone.dcs.code"),
        ({"output_tone": {"kind": "ctcss", "frequency_hz": True}}, "output_tone.ctcss.frequency_hz"),
        ({"last_verified_on": "2026-02-30"}, "last_verified_on"),
        ({"last_verified_on": "2099-01-01"}, "must not be in the future"),
        ({"last_verified_on": None}, "An approved record requires last_verified_on"),
        ({"review_status": "unknown"}, "review_status"),
        ({"extra_field": "unexpected"}, "extra_field"),
    ],
)
def test_catalog_reports_invalid_row_and_field(fields, message):
    with pytest.raises(ValueError, match=rf"Record 2.*{message}"):
        validate_catalog(catalog(record(), record("example-2", **fields)))


def test_cli_reports_duplicate_ids_alongside_invalid_rows(tmp_path, capsys):
    path = tmp_path / "catalog.json"
    path.write_text(json.dumps(catalog(record(latitude=-91), record(), "invalid row")), encoding="utf-8")
    assert main([str(path)]) == 1
    output = capsys.readouterr()
    assert "Record 1, latitude" in output.err
    assert "Record 2: duplicate ID 'example-1' (first in record 1)." in output.err
    assert "Record 3, record" in output.err
    assert output.out == ""


def test_cli_accepts_distinct_ids_at_the_same_output_frequency(tmp_path, capsys):
    path = tmp_path / "catalog.json"
    path.write_text(json.dumps(catalog(
        record(input_tone={"kind": "dcs", "code": "023", "polarity": "R"}),
        record("example-2", review_status="pending", last_verified_on=None),
    )), encoding="utf-8")
    records = load_catalog(path)
    assert [(row.id, row.output_hz) for row in records] == [
        ("example-1", 146123000), ("example-2", 146123000),
    ]
    assert records[0].input_tone.code == "023"
    assert main([str(path)]) == 0
    assert capsys.readouterr().out == "Catalog v1 valid. 2 records, 1 approved.\n"


def test_bundled_fixture_is_valid_and_contains_distinct_cofrequency_sites():
    records = load_catalog(CATALOG_PATH)
    shared = [row.id for row in records if row.output_hz == 147137000]
    assert shared == ["dfw-west", "dfw-west-other"]
