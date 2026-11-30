"""Version 1 local repeater-catalog validation and command-line entry point."""

import argparse
import json
import re
import sys
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)

SCHEMA_VERSION = 1
RECORD_ID_PATTERN = r"[a-z0-9]+(?:-[a-z0-9]+)*"
BANDS = {"2m": (144_000_000, 148_000_000), "70cm": (420_000_000, 450_000_000)}


class CatalogFields(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class CtcssTone(CatalogFields):
    kind: Literal["ctcss"]
    frequency_hz: Annotated[float, Field(gt=50, lt=300)]


class DcsTone(CatalogFields):
    kind: Literal["dcs"]
    code: Annotated[str, StringConstraints(pattern=r"^[0-7]{3}$")]
    polarity: Literal["N", "R"]


Tone = Annotated[CtcssTone | DcsTone, Field(discriminator="kind")]


class RepeaterRecord(CatalogFields):
    id: Annotated[str, StringConstraints(max_length=48, pattern=rf"^{RECORD_ID_PATTERN}$")]
    callsign: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9]{1,12}(?:/[A-Z0-9]{1,6})?$")]
    site_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32,
                                                pattern=r"^[^\r\n]+$")]
    latitude: Annotated[float, Field(ge=-90, le=90)]
    longitude: Annotated[float, Field(ge=-180, le=180)]
    output_hz: int
    input_hz: int
    band: Literal["2m", "70cm"]
    mode: Literal["FM", "NFM"]
    input_tone: Tone | None = None
    output_tone: Tone | None = None
    source_ref: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=512,
                                                 pattern=r"^[^\r\n]+$")]
    review_status: Literal["pending", "approved", "rejected"]
    last_verified_on: date | None

    @field_validator("last_verified_on", mode="before")
    @classmethod
    def parse_verification_date(cls, value: object) -> date | None:
        if value is None:
            return None
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Use a YYYY-MM-DD date or null.")
        day = date.fromisoformat(value)
        if day > datetime.now(UTC).date():
            raise ValueError("Verification date must not be in the future.")
        return day

    @model_validator(mode="after")
    def check_record(self) -> "RepeaterRecord":
        low, high = BANDS[self.band]
        if not (low <= self.output_hz <= high and low <= self.input_hz <= high):
            raise ValueError(f"Both frequencies must be in the {self.band} band.")
        if self.output_hz == self.input_hz:
            raise ValueError("Repeater input and output frequencies must differ.")
        if self.review_status == "approved" and self.last_verified_on is None:
            raise ValueError("An approved record requires last_verified_on.")
        return self


def validate_catalog(payload: object) -> list[RepeaterRecord]:
    if not isinstance(payload, dict) or set(payload) != {"schema_version", "records"}:
        raise ValueError("Expected a JSON object with schema_version and records.")
    version = payload["schema_version"]
    if type(version) is not int or version != SCHEMA_VERSION:
        raise ValueError(f"Unsupported schema_version. Expected the integer {SCHEMA_VERSION}.")
    rows = payload["records"]
    if not isinstance(rows, list):
        raise TypeError("Catalog records must be an array.")

    records = []
    issues = []
    first_occurrence = {}
    for number, row in enumerate(rows, 1):
        record_id = row.get("id") if isinstance(row, dict) else None
        if isinstance(record_id, str) and len(record_id) <= 48 and re.fullmatch(
            RECORD_ID_PATTERN, record_id
        ):
            first = first_occurrence.setdefault(record_id, number)
            if first != number:
                issues.append(f"Record {number}: duplicate ID {record_id!r} (first in record {first}).")
        try:
            records.append(RepeaterRecord.model_validate(row))
        except ValidationError as error:
            for item in error.errors(include_url=False, include_context=False, include_input=False):
                field = ".".join(map(str, item["loc"])) or "record"
                issues.append(f"Record {number}, {field}: {item['msg']}")
    if issues:
        raise ValueError("\n".join(issues))
    return records


def load_catalog(path: Path) -> list[RepeaterRecord]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except RecursionError as error:
        raise ValueError("Catalog JSON is nested too deeply.") from error
    return validate_catalog(payload)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate a local version 1 JSON repeater catalog.")
    parser.add_argument("catalog", type=Path)
    options = parser.parse_args(argv)
    try:
        records = load_catalog(options.catalog)
    except (OSError, TypeError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    approved = sum(record.review_status == "approved" for record in records)
    print(f"Catalog v{SCHEMA_VERSION} valid. {len(records)} records, {approved} approved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
