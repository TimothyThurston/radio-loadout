# RL-SIM-01 simulated radio

The fictional **Radio Loadout Simulation RL-SIM-01** is a virtual analog
handheld with firmware **SIM-1.0**, revision **SIM-A**, and 128 FM/NFM slots.
Its layout, records and messages were invented for this project. None describe
a physical device or recommend operating frequencies or settings.

The [PGM-002 programming harness](simulated-programming.md) uses a separate
development instance of this fixture. The browser walkthrough remains read-only
apart from the existing fixture reset.

## Try it locally

Follow the [local serial lab startup instructions](driver-development.md#local-serial-connection-lab)
from a source checkout. The lab requires loopback access and
`RADIO_LOADOUT_SERIAL_LAB=1`. Production, staging and the runtime wheel do
not serve it. Only the page and its assets are fetched. The virtual device,
requests and configuration live in page memory.

1. At [the lab](http://127.0.0.1:8000/dev/serial), choose **Virtual radio · RL-SIM-01**,
   press **Select simulated device**, then **Connect**. The lab shows the
   selected simulation driver, interface version and supported operations.
   Identity is unverified and results start empty.
2. Press **Identify simulated radio**, then **View simulated capabilities**.
   Each button adds only the validated fields from its reply.
3. Choose **Fragmented** and **Read simulated configuration summary**. Expect
   3 populated channels, 3328 bytes and **Valid** integrity.
4. Press **Reset simulated radio**. It compares the restored image with the
   original byte for byte and clears results and verification. Read again
   to repopulate the display. Reset is a simulator control only.
5. Choose **Delayed**, request a summary and press **Release delayed response**.
   Repeat but press **Simulate unexpected disconnect** instead. Reconnect
   explicitly. Each new connection gets a fresh fixture and empty results.

## Offline image workspace

1. Connect the virtual radio and choose **Normal** or **Fragmented** delivery.
   Press **Capture original image**. Check the offline source, target,
   3328-byte size, integrity, SHA-256 and matching working copy.
2. Disconnect and press **Export original backup**. Check your downloads for
   `radio-loadout-original.rlimage`. Disconnect removes live verification.
   The preserved image stays available.
3. Clear the workspace and confirm. Import the downloaded file with the
   local file picker. Compare images and expect zero changed bytes. Reset
   the working copy and check that the original digest stays the same.
4. Reconnect. Identity starts unverified. Try another capture and cancel
   replacement to keep the imported original. Resetting the simulated radio
   changes only the fixture. None of these actions restores a physical radio.

See the [Device Image backup v1 specification](device-image-format.md) for
ownership, strict import checks and privacy limits.
Follow the [offline decoding walkthrough](configuration-decoding.md#try-it-on-windows)
to inspect the original or working copy, including empty slots and settings.
Try [offline encoding](configuration-encoding.md#try-it-on-windows) to review
and apply changes to the working copy while disconnected.

## Fictional image format

The [device](../tests/js/serial-lab/virtual-radio.mjs) owns a private original
and a working copy. Reads and snapshots return independent byte arrays.
Offsets are zero-based and inclusive. Integers use little-endian byte order.
Text fields contain printable ASCII padded with zeros.

| Bytes | Contents |
| --- | --- |
| 0–7 | `RLSIM`, format version 1, capacity 128 and slot size 24, one byte each after the signature |
| 8–119 | Manufacturer (32 bytes), model (16), firmware (16), revision (16), device type (32) |
| 120–127 | Reserved zeros |
| 128–133 | Six setting indices in the order below |
| 134–191 | Reserved bytes filled with `0xA5` |
| 192–3263 | 128 consecutive 24-byte slots |
| 3264–3323 | Unknown bytes filled with `0x6B` |
| 3324–3327 | FNV-1a 32-bit checksum of bytes 0–3323 for detecting accidental corruption only |

Each slot starts with a mode byte (0 empty, 1 FM, 2 NFM) and flags (bit 0
high power, bit 1 included in scan). Offsets 2 and 6 hold 32-bit receive
and transmit frequencies in Hz. Zero transmit means receive-only. Offsets
10 and 12 hold independent 16-bit receive and transmit tones. Zero means
none, bit 15 marks a synthetic DCS number, otherwise the unit is tenths of
a Hz for CTCSS. The eight-byte name starts at 14. Bytes 22–23 are reserved.
Slots 0, 4 and 127 contain simplex, receive-only and split-frequency fixtures.
The other 125 slots are empty.

| Setting | Values in index order | Default |
| --- | --- | --- |
| Squelch | 0 through 9 | 3 |
| Brightness | 0 through 4 | 2 |
| Backlight seconds | 0, 5, 15, 30 | 15 |
| Keypad sound | false, true | true |
| Scan | pause, skip, stop | pause |
| Battery saver | false, true | false |

Only the internal `changeSettings` hook modifies settings. It validates the
whole patch before applying it, leaves all other regions intact and updates
the checksum. With `{ interrupt: true }` it stops after the first changed
byte. An integrity failure blocks further changes until reset. Reset copies
the original fixture and checks both integrity and exact equality.

## Requests and failures

The [RL-SIM-01 driver](../tests/js/serial-lab/lab-drivers.mjs) implements
[driver interface v1](driver-development.md#driver-interface-v1) for
identification, capability discovery, status and configuration reads. The
lab uses the driver for its first three radio buttons. Status is available
to automated callers. The driver checks the exact identity on every action.
Requesting a summary before pressing **Identify simulated radio** performs
both exchanges under one controller operation. Only the summary appears.
Delivery faults apply to the requested reply. Identity-specific test faults
apply to the identity check and prevent the second request on failure.

The [simulation link](../tests/js/serial-lab/radio-link.mjs) accepts one local
function call at a time. There is no outbound byte stream. Replies enter the
existing mock port's readable stream. The session
reads a four-byte header, then the exact body length, retaining excess bytes
between reads. The header contains `0x53`, a one-byte operation ID and a
16-bit body length. Identify (1), capabilities (2), status (4) and reset (5)
return UTF-8 JSON up to 512 bytes. Status and reset report checksum validity
and equality with the original. Memory (3) returns the full 3328-byte image.
The summary checks the checksum, format, raw identity bytes and exact target,
all six setting indices and slot modes. A matching checksum alone cannot
make an invalid configuration pass these checks.

Normal delivery combines header and body. Fragmentation splits both the
header and body across three chunks. Delayed replies require explicit release.
Missing replies expire at the lab's 30-second read deadline. A disconnect
interrupts the header, truncation ends the stream early and malformed delivery
corrupts the signature. A failed exchange retires the connection. A successful
close permits manual reconnect. Failed cleanup blocks reuse until reload.

The [Node tests](../tests/js/test_virtual_radio.mjs) also inject a clock,
alternate identities and firmware, `invalid-identity`, `unsupported-firmware`,
`invalid-integrity`, interrupted edits and `cleanup-failure`. The default
decoder accepts only the identity above. A retired exchange cannot read from
or update a later connection.

These tests and the [browser scenarios](../tests/e2e/serial-lab.pilot.mjs)
exercise software behavior only. The [encoder tests](../tests/js/test_configuration_encoder.mjs)
check byte preservation and round trips without changing the virtual device.
There is no Builder programming path,
physical serial communication, hardware verification or evidence of real
device recovery here.
