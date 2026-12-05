"""Generate the offline pilot ZIP origins from a local Census Gazetteer archive."""

import argparse
import csv
import hashlib
import io
import json
import zipfile
from pathlib import Path

SOURCE = (
    "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/"
    "2025_Gazetteer/2025_Gaz_zcta_national.zip"
)
ARCHIVE_SHA256 = "51516a4283bab5cd2376eec75609ddc4b363a18297e8adeeaac7b03cf7c84dbe"
MEMBER = "2025_Gaz_zcta_national.txt"
DFW_ZCTAS = frozenset({"75201", "76102", "76092"})


def extract_origins(archive_bytes: bytes, allowlist: frozenset[str]) -> dict[str, list[float]]:
    origins = {}
    with (
        zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive,
        archive.open(MEMBER) as member,
        io.TextIOWrapper(member, encoding="utf-8-sig", newline="") as source,
    ):
        rows = csv.DictReader(source, delimiter="|")
        rows.fieldnames = [name.strip() for name in rows.fieldnames or []]
        if not {"GEOID", "INTPTLAT", "INTPTLONG"}.issubset(rows.fieldnames):
            raise ValueError("Gazetteer is missing required columns.")
        for row in rows:
            geoid = row["GEOID"]
            if geoid not in allowlist:
                continue
            if geoid in origins:
                raise ValueError(f"Duplicate ZCTA {geoid}.")
            latitude = float(row["INTPTLAT"])
            longitude = float(row["INTPTLONG"])
            if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
                raise ValueError(f"Invalid coordinates for ZCTA {geoid}.")
            origins[geoid] = [latitude, longitude]
    return origins


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Local 2025 Census national ZCTA ZIP archive")
    parser.add_argument("output", type=Path, help="Path for the generated JSON")
    args = parser.parse_args()
    try:
        archive_bytes = args.archive.read_bytes()
        digest = hashlib.sha256(archive_bytes).hexdigest()
        if digest != ARCHIVE_SHA256:
            raise ValueError(f"Unexpected Census archive SHA-256: {digest}")
        origins = extract_origins(archive_bytes, DFW_ZCTAS)
        bundle = {"source": SOURCE, "vintage": 2025, "sha256": digest, "origins": origins}
        args.output.write_bytes((json.dumps(bundle, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    except (OSError, ValueError, TypeError, KeyError, zipfile.BadZipFile) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
