# Direct dependency license inventory

This inventory records direct dependencies and review scope. The artifact-based
review provides the evidence for individual components and delivery boundaries.
[Dependency review](dependency-license-review.md)

## Verified checks and remaining scope

The 2026-11-04 actual-image collection succeeded for the recorded image.
[Supplemental notice bundle 1](../src/radio_loadout/third_party_notices/v1/README.md)
preserves selected libuv/ICU/PyO3/URL-path notices in project distributions and
the container build. CI #11 passed its installed-byte check for its exact
image at `ec248268cf25d031b1042f7e7c42b1d2f2bdc9da`.
[Actual-image and CI #11 evidence](native-component-notices.md#ci-11-gate-verified--2026-11-05)

CI #13 passed the supplemental-notice and installed certifi-wrapper checks
for its exact image at `0b5261390accc2f6efd5d316f2b3b2e605aa051a`. The
focused record identifies the two certifi versions and pinned sources.
Release-attached source bundles are the selected delivery method. Historical
Mozilla inputs, source completeness, and maintained recipient access remain
open. These scoped checks establish no broader clearance.
[CI #13 wrapper evidence](certifi-source-review.md#ci-13-installed-wrapper-gate-verified--2026-11-05) ·
[Recipient guide](certifi-source-access.md) ·
[Source-delivery decision](source-bundles.md#selected-delivery-and-maintenance-policy--2026-11-05)

## Direct-dependency snapshot — 2026-11-01

The versions below were recorded from manifests, lock files, or local
observations on 2026-11-01. License summaries are qualified by the later
artifact review where applicable.

| Direct dependency/tool | Recorded version | License summary | Scope/source |
| --- | --- | --- | --- |
| FastAPI (`standard` extra) | 0.162.0 in runtime lock | MIT | Runtime; [upstream license](https://github.com/fastapi/fastapi/blob/master/LICENSE), [release metadata](https://pypi.org/pypi/fastapi/0.162.0/json) |
| build | 1.6.1 | MIT | Development/image build; [metadata](https://pypi.org/pypi/build/1.6.1/json) |
| setuptools | 84.2.1 in build lock | MIT parent. Inspected wheel includes vendored LGPL-3.0 autocommand, MPL-2.0 validate-pyproject material, and BSD-3-Clause fastjsonschema code. | Build backend (`>=77` in project). [Inspected bundled components](dependency-license-review.md#setuptools-bundled-build-components) |
| pytest | 9.1.1 inspected locally | MIT | Development, unpinned in project; [metadata](https://pypi.org/pypi/pytest/9.1.1/json) |
| Ruff | 0.16.8 inspected locally | MIT parent. Native Rust dependencies were only partially inventoried. | Development, unpinned in project. [Local artifact observations](dependency-license-review.md#observed-python-testbootstrap-tools-not-a-lock) |
| `@playwright/test` | 1.64.1 | Apache-2.0. The tarball contains LICENSE and NOTICE. Playwright and Playwright Core have additional bundle notices. | Browser tests. [Inspected npm tarballs](dependency-license-review.md#locked-npm-development-dependencies) |
| `@axe-core/playwright` | 4.14.0 | MPL-2.0. The separate axe-core package also supplies third-party notices. | Accessibility tests. [Inspected npm tarballs](dependency-license-review.md#locked-npm-development-dependencies) |
| uv | 0.13.6 | MIT OR Apache-2.0 parent. Native dependencies were only partially inventoried. | Optional lock-generation tool excluded from the runtime image. [Local artifact observations](dependency-license-review.md#observed-python-testbootstrap-tools-not-a-lock) |

The Python base image includes CPython (PSF licensing and bundled notices) and
Debian packages with multiple licenses. Browser downloads and Node/npm have
their own licenses. These are separate from the direct Python/npm dependency
table and must be included in a full distribution inventory. The later
artifact review identifies BSD-3-Clause in the python-dotenv 1.2.4 wheel and
CC0-1.0 in the notify 8.0.0 crate associated with watchfiles. The crate's license
evidence leaves the selected compiled-component review open.
[Python wheel inventory](dependency-license-review.md#locked-python-runtime-and-build-wheels) ·
[Rust component evidence](dependency-license-review.md#selected-rust-components-direct-artifact-evidence)

Items still needing review:

- Radio Loadout's original material is source-available under PolyForm Strict
  License 1.0.0; see [LICENSE](../LICENSE) and [COPYRIGHT](../COPYRIGHT).
  Third-party components are excluded from that license and copyright claim.
  Their licenses and notices remain applicable. Strict does not authorize
  modification or redistribution of the project's original material; additional
  permissions require a separate agreement with Timothy Thurston.
- Use the artifact inventory of 59 locked runtime distributions for the
  reviewed `fastapi[standard]` environment, including CLI and telemetry
  dependencies. Assess applicable obligations for the exact candidate and
  selected native components. The production API docs and OAuth redirect
  were disabled in the recorded follow-up. The installed dependency and
  any future browser delivery still need review within their own scopes.
  [Runtime artifact inventory](dependency-license-review.md#locked-python-runtime-and-build-wheels) ·
  [Production API-doc follow-up](dependency-license-review.md#production-api-documentation-follow-up--2026-11-04)
- Retain and review copyright/license/NOTICE files when distributing an image.
  MIT and Apache identifiers do not remove notice obligations. Review Apache
  notices and any modifications/distribution involving the MPL-2.0 accessibility
  package; the test package is not part of the runtime image.
- Review CPython, Debian, pip/bootstrap packages, native wheel contents and any
  browser binaries shipped separately. The supplied actual-image inventory now
  records installed packages/notices; obligation review and recipient source
  arrangements remain open. The local Docker limitation in the earlier review
  describes that review environment. The recorded image checks remain valid
  for their exact images. [Open environment findings](v1-release-disposition.md#open-component-findings-primarily-affecting-conveyed-environments)
- Recheck the inventory when changing locks or tools. Python dev dependencies
  are not fully locked by `pyproject.toml`; observed local versions are not a
  promise about every future install. Runtime/build locks pin the container's
  dependency inputs but are not a legal or vulnerability audit.

This inventory grants no third-party rights and is not completed legal clearance.

## Atlas propagation component

The optional Atlas development page includes a WebAssembly adaptation of
[NTIA ITM](https://github.com/NTIA/itm/tree/62168e686e8af4a234cf3f8067d80b543a5d52ef).
Its [NTIA release and change notice](../src/radio_loadout/web/atlas/ATTRIBUTION.md#longleyrice-propagation)
ships with the module and also applies to the five upstream test cases.
The [build instructions](atlas.md#verify-or-rebuild-itm) use Zig 0.13.0.
The module uses six browser math functions and no linked C++ standard library.
