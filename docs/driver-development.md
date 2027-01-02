# Radio driver development

These standards define proposed native programming boundaries and the evidence
required for a support claim. Hardware verification still requires bench evidence.
The first release target follows the [standalone analog V1 checklist](release-checklist.md#first-supported-radio).
BF-F8HP PRO V0.53 remains **Documented**, with hardware verification pending.
[Current profile evidence](radio-profiles.md#bf-f8hp-pro-v053-pilot-revision-1)

For the provisional BF-F8HP PRO, see the [target requirements](bf-f8hp-pro-target.md)
and [operation-by-operation evidence](bf-f8hp-pro-provenance.md#operation-decisions).
No model-specific requests are approved.

## Proposed architecture

| Layer | Responsibility |
| --- | --- |
| Browser transport | Owns browser permission, connection open/close, byte I/O, cancellation, and disconnect handling. Web Serial is a candidate transport. Supported browser, OS, and cable combinations require separate evidence. |
| Model-specific driver | Owns device identification, protocol framing and validation, and the supported read and write operations for that target. It enforces the device write boundary, including permitted address ranges and identity checks. |
| Image codec | Decodes supported channels and global settings and encodes approved changes against the original image. It preserves bytes outside the verified fields and rejects edits it cannot represent safely. |
| Builder | Displays the identified target, original values, and proposed differences. It lets the operator edit and preview the plan. The write action requires a separate confirmation bound to the device, original image, and reviewed changes. |

Programming changes persistent configuration. Live control is a separate
capability with its own permissions and evidence. Configuration-file export
supports offline workflows and interoperability. Success in any one of these
capabilities supplies evidence only for that capability.

### Development-only read transport

The [byte transport contract](../tests/js/helpers/byte-transport.mjs) is shared
by the [scripted transport and exact reader](../tests/js/helpers/read-only-transport.mjs)
and the [mock Web Serial adapter](../tests/js/helpers/mock-web-serial.mjs).
Selection is an explicit, separate action. One session owns the handle returned
by `await transport.open()`. Each `read()` yields a nonempty `Uint8Array` or
`null` at end of stream. After EOF or a read failure, retire the handle and
await `close()`. Repeated closes share cleanup. The adapter cancels a pending
read, releases its reader lock and closes the port in that order.

Read-only `state` follows **Closed → Opening → Open → Closing → Closed**.
`readPending` tracks the single permitted read separately. The session assembles
bounded exact reads and retains excess bytes only for that handle. Timeout,
in-flight cancellation or disconnect discards partial data and starts cleanup.
An explicit session reopen can wait for cleanup. The transport rejects overlapping
opens. Failed setup rolls back acquired resources. Unconfirmed cleanup keeps the
connection **Closing** until success or a terminal **Faulted** result.

`diagnostics.operation` and `diagnostics.cleanup` record failures separately,
with a code and the original exception. A fault blocks reuse without retry.
The [conformance tests](../tests/js/test_transport_contract.mjs) exercise
synthetic inputs only. Real browser access, device identity, hardware behavior
and programming remain unverified.

### Local serial connection lab

Open the source checkout in VS Code with the project's Python environment
installed. In a PowerShell terminal at the repository root, run

```powershell
$env:RADIO_LOADOUT_SERIAL_LAB = '1'
.\.venv\Scripts\python.exe -m uvicorn radio_loadout.web.app:app --app-dir src --host 127.0.0.1 --port 8000 --no-proxy-headers
```

Open [the serial lab](http://127.0.0.1:8000/dev/serial). Only the opted-in
development factory serves the page and its allowlisted modules, checking
both the client address and host on every request. The assets ship in the
source archive and are excluded from the wheel. Production and staging ignore
the flag. Stop the server with Ctrl+C and run
`Remove-Item Env:RADIO_LOADOUT_SERIAL_LAB` to clear the terminal setting.

The page reports secure context and Web Serial API presence separately.
Browser capabilities are informational. The [controller](../tests/js/serial-lab/controller.mjs)
receives only the [simulator](../tests/js/serial-lab/simulator.mjs) here. Selection
and connection each require a button press. The controller observes the shared
session state, removes the disconnect listener when retiring an attempt and
ignores late events from that attempt. Only the last eight transitions are
displayed. Selection and diagnostics stay in page memory.

Choose a scenario, then press **Select simulated device**. Changing scenarios
clears the previous selection. Disconnect before changing a connected scenario.

| Scenario | Exercise |
| --- | --- |
| Normal connection | Press **Connect**, then **Disconnect**. Press **Connect** again and **Simulate unexpected disconnect**. Both paths return to Closed and require an explicit reconnect. |
| Cancel selection / Deny permission | Selection reports the chosen outcome. Connect stays disabled. |
| Device unavailable / Fail opening | Press **Connect**. The device is unavailable or opening fails. The connection stays Closed. |
| Delay opening | Press **Connect**, then **Finish delayed open**. To test interruption, press **Disconnect** while Opening and then finish the delayed open. Closing must resolve to Closed without showing Open. |
| Fail cleanup | Connect, then disconnect normally or simulate a loss. Faulted blocks reuse. Reload the page for a new simulation. |
| Virtual radio · RL-SIM-01 | Connect, then follow the [simulated radio walkthrough](simulated-radio.md) to identify the fictional target, read its configuration summary and test recovery. |

After the [browser test setup](browser-tests.md#install-and-run), run
`npx playwright test --config tests/e2e/playwright.serial.config.mjs` for the
three-engine desktop and narrow suite. Injected interfaces verify simulated
behavior only. Native permission handling, physical disconnect timing, cable
behavior and compatibility with an identified radio still require separate
review and [bench evidence](#automated-and-bench-evidence).

### Driver interface v1

The development lab uses a [local registry and driver contract](../tests/js/serial-lab/driver.mjs).
The [lab registrations](../tests/js/serial-lab/lab-drivers.mjs) contain one
simulation-only driver, `rl-sim-01`. The interface version describes the
JavaScript contract. Firmware and the binary image format have their own
versions. No registration grants a physical support level.

- `registry.get(id)` selects a candidate by stable ID. `registry.select(device)`
  matches supplied evidence against manufacturer, model, declared device type
  and one exact tuple of firmware, hardware revision, optional region and
  optional variant. An absent region or variant cannot match a declared one.
  Neither method opens a connection.
  Unknown IDs, unsupported devices or firmware, mismatches and ambiguous matches
  are errors. Registration order never breaks a tie.
- `driver.verifyCompatibility(device)` checks supplied identity without I/O.
  `driver.execute(controller, operation, fault?)` checks support before entering
  the controller. The controller grants one action exclusive use of the existing
  session. The driver identifies and verifies the connected target during that
  action, including when the caller requests capabilities or an image first.
  No intermediate identification result is published.
- `metadata.configuration` describes whether a device has configuration.
  `metadata.operations` and `driver.unsupported` describe connected operations.
  `capabilities` reports device-specific features after verification. A driver
  need not report analog modes or channel slots. `readConfiguration` returns
  caller-owned bytes and a validated summary. The application displays the
  summary. Offline decoding is a separate image capability.
- `decodeConfiguration`, `encodeConfiguration`, `program`, `verifyReadback`,
  `recover` and `liveControl` are reserved on the controller. Each rejects with
  `unsupported-operation` before any I/O or state change. Simulation reset
  belongs to the fixture and provides no recovery evidence.

Drivers supporting configuration reads may also declare an optional
`image` with a positive integer `version` and a local `validate(bytes, target)`
function. It receives a separate byte copy and must return or resolve to
`true` after checking the target's complete binary format without device I/O.
The [Device Image v1 workspace](device-image-format.md) requires this extension.
For capture, the optional fourth argument to `execute` supplies an abort
signal and a preparation callback. The callback receives that read's verified
identity, private bytes, an ownership check and the controller's immutable
read record. Capture must still own that exact record after the completion
notification, even when an observer reuses the identity object. Ordinary
reads retain the existing result shape. See [PGM-001](programming-safety.md).

An optional image codec enables [offline configuration decoding](configuration-decoding.md)
of a preserved original or working copy. The workspace supplies provenance
and revision checks. The codec receives no controller or exchange callback.
Drivers with a validator and decoder can also register a field policy and
encoder for [offline working-copy changes](configuration-encoding.md).
Only RL-SIM-01 offers this in the lab. Application to a working copy grants
no permission to program a device.

Retiring a capture stops publication. The controller keeps exclusive use
of the stream until the current reply has been consumed. It discards a
valid retired reply and still closes on framing failures or read deadlines.
Once decoding finishes, validation, hashing and [operator review](device-image-format.md#replacement-decisions)
use no transport resources. Cancellation can release the controller at
that point. A late completion cannot publish identity, close the connection
or release a newer request. Disconnect invalidates live capture approval.

The [device-specific adapter](device-driver-architecture.md) builds a
separate, test-only catalog for fictional variants. Its read handler accepts
a third argument, the controller's current-ownership check, and tests it
before each block. Drivers declaring a variant cannot register an offline
image codec while device-image v1 lacks that field. Existing RL-SIM-01
backups and the normal lab registry remain unchanged.

The model driver chooses the protocol decoder. The controller owns concurrency,
disconnect and retirement, and the transport owns exact reads and deadlines.
Only a completed action on the same connection can publish a result and
verified identity. An overlapping or retired action returns no result. An
operation failure closes the connection and clears device information.
The original error and any cleanup error remain separate in the controller
snapshot. Failed cleanup permanently blocks reuse of that session.

#### Adding a simulated driver

1. Document the target, limitations and [source permissions](licensing-decisions.md#evidence-for-new-material).
   Implement the v1 definition with `identify`, `capabilities` and only the
   optional operations supported by the model. Use the scoped exchange callback
   for each reply. Keep device internals outside the driver.
2. Register the definition explicitly in a local registry. Supply a unique
   lowercase ID, exact targets, interface version, classification, limitations
   and operations. Registration validates and freezes a copy of the metadata.
   No drivers are fetched or discovered at runtime.
3. Exercise selection in both registration orders, identity failures, malformed
   replies, disconnects and unsupported calls. The [driver tests](../tests/js/test_radio_driver.mjs)
   include a second, test-only indicator with no configuration memory. Review
   any new lab assets individually and extend the isolation tests before
   adding them to the development allowlist.

## Support levels

Record every claim against the exact model, firmware, and applicable regional
or hardware revision, along with the tested browser, OS, and cable or adapter.
Mark unknown or untested combinations explicitly. Connecting to a serial
adapter identifies the transport endpoint. Selecting a Builder profile selects
a planning target. Radio identity must be established by the driver's
documented verification procedure. An unknown or mismatched target keeps
writes disabled.

| Level | Required evidence | Allowed claim |
| --- | --- | --- |
| **Planned** | A scoped target proposal and a list of evidence still needed. | A target under consideration. |
| **Documented** | Cited, versioned sources for the model, firmware, and documented capabilities, with known gaps recorded. | Document-based planning and review for the cited scope. Hardware communication and programming remain unverified. |
| **Experimental** | A candidate revision, recorded protocol sources and permitted use, and reproducible synthetic transport and image tests for the prototype's operations and failure paths. Record separately any observed bench results and their exact limits. | Experimental implementation for its stated test scope. Automated results support prototype claims only. |
| **Read-only** | Bench evidence of device identity, repeatable reads, validated original images, and no persistent configuration changes. Exercise disconnect behavior and document any model-specific volatile differences. | Verified read-only operation for the recorded setup and supported reads. Writes remain disabled. |
| **Programming beta** | Read-only evidence plus controlled physical writes, readback of intended changes, protection of other data, and a demonstrated restore on the recorded setup. Document recovery, known limits, and the approved test scope. | Limited hardware-tested programming for the exact tested operations and environment. |
| **Fully supported** | Repeatable bench evidence for the complete claimed workflow, including supported channels and settings, the reviewed Everyday preset, write, readback, restore, and applicable release gates. Publish the tested scope and known exclusions. | Supported standalone browser programming within the published scope. Live control and other hardware or environment combinations require their own evidence. |

Follow the existing [protocol sourcing and permissions policy](licensing-decisions.md#evidence-for-new-material).
Record sources and limitations with the candidate evidence. Treat status as a
claim about a tested scope, so changes in firmware, driver behavior, or the
supported environment require review of the affected evidence.

## From read to verified write

1. **Verify the target.** Identify the radio using the driver’s documented
   procedure and check the exact supported scope before offering a write.
   A transport reconnect, device change, or unresolved mismatch invalidates
   the current target and any pending write confirmation.
2. **Establish repeatable reads.** Validate complete responses and image format.
   Repeat reads on the bench and verify the read sequence leaves persistent
   configuration unchanged. Record each permitted model-specific volatile-byte
   difference and its meaning.
3. **Save the original image.** Before preparing edits, save a validated,
   recoverable copy under the operator’s control. Check its completeness,
   integrity, and association with the identified target. Preserve it
   separately from the working image. Before any controlled write, document
   the recovery procedure, its prerequisites, and when to stop for assistance.
4. **Decode and preview supported changes.** Decode only verified fields.
   Generate the candidate from the original image, preserve unknown and
   unsupported bytes, and verify the intended changes against the original.
   Block any write touching protected or unverified regions, including
   calibration and service data. If required write granularity would touch a
   prohibited region, the operation remains unavailable.
5. **Confirm the exact write.** Show the target and reviewed difference,
   validate that the device, baseline, and plan still match the preview, and
   require explicit confirmation before sending a write. Changes to target,
   original image, or intended edits require a new preview and confirmation.
6. **Read back and verify.** Compare readback with the approved changes and
   check unchanged persistent data within the supported scope. Report
   verification only after the checks pass. Prove the recovery path by
   restoring and verifying the original image within that scope on the bench.

On disconnect, partial write, or unexpected readback, stop the operation.
Report what was attempted, what was acknowledged or verified, and what is
unknown about device state. Preserve the original image and the relevant
local evidence. Re-establish identity and assess device state before any
operator-directed recovery. Never automatically retry a write or restore an
image over an uncertain target.

Keep original images and sensitive channel data under the operator’s local
control by default. Exclude them from uploads, telemetry, shared diagnostics,
and public fixtures. Any shared evidence should use synthetic or
appropriately redacted data, subject to applicable permissions.

## Automated and bench evidence

**Automated checks** use synthetic transport transcripts or scripted transport
doubles and synthetic images. Exercise malformed and partial responses,
timeouts and disconnects, identity mismatch, protected and unverified ranges,
unknown-byte preservation, stale confirmation, and write/readback failures.
Check that errors stop further writes, report uncertainty, and do not
automatically initiate retries or restores. Passing automated checks
establishes behavior against the test inputs.

**Bench evidence** records the exact radio model, firmware, applicable
hardware and regional revision, browser and version, OS and version, cable or
adapter, candidate revision, date, and operator. Record each operation, the
expected and observed result, any mismatch, and the recovery outcome. Include
an original-image integrity reference and scoped readback and restore results
while keeping sensitive contents local. Mark untested or failed operations
explicitly.

Use a minimal, reversible change reviewed by the operator, and avoid on-air
transmission during memory-programming verification. Document any allowed
volatile-byte differences as model-specific exceptions with the observed
reason and affected locations. Other unexpected differences require
investigation before claiming verification.

## Everyday preset

Each fully supported target requires a sourced, versioned Everyday preset
with an explicit model and firmware scope, a review record, and bench
evidence for the supported fields. Label manufacturer defaults as defaults
only when supported by the exact source. Label project recommendations
separately, including their rationale and source. Label values read from the
radio as device values, with the readback as their evidence.

Preview a preset as editable changes against the current plan and identified
device baseline. Preserve unsupported fields and let the operator keep or
adjust each supported edit. Selecting a preset changes only the plan.
Programming still requires a separate reviewed write and explicit
confirmation. [Current manual settings guide](radio-settings.md)
