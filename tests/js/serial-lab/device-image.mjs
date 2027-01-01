import { copyBytes, encodeBackup, format, imageMetadata, readBackup, version } from "./device-image-backup.mjs";
import { compareImages } from "./device-image-diff.mjs";
import { sameBytes, validateImage } from "./configuration-decoder.mjs";
import { encodingError } from "./configuration-encoder.mjs";
import { currentSimulationRead, isCurrentRead } from "./controller.mjs";

// Only workspaces created here can supply captured, revision-bound evidence.
const sources = new WeakMap();
export const programmingSource = (workspace, controller) => sources.get(workspace)?.(controller);

/**
 * @typedef {ReturnType<typeof import("./driver.mjs").createDriverRegistry>} Registry
 * @typedef {import("./device-image-backup.mjs").ImageMetadata} Metadata
 * @typedef {{metadata: Metadata, bytes: Uint8Array, originalDigest: string,
 *   source: "capture"|"import", role: "original"|"working"}} Snapshot
 * @typedef {{metadata: Metadata, originalDigest: string, source: string, changed: number}} Summary
 * @typedef {(review: {action: string, revision: number, original: Summary,
 *   candidate: Summary|null, approve: () => symbol|undefined}) => unknown} Confirm
 * Return review.approve() (or a promise for it) to accept this review only.
 */

function imageDriver(registry, id) {
    const driver = registry.get(id);
    if (!driver.image) throw new Error("Driver lacks configuration image support.");
    return driver;
}

function captureMetadata(driver, identity, length) {
    const { manufacturer, model, firmware, revision, region, type } = identity;
    return imageMetadata({
        format, version, driver: driver.metadata.id, interfaceVersion: driver.metadata.interfaceVersion,
        manufacturer, model, firmware, revision,
        ...(region === undefined ? {} : { region }), ...(type === undefined ? {} : { type }),
        imageVersion: driver.image.version, length, capturedAt: new Date().toISOString(), algorithm: "SHA-256",
    });
}

/**
 * @param {Registry} registry Local definitions only. No device access outside capture().
 * One private original and one working buffer. Only the current owner can commit.
 * Retired operations resolve to undefined.
 */
