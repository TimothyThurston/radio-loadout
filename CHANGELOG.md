# Changelog

## Unreleased

- [PGM-001 programming safety](docs/programming-safety.md) adds simulator-only
  preflight and rejection tests. PGM-001-R1 rejects a capture superseded during
  its completion notification.
- [PGM-002](docs/simulated-programming.md) exercises authorized RL-SIM-01
  writes, independent readback, interrupted writes and verification failures
  in a local test harness. Physical programming remains unsupported.
- [PGM-003](docs/simulated-restoration.md) adds a separately approved
  reversal of a verified simulated write. It checks the original backup and
  verifies every restored byte. An uncertain outcome ends the session.
- [PGM-004-C](docs/device-driver-architecture.md) adds variant matching and a
  test-only adapter for inspecting explicitly readable regions on fictional
  devices. Partial results cannot become device-image backups.
- [PGM-004-D](docs/synthetic-device-fixtures.md) tests the read-only adapter
  against two fictional RL-SIM-03 variants, fixed reply vectors and simulated
  failures. The fixtures stay outside the web lab and production package.
- [PGM-004-E](docs/bench-qualification.md) adds a development-only offline
  checklist and redacted reports for comparing two private session records
  and backup evidence. Physical radio access stays on hold.
- [PGM-005-A](docs/programming-workflow.md) adds an opt-in local workflow for
  verifying a backup, editing, programming and restoring a simulated RL-SIM-01.
  Physical programming remains unavailable.
- [PGM-005-B](docs/channel-editor.md) expands the simulated programmer to
  all 128 slots with RX and TX frequencies, tones, power, channel management,
  multi-channel edits and undo before application.
- The browser Builder supports analog channel planning, local draft saving,
  CHIRP Generic CSV import, review and export, and portable JSON backups.
  Full-loadout JSON also preserves the selected profile and settings plan.
  [Builder features](README.md#current-features)
- The BF-F8HP PRO V0.53 profile supports document-based compatibility review.
  The settings editor supports manual planning. Hardware verification is
  pending, and native radio read and write remain future work.
  [Radio profiles](docs/radio-profiles.md) · [Settings guide](docs/radio-settings.md)
- The ISS voice pack offers reviewed additions for two source-dated nominal
  FM receive-only downlinks. The source dates record reference checks.
  Live status and actual reception remain outside the evidence.
  [ISS presets](docs/satellite-presets.md)
- ZIP discovery and Trip Planner are opt-in loopback development pilots.
  ZIP lookup can use a reviewed local override. Trip Planner uses bundled
  synthetic repeaters with the fictional route or a local GPX track and
  renders a schematic preview. Production and staging keep both pilots
  disabled. [Local pilot setup](README.md#local-synthetic-zip-code-repeater-pilot) ·
  [Trip Planner preview](README.md#trip-planner-preview)
