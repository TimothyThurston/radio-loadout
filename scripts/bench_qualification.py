"""Read-only review of private evidence files. Never connects to equipment."""

import argparse
import hashlib
import json
import os
import re
import stat
import tempfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RECORD = "record.json"
FILES = ("original.bin", "repeat.bin", "backup.bin", "reopened.bin")
MAX_RECORD = 64 * 1024
MAX_IMAGE = 16 * 1024 * 1024  # Offline resource cap, not a device image specification.
CANDIDATE = {"model": "BF-F8HP PRO", "firmware": "V0.53", "region": "US", "connector": "K1"}
SETUP = (
    "unit_ref",
    "model",
    "firmware",
    "hardware",
    "variant",
    "region",
    "cable_make",
    "cable_model",
    "connector",
    "bridge",
    "driver_version",
    "usb_ids",
    "os_build",
    "browser_build",
    "project_commit",
)
SCOPE = (
    "owner_scope_ref",
    "permission_ref",
    "protocol_review_ref",
    "identity_method_ref",
    "read_plan_ref",
    "exit_plan_ref",
    "backup_format_ref",
)
CHECKS = (
    "secure_context",
    "serial_available",
    "port_permission",
    "fresh_session",
    "identity_verified",
    "complete_read",
    "integrity_verified",
    "safe_exit",
    "disconnected",
    "unchanged_settings_verified",
)
APPROVALS = ("scope_approved", "permission_confirmed", "protocol_reviewed")
BACKUP = ("original_preserved", "backup_saved", "independent_reopen", "working_copy_separate")
UNKNOWN = {
    "",
    "?",
    "-",
    "unknown",
    "unsure",
    "pending",
    "n/a",
    "none",
    "null",
    "tbd",
    "unverified",
    "not known",
    "not recorded",
    "not tested",
    "not available",
    "not applicable",
    "tbc",
    "unspecified",
    "unconfirmed",
}


def template():
    def session():
        return {
            "source": None,
            "operator_ref": None,
            "session_ref": None,
            "started_utc": None,
            "observed": dict.fromkeys(SETUP),
            "checks": dict.fromkeys(CHECKS),
            "settings_check_ref": None,
            "outcome_ref": None,
        }

    return {
        "schema": 1,
        "scope": dict.fromkeys(SCOPE + APPROVALS),
        "expected": {**dict.fromkeys(SETUP), **CANDIDATE},
        "expected_bytes": None,
        "original_sha256": None,
        "first": session(),
        "second": session(),
        "backup": dict.fromkeys(BACKUP),
    }


def require(condition):
    if not condition:
        raise ValueError("Invalid evidence")


def private_folder(path):
    # Resolve before testing containment. No evidence paths come from the record.
    require(not str(path).startswith(("//", "\\\\")))
    folder = Path(path)
    require(not folder.is_symlink())
    folder = folder.resolve()
    require(not folder.is_relative_to(ROOT))
    require(not any((p / ".git").exists() for p in (folder, *folder.parents)))
    return folder


def initialize(path, record=None):
    folder = private_folder(path)
    folder.mkdir(mode=0o700)
    with (folder / RECORD).open("x", encoding="utf-8") as output:
        json.dump(template() if record is None else record, output, indent=2)
        output.write("\n")


