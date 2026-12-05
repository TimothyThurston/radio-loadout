"""Local pilot bootstrap for offline ZIP origins and reviewed catalog records."""

import json
import logging
import re
from pathlib import Path

from radio_loadout.repeater_directory import SCHEMA_VERSION, load_catalog

CATALOG_PATH = Path(__file__).with_name("repeater-catalog.v1.json")
ZIP_ORIGINS_PATH = Path(__file__).with_name("pilot-zcta-origins.2025.json")
LOGGER = logging.getLogger(__name__)


def _load_zip_origins() -> dict[str, list[int | float]]:
    bundle = json.loads(ZIP_ORIGINS_PATH.read_text(encoding="utf-8"))
    origins = bundle.get("origins") if isinstance(bundle, dict) else None
    if not isinstance(origins, dict):
        raise TypeError("Expected a ZIP origin map.")
    for zip_code, coordinates in origins.items():
        # JSON object keys are strings.
        if re.fullmatch(r"[0-9]{5}", zip_code) is None:
            raise ValueError("Expected a five-digit ZIP key.")
        if not isinstance(coordinates, list) or len(coordinates) != 2:
            raise ValueError("Expected a latitude/longitude pair.")
        latitude, longitude = coordinates
        # Exact numeric types exclude booleans. The bounds also reject NaN and infinity.
        if (
            type(latitude) not in (int, float)
            or type(longitude) not in (int, float)
            or not (-90 <= latitude <= 90 and -180 <= longitude <= 180)
        ):
            raise ValueError("Expected finite latitude and longitude within geographic bounds.")
    return origins


def repeater_pilot_fixture(catalog_override: Path | None = None) -> dict | None:
    try:
        origins = _load_zip_origins()
    except (OSError, TypeError, ValueError, RecursionError):
        LOGGER.warning("Repeater pilot hidden. Invalid offline ZIP bundle.")
        return None
    try:
        records = load_catalog(CATALOG_PATH if catalog_override is None else catalog_override)
    except (OSError, TypeError, ValueError):
        LOGGER.warning("Repeater pilot hidden. Catalog is missing, unreadable, or invalid.")
        return None
    return {
        "zip_origins": origins,
        "local_catalog": catalog_override is not None,
        "catalog": {
            "schema_version": SCHEMA_VERSION,
            "records": [
                record.model_dump(mode="json")
                for record in records if record.review_status == "approved"
            ],
        },
    }
