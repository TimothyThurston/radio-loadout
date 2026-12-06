# Standalone analog V1 release checklist

V1 acceptance follows the [product roadmap](../ROADMAP.md#v1-standalone-analog-programming).
**BF-F8HP PRO V0.53 is Documented. Hardware verification is pending.** The
documented profile does not select the first supported radio or establish
native programming support. [Profile evidence](radio-profiles.md#bf-f8hp-pro-v053-pilot-revision-1)

Keep each gate unchecked until its evidence is recorded against the release
candidate. Hardware verification applies only to the exact tested scope.

## First supported radio

Use the [driver development standards](driver-development.md) to record
target scope, write safeguards, and automated and bench evidence.

- [ ] Record protocol provenance, including the source or method for each
  supported operation and permission to use any necessary material.
- [ ] Publish the exact model and firmware and the supported browser, cable,
  and operating system scope. Verify target identity before writes and define
  what happens for unknown or unsupported combinations.
- [ ] Demonstrate read-only communication on a physical radio before enabling
  writes. Verify reads leave the device unchanged.
- [ ] Save the original device image before editing or writing. Test recovery
  using that image and document the restore procedure and failure handling.
- [ ] Edit analog channels and supported global settings in the browser.
  Review and validate the proposed changes against the original device image.
- [ ] Review and test a model- and firmware-specific Everyday preset. Preview
  its proposed changes and allow individual adjustments before applying it.
- [ ] Preserve unsupported fields and block writes to protected calibration,
  service, and password regions. Test those safeguards.
- [ ] Require explicit write confirmation after showing the target and the
  proposed changes.
- [ ] On the physical radio, write a reviewed change, read it back, and verify
  the channel and supported settings changes. Restore the original image and
  verify the recovery by readback. Complete the supported workflow without
  CHIRP or manufacturer CPS.

## Release and compatibility evidence

- [ ] Pass required CI on the release candidate, including application,
  browser, packaging, and staging checks. Record the candidate and results.
- [ ] Verify hosted deployment and privacy controls for the intended operator
  and audience. Test rollback for the exact candidate and document the
  deployment and rollback procedures. [Staging requirements](staging.md)
- [ ] Record the disposition of open licensing and provenance questions for
  the planned browser, hosted, and distribution scope. Preserve unresolved
  evidence and separate publication decisions.
  [Licensing and provenance decisions](licensing-decisions.md) ·
  [Earlier hosted scope and findings](v1-release-disposition.md) ·
  [CHIRP provenance](chirp-provenance.md)
- [ ] Link every public compatibility claim to reproducible evidence for the
  exact supported scope. Keep document-based review, CSV interoperability,
  and hardware verification distinct. Limit optional CHIRP workflow claims to
  the cases supported by the [CHIRP verification record](chirp-verification.md).

## Public discovery approval

Regional ZIP discovery has its own approval, separate from standalone V1
programming acceptance.

- [ ] Record sourcing permission for independently sourced regional records
  and confirm the required public attribution.
- [ ] Verify the records, record the sources and verification dates, and
  define how freshness, corrections, and stale records will be handled.
- [ ] Pass production testing for the approved source and region, then record
  approval before enabling public access.

## Release operations

Before tagging or publishing, record the intended version, the exact candidate
commit SHA, the CI runs and hardware evidence applicable to each release claim,
the artifacts and delivery scope, and explicit owner approval for that
publication. Keep compatibility claims within the scope of the evidence.
Record which notices and source bundles apply to the artifacts being conveyed.
[Licensing and delivery decisions](licensing-decisions.md#separate-approval-boundaries) ·
[Source-bundle delivery](source-bundles.md#before-future-release-delivery)

The owner still needs to approve privacy and support arrangements for the
intended host, including the private security intake route. Use the existing
deployment and rollback plans for any separately approved hosted rollout.
[Deployment prerequisites](staging.md#hostingingress-controls-still-required) ·
[Rollback plan](staging.md#rollout-persistence-and-rollback) ·
[Support](../SUPPORT.md) · [Security reporting](../SECURITY.md)