def fingerprint(info):
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    require(not getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def read_file(path, limit, snapshots):
    before = fingerprint(path.lstat())
    require(before[2] <= limit)
    flags = os.O_RDONLY
    for flag in ("O_BINARY", "O_NONBLOCK", "O_NOFOLLOW"):
        flags |= getattr(os, flag, 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        require(fingerprint(os.fstat(stream.fileno())) == before)
        data = stream.read(limit + 1)
        require(len(data) == before[2] and fingerprint(os.fstat(stream.fileno())) == before)
    snapshots[path] = before
    return data


def unique_object(pairs):
    data = dict(pairs)
    require(len(data) == len(pairs))
    return data


def check_shape(data, shape):
    require(isinstance(data, dict) and data.keys() == shape.keys())
    for key, expected in shape.items():
        value = data[key]
        if isinstance(expected, dict):
            check_shape(value, expected)
        elif value is not None:
            if key in ("schema", "expected_bytes"):
                require(type(value) is int)
            elif key in CHECKS + BACKUP + APPROVALS:
                require(type(value) is bool)
            else:
                require(isinstance(value, str) and len(value) <= 160 and value.isprintable())
                require(value == value.strip())
                if value.casefold() in UNKNOWN or (
                    key != "usb_ids" and value.casefold() == "unavailable"
                ):
                    data[key] = None


def result(status, missing=(), conflicts=(), comparisons=None):
    # No text from a record, file name supplied by a caller or exception is emitted.
    return {
        "status": status,
        "physical_access": "HOLD",
        "hardware_qualified": False,
        "missing": sorted(missing),
        "conflicts": sorted(conflicts),
        "comparisons": comparisons or {},
    }


def assess(record, folder, snapshots):
    check_shape(record, template())
    require(record["schema"] == 1)
    missing, conflicts = set(), set()

    def check(field, value, valid=True):
        if value is None:
            missing.add(field)
        elif not valid:
            conflicts.add(field)

    def setup(prefix, values):
        for key in SETUP:
            value = values[key]
            field = f"{prefix}.{key}"
            check(field, value)
            if value is None:
                continue
            if key in CANDIDATE:
                check(field, value, value == CANDIDATE[key])
            if key == "variant":
                check(field, value, value in ("NRF", "NRFB"))
            if key == "usb_ids":
                check(
                    field,
                    value,
                    value == "unavailable" or re.fullmatch(r"[0-9A-F]{4}:[0-9A-F]{4}", value),
                )
            if key == "project_commit":
                check(field, value, re.fullmatch(r"[0-9a-f]{40}", value) and value != "0" * 40)
        # The documented PC03 example uses FTDI. A CH340 observation cannot stand in.
        if (
            re.search(r"\bPC03\b", values["cable_model"] or "", re.IGNORECASE)
            and values["bridge"] is not None
        ):
            check(f"{prefix}.bridge", values["bridge"], values["bridge"] == "FT232RL")

    for key, value in record["scope"].items():
        check("scope." + key, value, key not in APPROVALS or value is True)
    setup("expected", record["expected"])
    first, second = record["first"], record["second"]
    for name, session in (("first", first), ("second", second)):
        setup(name, session["observed"])
        for key in ("operator_ref", "session_ref", "settings_check_ref", "outcome_ref"):
            check(f"{name}.{key}", session[key])
        check(f"{name}.source", session["source"], session["source"] in ("synthetic", "bench"))
        stamp = session["started_utc"]
        check(f"{name}.started_utc", stamp)
        if stamp is not None:
            require(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", stamp))
            datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ")
        for key, value in session["checks"].items():
            check(f"{name}.{key}", value, value is True)

    for key in SETUP:
        observations = {s[key] for s in (record["expected"], first["observed"], second["observed"])}
        if len(observations - {None}) > 1:
            conflicts.add("setup." + key)
    if first["source"] and second["source"] and first["source"] != second["source"]:
        conflicts.add("session.source")
    if first["session_ref"] and first["session_ref"] == second["session_ref"]:
        conflicts.add("session.reused")
    if (
        first["started_utc"]
        and second["started_utc"]
        and first["started_utc"] >= second["started_utc"]
    ):
        conflicts.add("session.order")
    for key, value in record["backup"].items():
        check("backup." + key, value, value is True)

    size, digest = record["expected_bytes"], record["original_sha256"]
    check("expected_bytes", size)
    check("original_sha256", digest)
    if size is not None:
        require(1 <= size <= MAX_IMAGE)
    if digest is not None:
        require(re.fullmatch(r"[0-9a-f]{64}", digest))
    comparisons = {}
    original = None
    for filename in FILES:
        role = filename.removesuffix(".bin")
        comparisons[role] = "NOT_CHECKED"
        try:
            data = read_file(folder / filename, MAX_IMAGE, snapshots)
        except FileNotFoundError:
            missing.add("file." + role)
            continue
        if filename == FILES[0]:
            original = data
        if not data or (size is not None and len(data) != size):
            conflicts.add("length." + role)
            comparisons[role] = "WRONG_LENGTH"
        elif original is not None and data != original:
            conflicts.add("bytes." + role)
            comparisons[role] = "DIFFERENT"
        elif digest is not None and hashlib.sha256(data).hexdigest() != digest:
            conflicts.add("digest." + role)
            comparisons[role] = "WRONG_DIGEST"
        elif size is not None and digest is not None and original is not None:
            comparisons[role] = "MATCH"
    for path, snapshot in snapshots.items():
        require(fingerprint(path.lstat()) == snapshot)

    status = "SYNTHETIC_ONLY" if first["source"] == "synthetic" else "REVIEW_REQUIRED"
    if conflicts:
        status = "CONFLICT"
    elif missing:
        status = "INCOMPLETE"
    return result(status, missing, conflicts, comparisons)


def report(path):
    folder = private_folder(path)
    snapshots = {}
    raw = read_file(folder / RECORD, MAX_RECORD, snapshots)
    record = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object)
    return assess(record, folder, snapshots)


def rehearsal(folder):
    """Create a disposable synthetic example for desk checks only."""
    record = template()
    setup = record["expected"]
    setup.update(
        unit_ref="sample-unit",
        hardware="sample-revision",
        variant="NRF",
        cable_make="sample-make",
        cable_model="sample-cable",
        bridge="sample-bridge",
        driver_version="sample-driver",
        usb_ids="unavailable",
        os_build="sample-os",
        browser_build="sample-browser",
        project_commit="a" * 40,
    )
    record["scope"] = {**dict.fromkeys(SCOPE, "sample-reference"), **dict.fromkeys(APPROVALS, True)}
    record["backup"] = dict.fromkeys(BACKUP, True)
    for number, name in enumerate(("first", "second"), start=1):
        record[name].update(
            source="synthetic",
            operator_ref="sample-operator",
            session_ref=f"run-{number}",
            started_utc=f"2000-01-01T00:0{number}:00Z",
            observed=setup.copy(),
            checks=dict.fromkeys(CHECKS, True),
            settings_check_ref=f"sample-check-{number}",
            outcome_ref=f"sample-notes-{number}",
        )
    data = bytes(range(32))
    record["expected_bytes"] = len(data)
    record["original_sha256"] = hashlib.sha256(data).hexdigest()
    initialize(folder, record)
    for name in FILES:
        with (folder / name).open("xb") as output:
            output.write(data)


def render(review):
    lines = [
        "Radio Loadout | PGM-004-E | Offline evidence review",
        "Record status    " + review["status"],
        "Physical access  HOLD",
        "Hardware qualification has not been granted.",
    ]
    for role, comparison in review["comparisons"].items():
        lines.append(f"  {role:<14} {comparison}")
    for key in ("conflicts", "missing"):
        if review[key]:
            lines.append(key.upper())
            lines.extend("  - " + field for field in review[key])
    lines.append(
        {
            "INITIALIZED": "Edit the private record.json. Keep all evidence outside version control.",
            "INVALID": "Check the folder, file safety, schema and bounds. See the offline bench guide.",
            "INCOMPLETE": "Document missing evidence. Leave unverified fields null.",
            "CONFLICT": "Stop and investigate discrepancies. Preserve all originals.",
            "SYNTHETIC_ONLY": "Rehearsal only. No hardware observations are established.",
            "REVIEW_REQUIRED": "An independent reviewer must verify the records and source evidence.",
        }[review["status"]]
    )
    return "\n".join(lines)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        # Argument errors can otherwise echo private paths.
        self.exit(2, "Invalid arguments. Use --help. Physical access remains on HOLD.\n")


def main(argv=None):
    parser = Parser(description=__doc__, allow_abbrev=False)
    parser.add_argument("command", choices=("init", "report", "demo"))
    parser.add_argument("folder", nargs="?", help="Private local folder for init or report only")
    parser.add_argument("--json", action="store_true", help="Emit a redacted JSON summary")
    args = parser.parse_args(argv)
    if (args.folder is None) != (args.command == "demo"):
        parser.error("folder")
    try:
        if args.command == "init":
            initialize(args.folder)
            review = result("INITIALIZED")
        elif args.command == "demo":
            with tempfile.TemporaryDirectory() as temporary:
                folder = Path(temporary) / "rehearsal"
                rehearsal(folder)
                review = report(folder)
        else:
            review = report(args.folder)
    except (OSError, ValueError, RecursionError, RuntimeError, OverflowError):
        review = result("INVALID")
    print(json.dumps(review, indent=2) if args.json else render(review))
    return {"INVALID": 2, "INCOMPLETE": 1, "CONFLICT": 1}.get(review["status"], 0)


if __name__ == "__main__":
    raise SystemExit(main())
