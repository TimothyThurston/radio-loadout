"""Regenerate the offline Atlas CCIR and magnetic-field pack using PyIRI 0.1.7."""

import gzip
from pathlib import Path

import numpy as np
import PyIRI
from PyIRI import igrf_library as field
from PyIRI import main_library as iri


def main():
    if PyIRI.__version__ != "0.1.7":
        raise RuntimeError("Install PyIRI==0.1.7 in a separate development environment")
    raw = bytearray(b"ATLHF001")
    for month in range(1, 13):
        f, _, m, _ = iri.read_ccir_ursi_coeff(month, PyIRI.coeff_dir)
        for array, shape in [(f, (13, 76, 2)), (m, (9, 49, 2))]:
            array = np.asarray(array, dtype="<f8")
            if array.shape != shape or not np.isfinite(array).all():
                raise ValueError("Invalid CCIR coefficient block")
            raw.extend(array.tobytes(order="F"))

    # WGS84 coordinates every two degrees. Duplicate the seam for interpolation.
    lon, lat = np.meshgrid(np.arange(-180., 181., 2.), np.arange(-90., 91., 2.))
    inc, *_, intensity = field.inclination(
        PyIRI.coeff_dir, 2025., lon.ravel(), lat.ravel(), alt=300., only_inc=False
    )
    data = np.column_stack((inc * 100, intensity / 4))
    if not np.isfinite(data).all() or np.max(np.abs(data)) > 32767:
        raise ValueError("Invalid IGRF grid")
    raw.extend(np.rint(data).astype("<i2").tobytes())
    out = Path(__file__).resolve().parents[1] / "src/radio_loadout/web/atlas/hf-ccir.gz"
    out.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))


if __name__ == "__main__":
    main()