export function createImageWorkspace(registry) {
    let saved = null;
    let pending = null;
    let revision = 0;
    const workspace = Symbol("image workspace");
    let decoding = null;
    let preview = null;
    let encodingSource = null;
    let encoding = null;
    let generation = 0;

    function clearPreview() {
        decoding = null;
        preview = null;
    }

    function owns(owner) {
        return pending === owner && owner.revision === revision;
    }

    function cancelPending() {
        const previous = pending;
        pending = null;
        previous?.capture?.abort();
    }

    async function run(action, work, commit, finalReview) {
        const mutation = ["capture", "import", "working", "reset", "clear", "apply"].includes(action);
        if (pending && action !== "reset" && action !== "clear" &&
            !(mutation && action !== "apply" && pending.reviewing) &&
            !(action === "import" && pending.action === "import")) {
            throw new Error("Image operation in progress.");
        }
        if (mutation) generation++;
        const previous = pending;
        const owner = { action, revision, capture: action === "capture" ? new AbortController() : null };
        pending = owner;
        previous?.capture?.abort();
        try {
            if (!owns(owner)) return;
            const result = await work(owner);
            if (!owns(owner) || result === undefined) return;
            if (result === false) return false;
            if (finalReview) {
                // A replacement can still supersede an approved edit during this
                // synchronous review. The single-use approval is already spent.
                owner.reviewing = true;
                try {
                    finalReview();
                } finally {
                    owner.reviewing = false;
                }
                if (!owns(owner)) return;
            }
            // No await or caller callback between the ownership check and commit.
            const value = commit ? commit(result) : result;
            if (mutation) {
                revision++;
                clearPreview();
                encoding = null;
                encodingSource = saved && Object.freeze({ workspace, revision, ...summary() });
            }
            return value;
        } catch (error) {
            if (pending === owner) throw error;
        } finally {
            if (pending === owner) pending = null;
        }
    }

    function summary() {
        if (!saved) return null;
        const { metadata, originalDigest, source, changed } = saved;
        return Object.freeze({ metadata, originalDigest, source, changed });
    }

    function requireDecision(confirm) {
        if (saved && typeof confirm !== "function") throw new Error("Confirm replacement or clearing first.");
    }

    /** @param {Confirm} confirm */
    async function review(owner, confirm, candidate = null, connected = () => true) {
        if (!owns(owner) || !connected()) return false;
        if (!saved) return true;
        requireDecision(confirm);
        const token = Symbol();
        let issued = false;
        owner.reviewing = true;
        const decision = Object.freeze({
            action: owner.action, revision, original: summary(),
            candidate: owner.action === "apply" ? candidate : candidate && Object.freeze({ metadata: candidate.metadata,
                originalDigest: candidate.digest, source: candidate.source, changed: 0 }),
            approve() {
                if (issued || !owner.reviewing || !owns(owner) || !connected()) return;
                issued = true;
                return token;
            },
        });
        try {
            const answer = await confirm(decision);
            return answer === token && owns(owner) && connected();
        } finally {
            owner.reviewing = false;
        }
    }

    function preserve({ metadata, bytes, digest, source, capture }) {
        saved = { metadata, original: bytes, working: bytes.slice(), originalDigest: digest, source, changed: 0,
            capture, edits: capture ? [] : null };
        return true;
    }

    function current() {
        if (!saved) throw new Error("No preserved image.");
        return saved;
    }

    async function verifiedFile() {
        const { metadata, original, originalDigest } = current();
        const { file, digest } = await encodeBackup(metadata, original);
        if (digest !== originalDigest) throw new Error("Preserved image SHA-256 mismatch.");
        return file;
    }

    /** @returns {Snapshot} Never return either stored view. */
    function snapshot(role) {
        const { metadata, originalDigest, source } = current();
        return { role, metadata, originalDigest, source, bytes: saved[role].slice() };
    }

    function difference(bytes) {
        const { original, metadata } = current();
        return compareImages({ metadata, bytes: original }, { metadata, bytes });
    }

    function commitWorking(bytes, changes) {
        const diff = difference(bytes);
        // A raw replacement breaks provenance until reset or fresh capture.
        if (!changes) saved.edits = null;
        else if (!sameBytes(saved.working, bytes)) saved.edits?.push(changes);
        saved.working = bytes;
        saved.changed = diff.changed;
        return diff;
    }

    function discardEncoding() {
        generation++;
        encoding = null;
        if (pending?.action === "apply") cancelPending();
    }

    // A source object belongs to one revision of one workspace. No preview
    // or caller-supplied image can stand in for the private working bytes.
    async function prepareEncoding(source, changes, { validate } = {}) {
        if (!source || source !== encodingSource) throw encodingError("stale-source", "Reload the working copy.");
        if (validate !== undefined && typeof validate !== "function") throw new TypeError("Expected a draft validator.");
        const driver = imageDriver(registry, saved.metadata.driver);
        if (!driver.image.encode) throw encodingError("unsupported-encoder", "Offline encoding is unavailable.");
        discardEncoding();
        // Bind any editor check at preparation. Applying this review cannot
        // replace or omit it, even through a different caller.
        const owner = { before: saved.working.slice(), validate };
        encoding = owner;
        try {
            const result = await driver.image.encode({ metadata: saved.metadata, bytes: owner.before }, changes);
            if (encoding !== owner) return;
            await verifiedFile();
            if (encoding !== owner) return;
            const { bytes, decoded, changed, changes: requested } = result;
            owner.bytes = bytes;
            owner.review = Object.freeze({ source, changes: requested, changed, decoded });
            return owner.review;
        } catch (error) {
            if (encoding !== owner) return;
            encoding = null;
            throw error;
        }
    }

    async function applyEncoding(candidate, { confirm } = {}) {
        const transaction = encoding;
        if (!candidate || candidate !== transaction?.review || pending?.action === "apply") {
            throw encodingError("stale-candidate", "Prepare a new candidate.");
        }
        const currentCandidate = () => encoding === transaction && encodingSource === candidate.source;
        const { validate } = transaction;
        function finalReview() {
            if (!currentCandidate()) throw encodingError("stale-candidate", "Prepare a new candidate.");
            try {
                const result = validate();
                if (result !== true) {
                    // Observe invalid asynchronous results only to consume rejections.
                    // No settled value can grant permission.
                    Promise.resolve(result).catch(() => {});
                    throw encodingError("stale-candidate", "Draft changed. Prepare a new candidate.");
                }
            } catch (error) {
                if (encoding === transaction) encoding = null;
                throw error;
            }
        }
        return run("apply", async (owner) => {
            await verifiedFile();
            if (!owns(owner) || !currentCandidate()) return;
            return review(owner, confirm, candidate, currentCandidate);
        }, () => {
            if (!currentCandidate() || !sameBytes(transaction.before, saved.working)) {
                throw encodingError("stale-candidate", "Working image changed.");
            }
            return commitWorking(transaction.bytes, candidate.changes);
        }, validate && finalReview);
    }

    // Independent from capture and file operations. Only the latest request
    // on the same revision can publish, including when identical bytes return.
    /** @param {"original"|"working"} role @returns {Promise<import("./configuration-decoder.mjs").Preview|undefined>} */
    async function decode(role) {
        clearPreview();
        if (role !== "original" && role !== "working") throw new RangeError("Unknown image role.");
        const { metadata, originalDigest, source, original, working } = current();
        const driver = registry.get(metadata.driver);
        if (!driver.image?.decode) {
            throw Object.assign(new Error("Driver lacks offline decoding."), { code: "unsupported-decoder" });
        }
        const owner = Symbol();
        decoding = owner;
        const before = { original: original.slice(), working: working.slice() };
        function finish(cause) {
            decoding = null;
            if (!sameBytes(before.original, original) || !sameBytes(before.working, working)) {
                throw new Error("Image changed during decoding.", { cause });
            }
        }
        let data;
        try {
            await verifiedFile();
            if (decoding !== owner) return;
            data = await driver.image.decode({ metadata, bytes: before[role] });
        } catch (error) {
            if (decoding !== owner) return;
            finish(error);
            throw error;
        }
        if (decoding !== owner) return;
        finish();
        preview = Object.freeze({ ...data, workspace, revision, role, source, metadata, originalDigest,
            status: "decoded" });
        return preview;
    }

    const api = Object.freeze({
        get pending() { return pending?.action ?? null; },
        get revision() { return revision; },
        get status() { return summary(); },
        get canDecode() { return Boolean(saved && registry.get(saved.metadata.driver).image?.decode); },
        get preview() { return preview; },
        get canEncode() { return Boolean(saved && registry.get(saved.metadata.driver).image?.encode); },
        get encodingSource() { return encodingSource; },
        get candidate() { return encoding?.review ?? null; },
        prepareEncoding,
        applyEncoding,
        discardEncoding,
        decode,
        clearPreview,

        capture(controller, id, { confirm, fault } = {}) {
            return run("capture", async (owner) => {
                requireDecision(confirm);
                const driver = imageDriver(registry, id);
                let candidate;
                let verified;
                let declined = false;
                let decisionFailure;
                async function prepare(identity, bytes, connected, read) {
                    verified = identity;
                    const metadata = captureMetadata(driver, identity, bytes.length);
                    await validateImage(driver, metadata, bytes);
                    if (!owns(owner) || !connected()) return false;
                    const { digest } = await encodeBackup(metadata, bytes);
                    candidate = { metadata, bytes, digest, source: "capture", driver, read };
                    try {
                        declined = !await review(owner, confirm, candidate, connected);
                        return !declined;
                    } catch (error) {
                        // A failed prompt is a local error, not a failed device exchange.
                        decisionFailure = error;
                        return false;
                    }
                }
                const result = await driver.execute(controller, "readConfiguration", fault, {
                    signal: owner.capture.signal, prepare,
                });
                if (decisionFailure) throw decisionFailure;
                if (declined) return false;
                if (!result) throw new Error("Capture interrupted or connection unavailable.");
                return { verified, candidate };
            }, ({ verified, candidate }) => {
                // A completion observer may have already finished a second read.
                // Compare the original record, never adopt the latest one.
                const { read, driver } = candidate;
                const state = controller.snapshot();
                if (state.state !== "Open" || state.exchanging || state.verifiedIdentity !== verified ||
                    !isCurrentRead(controller, read) || read.identity !== verified) {
                    throw new Error("Capture retired.");
                }
                const capture = read.simulated ? { read, driver } : null;
                return preserve({ ...candidate, capture });
            });
        },

        cancelPending,

        importFile(file, { confirm } = {}) {
            return run("import", async (owner) => {
                requireDecision(confirm);
                const backup = await readBackup(file);
                if (!owns(owner)) return;
                await validateImage(imageDriver(registry, backup.metadata.driver), backup.metadata, backup.bytes);
                const candidate = { ...backup, source: "import" };
                return await review(owner, confirm, candidate) && candidate;
            }, preserve);
        },

        exportBackup() { return run("export", verifiedFile); },
        original() { return run("original", verifiedFile, () => snapshot("original")); },
        working() { return snapshot("working"); },
        compare() { return run("compare", verifiedFile, () => difference(saved.working)); },

        /** @param {Snapshot} image Internal test/codec boundary. No byte editing in the UI. */
        replaceWorking(image) {
            return run("working", async (owner) => {
                const baseline = current();
                const { role, source, originalDigest, metadata: input, bytes: payload } = image;
                const metadata = imageMetadata(input);
                if (role !== "working" || source !== baseline.source || originalDigest !== baseline.originalDigest ||
                    JSON.stringify(metadata) !== JSON.stringify(baseline.metadata)) {
                    throw new Error("Working image belongs to another original.");
                }
                const bytes = copyBytes(payload);
                await validateImage(imageDriver(registry, metadata.driver), metadata, bytes);
                if (!owns(owner)) return;
                await verifiedFile();
                return bytes;
            }, commitWorking);
        },

        reset({ confirm } = {}) {
            return run("reset", async (owner) => {
                await verifiedFile();
                if (!owns(owner)) return;
                return !saved.changed || review(owner, confirm);
            }, () => {
                saved.working = saved.original.slice();
                saved.changed = 0;
                saved.edits = saved.capture ? [] : null;
                return true;
            });
        },

        clear({ confirm } = {}) {
            requireDecision(confirm);
            if (!saved) {
                cancelPending();
                return true;
            }
            return run("clear", (owner) => review(owner, confirm), () => {
                saved = null;
                return true;
            });
        },
    });

    sources.set(api, (controller) => {
        const read = currentSimulationRead(controller);
        if (!read || saved?.capture?.read !== read) return;
        const start = generation;
        const source = encodingSource;
        const current = () => !pending && !encoding && generation === start && encodingSource === source &&
            currentSimulationRead(controller) === read;
        return {
            current, source, registry, identity: read.identity, driver: saved.capture.driver,
            edits: saved.edits && Object.freeze(saved.edits.slice()),
            original: saved.original.slice(), working: saved.working.slice(),
        };
    });
    return api;
}
