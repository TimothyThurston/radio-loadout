"""Local pilot bootstrap with separate simulated ZIP origins."""

import logging
from pathlib import Path

from radio_loadout.repeater_directory import SCHEMA_VERSION, load_catalog

CATALOG_PATH = Path(__file__).with_name("repeater-catalog.v1.json")
LOGGER = logging.getLogger(__name__)

# Simulated search points, not postal centroids or directory record coordinates.
SYNTHETIC_ZIP_ORIGINS = {
    "75201": [32.78, -96.80],
    "76102": [32.75, -97.33],
    "75001": [32.96, -96.84],
    "00001": [32.78, -96.80],
}


def repeater_pilot_fixture() -> dict | None:
    try:
        records = load_catalog(CATALOG_PATH)
    except (OSError, TypeError, ValueError):
        LOGGER.warning("Repeater pilot hidden. Run the local catalog validator for details.")
        return None
    return {
        "synthetic_zip_origins": SYNTHETIC_ZIP_ORIGINS,
        "catalog": {
            "schema_version": SCHEMA_VERSION,
            "records": [
                record.model_dump(mode="json")
                for record in records if record.review_status == "approved"
            ],
        },
    }
