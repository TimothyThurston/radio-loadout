# PGM-004-B · BF-F8HP PRO protocol evidence

**Research disposition · Hold native device communication**

[Target and acceptance criteria](bf-f8hp-pro-target.md) ·
[Driver standards](driver-development.md) ·
[Source review policy](licensing-decisions.md#evidence-for-new-material)

BTECH identifies software and accessories for this model. The sources
reviewed here did not establish a versioned, permitted specification for
identifying this radio, reading its configuration or ending the session
without persistent changes. This is a finding about the reviewed material.
It does not rule out the existence of other specifications.

## Source register

Desktop review by Codex, 2027-01-01. The date applies to every entry below.
The review compared public manufacturer documentation, browser API references
and upstream project metadata with the repository at
[e4b61fd](https://github.com/TimothyThurston/radio-loadout/commit/e4b61fd43b6de4f13099a334b6dbfa42f9ba4aec).
The project owner retains permission decisions. Profile and driver reviewers
must reassess the cited material before accepting a new use. The recorded
locators attribute the factual findings. No third-party document, source,
image, firmware, test transcript or software package is incorporated.

| Key | Source and locator | Finding and limit |
| --- | --- | --- |
| P1 | Radio Loadout [profile definition](../src/radio_loadout/radio_profiles.py) and [original evidence](radio-profiles.md#primary-source-evidence), revision 1 | Checked the identifier, scope, bands, capacity, uncertainties and disabled capabilities. The historical manual digest belongs to the 2026-11-06 review. This review checked the displayed revision and contents without re-hashing the PDF. |
| R1 | Master Project Development Plan Revision 4.0, 2026-12-31, prior setup report | A vendor CPS read was reported with hardware 1.00 and a CH340 cable. No raw record, CPS build, independent observation or device qualification was supplied here. Use only to plan later confirmation. |
| M1 | BTECH [US instruction manual](https://baofengtech.com/wp-content/uploads/2026/01/BTECHmanual_BF-F8HPPRO_2026.pdf), print V3.1, V53, pp. 9, 22, 32, 45–46, 74, 78 | Checked capacity, zones, bands, Radio Info fields, print scope and copying notice. Searches for serial, computer and PC03 found no corresponding protocol section. Menu options establish no binary layout. |
| M2 | BTECH [product specifications](https://baofengtech.com/product/bf-f8hp-pro/), memory, bands, channel programming, battery and accessory rows | Product overview, K1 interface and separate USB-C battery charging. The band summary differs from M1 and M4. Treat it as a mutable model overview. |
| M3 | BTECH [software directory](https://baofengtech.com/software/), BF-F8HP PRO and BF-F8HP entries | Lists PRO Windows CPS, CHIRP-next and V53 firmware separately from the original model. A download listing does not establish file equivalence or a documented read procedure for another application. |
| M4 | BTECH [V0.53 release article](https://baofengtech.com/bf-f8hp-pro-firmware-v0-53-is-live-smarter-scanning-better-airband-more-control/), airband, keypad receive-only and firmware warning sections | Distinguishes NRF and NRFB even at the same firmware version. The warning concerns firmware files. No equivalence of programming protocols follows. Bootloader operations are excluded. |
| M5 | BTECH [PC03 USB-A](https://baofengtech.com/product/pc03/), chipset and connector sections | Documents FTDI FT232RL and K1 for this cable. No evidence of equivalence with the reported CH340. |
| M6 | BTECH [website terms](https://baofengtech.com/terms-of-use/), updated 2026-08-14, §§2, 5, 7 and M1 p. 78 | Limited website permission. Restrictions address copying, distribution and software reverse engineering. The manual separately restricts reproduction. No project permission for reusing downloads or implementing a protocol was established here. |
| W1 | MDN contributors, [requestPort](https://developer.mozilla.org/en-US/docs/Web/API/Serial/requestPort) and [getInfo](https://developer.mozilla.org/en-US/docs/Web/API/SerialPort/getInfo), description and return values | Browser permission requires user action in a supporting secure context. USB identifiers describe the selected USB endpoint. This is API context only. No browser example code or documentation is reused. |
| U1 | CHIRP [upstream project](https://github.com/kk7ds/chirp), license listing, [project roadmap](https://chirpmyradio.com/projects/chirp/roadmap), issues 12111 and 12343 | The repository lists GPL-3.0. Indexed issue titles distinguish V0.44 and V0.52 work. Search results also surfaced older driver snippets. They are excluded from implementation evidence. Issue detail access was incomplete. No inference about current V0.53 coverage or per-file rights. |

## Operation decisions

Every row is a separate decision. No wire constants, acceptable address
ranges, timing defaults or image sizes have been selected. Even a read-only
operation could require outbound requests. An unknown request or side effect
blocks the entire sequence, including its first message.

| Operation | Basis today | Required to change the decision |
| --- | --- | --- |
| Select a browser port | W1, M2, M5. Design only. | Confirm the actual host, browser, driver, adapter, permission and operator action. Selection grants no radio identity or command approval. |
| Open and enter a configuration session | M3–M5 describe user tools and accessories. Hold. | Source the electrical and serial parameters, line states, session entry, bounds, normal exit and failure behavior for the exact variant. |
| Identify model and revision | M1, M4 and R1 supply manual context. Hold. | A permitted, non-mutating identification method, structured reply, expected fields, ambiguity handling and evidence distinguishing unsupported models, firmware and variants. |
| Read configuration | M3 and R1 establish a reference path only. Hold. | Document request and reply framing, allowed regions, lengths, ordering, acknowledgements, integrity, timing, error handling, termination and persistent side effects. |
| Decode and validate | P1, M1, M2 and M4 give semantic hints only. Hold. | Source the exact image envelope, record and zone layout, empty markers, text, tones, scan flags, disabled transmit representation, settings, version checks and protected boundaries. |
| Save and reopen a native backup | [Device-image format](device-image-format.md) provides an internal container. Hold for this target. | Demonstrate complete, validated, target-bound acquisition, independent repeat reads and byte-exact local reopening. Exclude unsupported regions from access. Do not label a partial read a recoverable image. |
| Abort, exit and disconnect | Existing simulator exercises failure handling. Hold for hardware. | Source safe termination, timeout limits, cleanup and effects of incomplete replies. Verify no persistent change separately on the exact approved setup. |
| Program, restore, live control, firmware and service operations | Outside A/B. Disabled. | Separate approval and evidence for each use. Neither simulator success nor a successful future read authorizes writes. |

## Reuse and next decisions

- **Vendor material.** Use M1–M6 as attributed links and factual research
  only. No CPS or firmware was downloaded, executed or analyzed. Do not
  reuse vendor code, manual content or assets. Review any separate software
  terms and proposed uses before further work. This record gives no legal
  clearance.
- **Other implementations.** No CHIRP implementation, constants, mappings,
  fixtures or packet examples were adopted. Public search exposed excerpts,
  so this is not a claim of unexposed independent development. Any proposed
  upstream reuse needs exact revision, per-file terms, attribution and a
  disposition for the project's license and delivery model. Existing
  [H1–H3 decisions](licensing-decisions.md#open-chirp-decisions) remain open.
- **Internal work.** A later architecture review may address identity
  evidence, lifecycle, denial behavior and synthetic tests using invented
  data. Do not register this model, claim experimental support, send device
  traffic or port the RL-SIM-01 layout on this evidence.
- **Future evidence intake.** For each operation, record source owner,
  locator and revision, dates, affected variant, exact fact or method,
  permitted use, attribution, restrictions, reviewer, test reference and
  decision. Track private evaluation, public repository and source archives,
  browser delivery, packaged binaries and hosted use separately. Leave a
  decision open when a right or technical prerequisite is unclear.

### Questions for BTECH

Draft for owner review. No inquiry has been sent. The published
[support channel](https://baofengtech.com/support/) is a possible contact.

1. Is there a developer specification for identifying and reading configuration
   from a US BF-F8HP PRO under V0.53? Which revision covers NRF and which
   covers NRFB? How can a client reliably distinguish them?
2. Which cable interfaces and session parameters are supported? Which
   identification, read, cancellation and exit operations are documented
   to leave persistent configuration unchanged?
3. What constitutes a complete configuration backup? Which regions are
   excluded, protected or volatile, and what validates a complete response?
4. May an independent browser application implement those operations and
   publish its own driver and synthetic tests? What terms, distribution
   limits, attribution and restrictions on documentation or examples apply?

**B1–B3 disposition:** research ready for review. The driver reviewer needs
an authorized technical source for each held operation. The owner must
approve the exact scope before hardware work. No source or hardware gate
is closed by this document.
