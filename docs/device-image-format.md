# Device Image backup v1

This development-only format preserves a complete simulated binary configuration.
The serial lab supports [RL-SIM-01](simulated-radio.md) only. The Builder's
[channel JSON v1](backup-format.md) stores channel drafts and
[full-loadout JSON v2](loadout-format-v2.md) adds profile and settings plans.
Neither JSON format contains a device image. Their importers and exporters are unchanged.

## File layout

The [container implementation](../tests/js/serial-lab/device-image-backup.mjs)
uses the extension `.rlimage`. All offsets are zero-based. All header integers
are unsigned, big-endian. The payload retains its own byte order.

| Offset | Bytes | Meaning |
| --- | --- | --- |
| 0 | 8 | ASCII `RLIMAGE` followed by LF, hex `52 4c 49 4d 41 47 45 0a` |
| 8 | 2 | Container version, exactly 1 |
| 10 | 4 | M, metadata length in bytes, 1–65,536 |
| 14 | 4 | N, image length in bytes, 1–16,777,216 |
| 18 | M | Canonical UTF-8 JSON metadata |
| 18 + M | N | Complete original configuration, including reserved and unknown bytes |
| 18 + M + N | 32 | Raw SHA-256 digest of all preceding file bytes |

The exact file length is `18 + M + N + 32`, at most **16,842,802 bytes**.
The picker checks size before reading. These are lab resource limits. Each
driver can impose stricter bounds. No padding, compression, appended bytes,
external content or extra sections are allowed.

## Metadata

Version 1 uses a flat object with the following keys in this exact order.
All are required except the two optional identity fields. A positive integer
must be representable exactly as a JavaScript safe integer. Strings are
nonempty Unicode scalar text with no leading or trailing ECMAScript whitespace
and no C0, DEL or C1 control characters.

| Field | Type and constraint |
| --- | --- |
| `format` | String `radio-loadout-device-image` |
| `version` | Integer 1 matching the header |
| `driver` | Registered local driver ID, lowercase ASCII alphanumeric groups separated by a single dot or hyphen |
| `interfaceVersion` | Positive integer matching the registered driver interface |
| `manufacturer` | Exact manufacturer string |
| `model` | Exact model string |
| `firmware` | Exact firmware string |
| `revision` | Exact hardware revision string |
| `region` | Region string only when present in the matched target tuple |
| `type` | Device type string only when declared by the driver |
| `imageVersion` | Positive integer identifying the driver's binary configuration format |
| `length` | Positive integer equal to N |
| `capturedAt` | Original UTC timestamp in exact `YYYY-MM-DDTHH:mm:ss.sssZ` form |
| `algorithm` | String `SHA-256` |

Serialize in table order with ECMAScript `JSON.stringify` and no replacer,
indentation, byte order mark or final newline. Encode directly in UTF-8 without
normalizing text. Import requires fatal UTF-8 decoding and an exact match
against the canonical serialization after schema validation. Duplicate or
unknown keys, alternate escaping, reordered keys and invalid dates fail.
New fields or a different wire encoding require a new container version.
Driver interface, binary layout, firmware and container versions evolve
independently. No implicit migration or fallback is attempted.

## Verification

Hash the exact file prefix from offset zero up to, but excluding, the digest.
The digest itself is binary. The panel displays its 64 lowercase hexadecimal
digits. The [independent test vector](../tests/js/test_device_image.mjs)
includes literal header bytes, JSON, payload and expected digest.
Missing, malformed, inconsistent or mismatched data fails without repair.

The local registry resolves the named driver and checks the exact identity,
including a single supported firmware, hardware and regional tuple. It must
support configuration reads and the requested binary format. Its offline
validator checks the payload separately. RL-SIM-01 reuses the same structural
checks and internal FNV-1a checksum as a connected simulation read.

These checks detect accidental changes. Anyone able to edit the file can
recompute the hashes. They provide no authentication, ownership, trusted
origin or manufacturer authorization. A target match cannot establish that
two images came from the same individual device.

## Workspace and lifecycle

- **Capture original image** explicitly requests a verified driver read.
  Identity, model validation and hashing belong to that action. Publication
  requires the same live operation and connection. Reading just a summary
  never replaces a preserved image.
- **Import device-image backup** validates a selected file offline. It cannot
  open a port, verify an attached device, change the fixture or authorize a
  write. Imported images retain their original timestamp. Source (capture
  or import) and role (original or working) are local workspace attributes
  excluded from the file, so re-export preserves the exact bytes.
- The [workspace](../tests/js/serial-lab/device-image.mjs) privately owns
  separate buffers and an immutable reference digest. Consumers get byte
  copies and frozen scalar metadata. Original reads, export, comparison,
  reset and working replacement recheck the preserved digest. The internal
  working replacement requires the same original reference, metadata and
  source, and a complete model-valid payload. No byte editor is exposed.
- [Comparison](../tests/js/serial-lab/device-image-diff.mjs) requires matching
  targets, versions and lengths. It reports exact changed-byte and contiguous
  range counts, with details for the first 32 ranges. Each range uses a
  zero-based offset and byte length, ending just before offset plus length.
  No channel or settings meaning is inferred.
- Resetting the working copy copies the original. Clearing removes both.
  The UI asks before clearing or replacing saved data or discarding working
  changes. Cancellation and failure leave the workspace intact. A newer
  import retires an older one.
  Disconnect retires capture and clears live results. Preserved images stay
  offline, independent of any subsequent connection.
- Export starts a local download of `radio-loadout-original.rlimage`. Check
  the saved file yourself. Files are unencrypted and can contain sensitive
  configuration. Keep downloads private and out of source control. The lab
  uploads nothing and does not persist images in browser storage. Reloading
  discards the workspace. Clearing it cannot erase a downloaded file.

### Replacement decisions

The workspace prepares a private, validated candidate before asking for
approval. The dialog identifies the current and proposed images by source,
target, capture time and digest. The working change count belongs to the
current workspace. Invalid candidates never trigger a prompt.

The internal API now takes a `confirm(review)` callback instead of reusable
Boolean options. The callback may wait for the operator. Return the result
of `review.approve()` to accept, or decline by returning nothing. Calling
`approve()` issues a single-use token for this workspace, revision, action
and candidate. Calling it alone does not commit anything. The workspace
rechecks ownership immediately before the synchronous change. The callback
receives frozen summaries, never the stored buffers.

Replacing either buffer, resetting or clearing advances the revision, even
if the bytes match. Supersession, cancellation, failed decisions and loss of
the capture connection invalidate outstanding approvals. Clearing saved data
and resetting modified working data use the same review rules. No decision
is saved in the backup or browser storage.

Use the [local lab setup](driver-development.md#local-serial-connection-lab)
and [walkthrough](simulated-radio.md#offline-image-workspace) to try it.
The [read-only decoder](configuration-decoding.md) can preview either image
without changing the backup format. [Offline encoding](configuration-encoding.md)
uses the same approval mechanism to update only the working copy. The
original remains the sole export. Programming, readback and physical
recovery remain future work. No hardware compatibility is claimed.
