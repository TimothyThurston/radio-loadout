"""Build Atlas ITM from an unmodified local NTIA/itm checkout with Zig 0.13.0."""

import argparse
import hashlib
import re
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / "src/radio_loadout/web/atlas/itm.wasm"
# NTIA/itm 62168e686e8af4a234cf3f8067d80b543a5d52ef
DIGEST = "4b31f7ae92c19dbe2982fc90277ac513cd0b29dcee796e6cc7ace27cc0995709"


def source(root):
    parts = [root / "include" / name for name in ("Enums.h", "Errors.h", "Warnings.h", "itm.h")]
    parts.extend(sorted(p for p in (root / "src").glob("*.cpp")
                        if p.name not in {"InitializeArea.cpp", "itm_area.cpp"}))
    code = "\n".join(p.read_text(encoding="utf-8-sig") for p in parts)
    digest = hashlib.sha256(code.encode()).hexdigest()
    if digest != DIGEST:
        raise ValueError(f"Unexpected NTIA source digest {digest}")
    code = re.sub(r"^#include .*", "", code, flags=re.MULTILINE)
    code = code.replace("using namespace std;", "").replace("__declspec(dllexport)", "")
    # NTIA clamps p10 to 25, so 10*p10-5 residuals fit on the stack.
    code = code.replace("std::vector<double> diffs;", "double diffs[245];")
    code = code.replace("diffs.push_back(s[j + 2] - fit_y1);", "diffs[j] = s[j + 2] - fit_y1;")
    code = re.sub(r"^    std::nth_element.*", "", code, flags=re.MULTILINE)
    for rank in ("p10 - 1", "p90"):
        code = code.replace(f"= diffs[{rank}];", f"= selectRank(diffs,n,{rank});")
    return (HERE / "freestanding.hpp").read_text() + code + "\n" + (HERE / "bridge.cpp").read_text()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--zig", default="zig")
    parser.add_argument("--output", default=OUTPUT, type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        unit = Path(tmp) / "itm.cpp"
        unit.write_text(source(args.checkout), encoding="utf-8")
        subprocess.run([args.zig, "c++", "-target", "wasm32-freestanding", "-O3", "-nostdlib",
                        "-fno-exceptions", "-fno-rtti", "-ffp-contract=off", "-mbulk-memory", "-c",
                        str(unit), "-o", str(unit.with_suffix(".o"))], check=True)
        subprocess.run([args.zig, "wasm-ld", "-s",
                        "--no-entry", "--export-memory", "--allow-undefined",
                        "--export=predict", "--export=terrain", "--export=outputs",
                        str(unit.with_suffix(".o")), "-o", str(args.output)], check=True)
        args.output.chmod(0o644)


if __name__ == "__main__":
    main()
