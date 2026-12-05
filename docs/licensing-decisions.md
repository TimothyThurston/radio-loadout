# Licensing and provenance decisions

This record summarizes decision status and next evidence for the
[release checklist](release-checklist.md#release-and-compatibility-evidence).
The [earlier disposition](v1-release-disposition.md) and its source records
retain the findings. Open actions below are proposals for review. Existing
holds and approval boundaries still apply.

## Recorded decisions and verified checks

- Original project material remains under [PolyForm Strict 1.0.0](../LICENSE)
  with the existing [copyright and scope notice](../COPYRIGHT). The
  [approved authorship wording](../README.md#author) and the separate
  [historical author statement](chirp-provenance.md#author-reported-statement--2026-11-04)
  are preserved. Third-party terms and notices continue to apply.
- On 2026-11-05 the owner selected release-attached source bundles and the
  accompanying maintenance process. Public recipient access, publication,
  and source completeness remain unestablished.
  [Selected source-delivery policy](source-bundles.md#selected-delivery-and-maintenance-policy--2026-11-05)
- The 15-file supplemental notice check passed in CI #11 for Linux amd64 image
  `sha256:9d6dff64087d059146f63083c91fdb596f0432c2b5b914eaccebc44713e79aae`.
  [Exact image and notice evidence](native-component-notices.md#ci-11-gate-verified--2026-11-05)
- CI #13 passed that supplemental notice check and matched 16 distinct
  installed certifi wrapper and typing files at four locations to pinned
  sources for Linux amd64 image
  `sha256:48877ffaa3cab97ebb3ef0f7ec93a2380962100387e7c8c29c2fc4058bc7006f`.
  These checks remain complete for their tested images. Broader component and
  source-access reviews remain open.
  [Exact image and wrapper evidence](certifi-source-review.md#ci-13-installed-wrapper-gate-verified--2026-11-05)
- **2026-12-05 (America/Chicago).** Owner approved targeted review of the
  browser-delivered tone and tuning tables and the server-side CHIRP tone
  conversion. Both release decisions remain open.
  [Browser table evidence](chirp-provenance.md#c2-literal-tone-and-tuning-tables-exact-selection-source-unknown) ·
  [Export tone evidence](chirp-provenance.md#c3-export-tone-classification-and-defaults-structural-comparison) ·
  [Import tone evidence](chirp-provenance.md#c4-import-tone-decoding-documented-behavioral-alignment)

## Open CHIRP decisions

The existing comparisons leave historical inputs and permissions unresolved.
They establish neither copying nor independent authorship or legal clearance.
For each affected component, the owner can record reasoned retention after
targeted review, obtain applicable permission, or approve a scoped replacement
where the review justifies it. A replacement proposal carries no conclusion
about prior provenance.
[Existing proposals](v1-release-disposition.md#bounded-alternatives-if-targeted-review-requires-implementation-work)

| Material and evidence | Unknown and affected delivery | Reviewer, next action, and evidence needed |
| --- | --- | --- |
| **H1. Browser-delivered tone and tuning tables.** [CHIRP comparison C2](chirp-provenance.md#c2-literal-tone-and-tuning-tables-exact-selection-source-unknown) | The historical table-selection basis, assistant inputs, and applicable permissions remain unknown. Relevant to owner-only staging, public browser delivery, and project archives carrying those assets. | **Timothy Thurston, with a targeted reviewer if needed.** Review the exact table selection and proposed retention rationale. Record available historical evidence and remaining unknowns, a prospective selection basis, and a dated decision for the intended audience or artifact. |
| **H2. Server-side import/export tone conversion.** [Export C3](chirp-provenance.md#c3-export-tone-classification-and-defaults-structural-comparison) · [Import C4](chirp-provenance.md#c4-import-tone-decoding-documented-behavioral-alignment) | The origin of the tone-case structure and defaults, and relevant assistant inputs, remain incomplete. Hosted review covers server code that produces user results. Conveyed wheels, source archives, and runtime images carry the implementation. | **Timothy Thurston and a targeted reviewer.** Compare the original exporter, matched-tone patch, and pinned comparator for identifiable expressive adaptation. Record a component-specific finding and owner disposition, with applicable permission or a bounded replacement plan if warranted. |
| **H3. Legacy CHIRP tests and fixtures.** [Fixture and test disposition](v1-release-disposition.md#fixtures-and-tests-separate-from-deployed-implementation) | Construction of original rows, expected results, and assistant inputs remains incompletely recorded. These materials ship in the source archive and may be shared with build/test environments. Ordinary hosted responses and the runtime wheel exclude the test files. | **Timothy Thurston and the archive reviewer.** Record available origin evidence and the limits of the historical comparison. Close the artifact decision with dated approval for the exact fixture set and a sourced record of expected behavior for any new cases. Leave unavailable history explicit. |

### Windows CHIRP interoperability

The maintainer should run the remaining synthetic cases for the exact Windows
and CHIRP builds, with the radio disconnected. Record case and direction,
tool and project versions, and observed semantic results. The owner can use
those records to approve a scoped interoperability claim, or explicitly
approve a narrower preview claim. The pending matrix supplies interoperability
evidence only. [Windows verification matrix](chirp-verification.md#case-matrix)

## Separate approval boundaries

Use the exact candidate, delivery channel, operator, and audience when
recording approval. Ordinary hosted delivery sends browser assets and user
outputs. Including a runtime or developer environment changes what is
conveyed.
[Earlier release decisions](v1-release-disposition.md#separate-release-decisions) ·
[Dependency review by delivery method](dependency-license-review.md#readiness-by-delivery-method)

| Proposed delivery | Current status and what would close the decision |
| --- | --- |
| **Owner-only staging** | **Conditional and unapproved.** The owner and hosting maintainer should identify the candidate, operator, and restricted audience, then record H1/H2 disposition for that audience and verify H5–H7. Keep the Windows matrix explicitly pending if it is a staging objective. Closing evidence is recorded owner approval and target checks for private access, ingress/privacy controls, and rollback. [Owner-only runbook](staging.md#owner-only-droplet-runbook--plan-only-2026-11-12) |
| **Public hosted service** | **Existing hold remains.** The owner and release maintainer should identify the public candidate and its browser payload and resolve the applicable CHIRP, production, and advertised-workflow gates. Closing evidence includes the owner’s disposition, exact target and deployment verification, scoped public claims, and a record of any operator handoff. Assess server-component source and notice work against what is actually conveyed. [Hosted findings H1–H7](v1-release-disposition.md#open-findings-affecting-hosted-staging-or-public-launch) |
| **Project-only wheel or source archive** | **Separate approval required.** The owner and packaging reviewer should inventory each proposed artifact and bind H1–H3 to the files it contains, including source-only tests and fixtures. Require the exact artifact audit, preserved notices, and a recorded permission and publication decision. Dependency binaries in a wheelhouse or offline installer expand the review scope. [Artifact boundary](dependency-license-review.md#readiness-by-delivery-method) |
| **Runtime image or operator handoff** | **Runtime conveyance remains on hold.** The owner and dependency reviewer should identify the exact image and recipient or provider transfer. Obtain build-specific native component and notice evidence, the exact OS/Python and bootstrap inventory and applicable sources, and certifi preferred-source and maintained-access evidence. Apply D1–D8 to the candidate, including applicable embedded API-doc notices. Close with a candidate-bound inventory, reviewed notices and source selection, recipient retrieval evidence, and owner approval. Historical image passes retain their exact scope. [Open environment findings D1–D8](v1-release-disposition.md#open-component-findings-primarily-affecting-conveyed-environments) |
| **Build/test environment or exported reports** | **Separate review and approval required.** The build/test maintainer should inventory the exact proposed export, including embedded tooling, browser binaries and media components, and report assets under D9. Closing evidence is the selected environment manifest, applicable notices and sources, and a recorded owner decision for that export. [Build and test evidence](dependency-license-review.md#build-and-test-scope) |

The **project owner and source-bundle maintainer** should review source
selection for a separately proposed release before approving an attachment.
Record the exact release, preserved archives and checksums, known source gaps
including historical Mozilla inputs, maintenance responsibility, and tested
retrieval from the intended recipient’s perspective. Publishing the scoped
certifi evidence ZIP itself also requires a separate owner decision.
[Source-delivery maintenance](source-bundles.md#selected-delivery-and-maintenance-policy--2026-11-05)

## Evidence for new material

Before incorporating a new driver reference, manufacturer document, or
repeater record, the submitting maintainer should record the source locator
and exact version or capture date, the permission or applicable terms, the
allowed uses and delivery boundaries, required attribution, and verification
method, date, and reviewer. The reviewer should require the evidence below
before accepting the material for its proposed use.

| Material | First review and evidence needed |
| --- | --- |
| Driver or protocol reference | **Driver reviewer.** Identify the exact version and relevant section or operation. Record how the reference informed the implementation and the evidence for permitted use. Track observed protocol and hardware verification separately. |
| Manufacturer material | **Profile reviewer.** Identify the manual or other material, revision, region, and model/firmware scope. Record which values were checked and distinguish documenting facts from reusing supplied text, images, or code. Keep the allowed use and attribution with the source record. |
| Repeater records | **Directory maintainer.** Identify the independently sourced record, regional scope, permissions and attribution for local and proposed public use, and the verification date and freshness process. Public exposure still requires approval under the [discovery gate](release-checklist.md#public-discovery-approval). [Repeater intake guide](repeater-directory.md#maintainer-workflow) |

## Owner questions

| Open question | Next action and evidence needed |
| --- | --- |
| Contributor permissions | **Timothy Thurston.** Decide how to record permission for a specific contribution and whether broader contributor terms warrant later review. Close an individual permission decision with the recorded arrangement covering the proposed work and its use and licensing. Follow the [existing contribution process](../CONTRIBUTING.md). |
| Optional Ko-fi support | **Timothy Thurston.** Decide whether to offer optional support at launch. If pursued, review the proposed account/operator, terms, privacy, and any licensing implications, then record the approved scope before activation. Keep payment outside the supported workflow and V1 gates. [Launch plan](../ROADMAP.md#launch-support) |
