# Offline configuration decoding

The development lab interprets a preserved [device image](device-image-format.md)
in page memory. RL-SIM-01 is fictional. Its frequencies and settings are for
testing only. Decoding neither establishes a live device identity nor authorizes
programming. No file upload, device exchange, browser storage or Builder import
is involved.

## Try it on Windows

1. Follow the [loopback startup instructions](driver-development.md#local-serial-connection-lab)
   from a source checkout. Open [the lab](http://127.0.0.1:8000/dev/serial).
2. Select **Virtual radio · RL-SIM-01**, **Select simulated device**, **Connect**
   and **Capture original image**. A summary alone does not preserve an image.
   Alternatively, import a private synthetic `.rlimage` with no connection.
3. Choose **Decode original**. Check slots 0, 4 and 127 against the table below.
   Toggle **Show empty slots** to see all 128 positions. Review the six settings
   and the validation notes.
4. Disconnect. Choose **Decode working copy**. It initially matches the original.
   **Clear preview** keeps both images available. **Reset working copy** or a
   confirmed replacement retires the preview. Decode again to refresh it.
5. Export the original before and after decoding to compare the files. Keep
   them private. Reloading the page discards the workspace and preview.

## Contract and ownership

The [driver registry](../tests/js/serial-lab/driver.mjs) snapshots an optional
`image.decode(bytes, metadata)` codec alongside the model validator. Its public
`driver.image.decode({ metadata, bytes })` wrapper captures one owned view,
checks the driver ID, interface, image version, exact target tuple, length
and model validation, then calls the codec with a separate copy. The
[generic contract](../tests/js/serial-lab/configuration-decoder.mjs) checks
the schema, typed settings, memory locations, common channel fields and complete
ordered byte coverage. It copies and freezes nested results. Only local,
reviewed JavaScript definitions are registered.

The [workspace](../tests/js/serial-lab/device-image.mjs) adds provenance.
`workspace.decode("original" | "working")` verifies the preserved original's
SHA-256, snapshots both buffers and checks both byte for byte before publishing.
Only the latest request for this workspace revision may update `preview`.
A new decode or preview clear retires earlier requests. Successful capture,
import, working replacement, reset and clearing advance the revision and
invalidate results even for identical bytes. Late successes and errors resolve
to no result. A current error propagates without a partial configuration,
image replacement or disconnection. Disconnect does not invalidate saved data.

`workspace.canDecode` reports offline support. A missing codec yields
`unsupported-decoder`. Connected `execute("decodeConfiguration")` remains
reserved and rejects before I/O. The [preview panel](../tests/js/serial-lab/configuration-panel.mjs)
shows only the current result and safe field diagnostics. Unknown drivers,
unsupported interfaces or formats, target mismatches, invalid integrity and
bad memory fields fail independently. Structural errors can include a field
and slot. Unsupported mappings produce limitations without changing bytes.

## Decoded schema v1

This transient schema evolves separately from the driver interface,
firmware, binary image and backup versions. Other schema versions fail closed.

| Preview field | Meaning |
| --- | --- |
| `schemaVersion`, `status` | 1 and `decoded` after successful validation |
| `metadata` | [Frozen image metadata](device-image-format.md#metadata), including driver, interface, manufacturer, model, firmware, hardware revision, optional region and type, image version and size |
| `workspace`, `revision`, `role`, `source` | Local symbol, monotonic revision, original or working, capture or import |
| `originalDigest` | SHA-256 of the original backup prefix including its metadata. A changed working image has the same original reference. |
| `memories`, `counts` | Records with original numeric or string index, offset, length, explicit empty state and optional channel. Derived capacity, populated and empty counts. Both fields are null for a settings-only device. |
| `settings` | Typed stored values with stable IDs, labels and optional units, source indices and supported values |
| `regions` | Consecutive source offsets and lengths, field names and interpretations, including reserved, unused, unknown, mixed and integrity bytes |
| `findings`, `limitations` | Preservation notes, mapping warnings and unavailable information |

## RL-SIM-01 interpretation

The [model codec](../tests/js/serial-lab/rl-sim-01-decoder.mjs) uses the
[fictional v1 layout and setting tables](simulated-radio.md#fictional-image-format).
It reads the supplied payload only. The existing model validator checks the
3,328-byte length, FNV-1a, header, printable zero-padded identity, exact
target, six indices and all mode markers. FNV-1a detects accidental corruption
only. Neither checksum authenticates a source.

Offsets 0–119 contain the header and identity. Bytes 120–127 and 134–191 are
reserved. At 128–133 the fixture indices `3, 2, 2, 1, 0, 0` select squelch 3,
brightness 2, backlight 15 seconds, keypad sound true, scan behavior
`pause` and battery saver false. Each record retains its offset, raw index
and ordered supported values. These are stored selections. No manufacturer
default or [settings recommendation](radio-settings.md) fills gaps.

Bytes 192–3263 contain 128 zero-based slots at `192 + 24 × index`. Mode zero
leaves all 23 remaining bytes uninterpreted. Populated records use the
following mapping to the [universal channel model](../src/radio_loadout/models.py).

| Slot bytes | Decoded meaning and mapping |
| --- | --- |
| 0 | 1 = FM, 2 = NFM. Other nonzero markers fail. |
| 1 | Bit 0 is a high-power flag with no wattage. Bit 1 sets `scanIncluded`, mapping to normal (`""`) or skipped (`"S"`) independently of global scan. Bits 2–7 remain in `unknownFlags`. |
| 2–5, 6–9 | Unsigned little-endian integer `receive_frequency_hz` and `transmit_frequency_hz`. RX must be positive. TX zero maps to null and derives `receive_only`. No band or offset is inferred. |
| 10–11, 12–13 | Independent little-endian RX and TX tones for analog settings. On receive-only slots, TX tone and power are inactive source information in `inactiveTransmit` only. |
| 14–21 | Nonblank printable ASCII name, full width or followed only by zero padding |
| 22–23 | Reserved, preserved in place |

Tone zero means None. Bit 15 marks a numeric DCS code. The remaining
integer must spell three digits 0–7 when padded in decimal, following
[Radio Loadout DCS conventions](../src/radio_loadout/dcs.py). Thus 23 displays
as 023. Polarity is unknown. Other nonzero words store CTCSS in tenths of
a hertz. Values outside the Python Tone range of 50–300 Hz remain visible
with a mapping warning. The image supplies no tuning step or comment.
No Python defaults are applied.

| Slot | Name / mode | RX / TX in Hz | RX / TX tone | High flag / scan |
| --- | --- | --- | --- | --- |
| 0 | SIM A / FM | 11000001 / 11000001 | None / None | Clear / included |
| 4 | SIM RX / NFM | 22000002 / receive only | DCS 123 / inactive (None stored) | Inactive (clear) / skipped |
| 127 | SIM PAIR / FM | 33000003 / 44000004 | CTCSS 91.5 Hz / DCS 245 | Set / included |

The other 125 slots are empty. Bytes 3264–3323 are unknown and bytes
3324–3327 hold the checksum over 0–3323. No fill pattern is required.
The complete binary image remains authoritative. Future encoding would
need separately reviewed field masks, preservation of every untouched bit,
integrity updates and an independent round-trip check before any consideration
of [controlled writes](driver-development.md). This lab has no edit or write path.
