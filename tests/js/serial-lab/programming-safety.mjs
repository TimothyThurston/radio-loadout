// Test-only review and authorization. Dry runs and simulator transactions
// have separate intents and consumers. Neither accepts a dispatch callback.
import { currentSimulationRead } from "./controller.mjs";
import { programmingSource } from "./device-image.mjs";
import { decodeBackup, encodeBackup } from "./device-image-backup.mjs";
import { sameBytes } from "./configuration-decoder.mjs";
import { labDriver, labRegistry } from "./lab-drivers.mjs";

const active = new WeakMap();
const boundary = Object.freeze({ simulationOnly: true, io: false, programmed: false,
    automaticRetry: false, automaticRecovery: false });

function fail(phase, code) {
    throw Object.assign(new Error("Programming preflight stopped."), {
        name: "ProgrammingSafetyError", phase, code, ...boundary,
    });
}

// Pin the policy independently of future expansions of the registry and encoder.
const target = Object.freeze({
    manufacturer: "Radio Loadout Simulation", model: "RL-SIM-01", type: "Virtual analog handheld",
    firmware: "SIM-1.0", revision: "SIM-A",
});

function checkTarget({ registry, driver, identity, source: { metadata } }) {
    if (registry !== labRegistry || driver !== labDriver || metadata.driver !== "rl-sim-01" ||
        metadata.interfaceVersion !== 1 || metadata.imageVersion !== 1 || metadata.length !== 3328) {
        fail("target", "unsupported-driver");
    }
    if (Object.hasOwn(metadata, "region") || Object.keys(identity).length !== Object.keys(target).length ||
        Object.entries(target).some(([key, value]) => identity[key] !== value || metadata[key] !== value)) {
        fail("target", "identity-mismatch");
    }
    let selected;
    try {
        selected = registry.select(identity);
    } catch {
        fail("target", "identity-mismatch");
    }
    if (selected !== driver) fail("target", "identity-mismatch");
}

// A ceiling, never a grant. Typed replay further restricts individual fields,
// inactive TX values, cleared records, and the exact four derived check bytes.
function writableMask(offset) {
    if (offset >= 128 && offset < 134) return 255;
    if (offset >= 3324 && offset < 3328) return 255;
    if (offset < 192 || offset >= 3264) return 0;
    const field = (offset - 192) % 24;
    if (field === 1) return 3;
    return field < 22 ? 255 : 0;
}

function checkMemory({ original, working, edits, source }) {
    if (original.length !== 3328 || working.length !== original.length) fail("memory", "invalid-length");
    for (let i = 0; i < original.length; i++) {
        if ((original[i] ^ working[i]) & ~writableMask(i)) fail("memory", "protected-change");
    }
    if (!edits) fail("memory", "unreviewed-image");
    if (!source.changed || !edits.length) fail("memory", "no-change");
}

async function verifyBackup({ source, original }, backup) {
    let decoded;
    try {
        decoded = await decodeBackup(backup);
    } catch {
        fail("backup", "invalid-backup");
    }
    if (decoded.digest !== source.originalDigest || !sameBytes(decoded.bytes, original) ||
        JSON.stringify(decoded.metadata) !== JSON.stringify(source.metadata)) {
        fail("backup", "backup-mismatch");
    }
}

async function reproduce(context, check) {
    const { source: { metadata }, original, working, edits } = context;
    let bytes = original;
    for (const changes of edits) {
        try {
            ({ bytes } = await labDriver.image.encode({ metadata, bytes }, changes));
        } catch {
            fail("memory", "invalid-candidate");
        }
        check();
    }
    if (!sameBytes(bytes, working)) fail("memory", "candidate-mismatch");
    try {
        return (await encodeBackup(metadata, bytes)).digest;
    } catch {
        fail("memory", "digest-failed");
    }
}

export function cancelProgramming(workspace) {
    active.delete(workspace);
}

function checkOwner(workspace, owner, phase) {
    if (active.get(workspace) !== owner || !owner.current()) fail(phase, "stale-review");
    checkTarget(owner.evidence);
}

function retire(workspace, owner) {
    if (active.get(workspace) === owner) active.delete(workspace);
}

/** The supplied backup is an exported v1 Uint8Array, copied before the first await. */
export async function prepareProgramming(workspace, controller, operation, backup) {
    if (operation !== "program") {
        cancelProgramming(workspace);
        fail("prepare", "unsupported-operation");
    }
    return prepare(workspace, controller, backup);
}

async function prepare(workspace, controller, backup, scope, scenario, reversal) {
    cancelProgramming(workspace);
    const context = reversal ?? programmingSource(workspace, controller);
    if (!context) fail("target", "capture-required");
    checkTarget(context);
    if (!context.current()) fail("prepare", "workspace-busy");
    checkMemory(context);
    const { source, edits, current, identity, registry, driver } = context;
    const owner = { __proto__: null, current, controller, scope, evidence: { identity, registry, driver, source } };
    active.set(workspace, owner);
    const check = () => checkOwner(workspace, owner, "prepare");
    try {
        await verifyBackup(context, backup);
        check();
        const digest = await reproduce(context, check);
        check();
        // Private copies from the same workspace snapshot that passed typed
        // replay. Never take candidate bytes from the consumer or prompt.
        if (reversal) {
            if (digest !== reversal.verifiedDigest) fail("memory", "candidate-mismatch");
            owner.images = { original: context.working, candidate: context.original };
            owner.review = Object.freeze({
                operation: "simulate-restore", scenario, simulationOnly: true,
                target: source.metadata, revision: source.revision, currentDigest: digest,
                candidateDigest: source.originalDigest, changed: source.changed, reverting: edits,
            });
            return owner.review;
        }
        if (scope) owner.images = { original: context.original, candidate: context.working };
        owner.review = Object.freeze({
            ...(scope ? { operation: "simulate-write", scenario } : { operation: "program" }),
            simulationOnly: true, target: source.metadata, revision: source.revision,
            originalDigest: source.originalDigest, workingDigest: digest, candidateDigest: digest,
            changed: source.changed, edits,
        });
        return owner.review;
    } catch (error) {
        retire(workspace, owner);
        throw error;
    }
}

/** Only the dedicated decision for this review can mint a single-use, process-local grant. */
export async function authorizeProgramming(workspace, review, confirm) {
    const owner = active.get(workspace);
    if (!review || review !== owner?.review || owner.claimed) fail("authorize", "invalid-review");
    owner.claimed = true;
    const method = review.operation === "simulate-restore" ? "authorizeSimulatedRestore"
        : owner.scope ? "authorizeSimulatedWrite" : "authorizeProgramming";
    const decision = Symbol("programming decision");
    let issued = false;
    try {
        checkOwner(workspace, owner, "authorize");
        if (typeof confirm !== "function") fail("authorize", "confirmation-required");
        let answer;
        try {
            answer = await confirm(Object.freeze({
                review,
                [method]() {
                    if (issued || owner.closed || active.get(workspace) !== owner || !owner.current()) return;
                    issued = true;
                    return decision;
                },
            }));
        } catch {
            fail("authorize", "confirmation-failed");
        } finally {
            owner.closed = true;
        }
        checkOwner(workspace, owner, "authorize");
        if (!issued || answer !== decision) fail("authorize", "declined");
        owner.grant = Symbol(owner.review.operation);
        return owner.grant;
    } catch (error) {
        retire(workspace, owner);
        throw error;
    }
}

// Spend the matching grant even if its final checks fail.
function spend(workspace, controller, grant, scope) {
    const owner = active.get(workspace);
    if (!grant || owner?.grant !== grant) fail("consume", "invalid-grant");
    try {
        if (controller !== owner.controller) fail("consume", "target-mismatch");
        if (scope !== owner.scope) fail("consume", "intent-mismatch");
        checkOwner(workspace, owner, "consume");
        return owner;
    } finally {
        retire(workspace, owner);
    }
}

/** Terminal dry run. No image data or executable capability in the receipt. */
export function consumeProgramming(workspace, controller, grant) {
    spend(workspace, controller, grant);
    return Object.freeze({ status: "preflight-only", ...boundary });
}

/** One private consumer per simulator. No access to simulator memory. */
export function createSimulationGate(workspace, controller) {
    const scope = Symbol("RL-SIM-01 transaction");
    const restoreScope = Symbol("RL-SIM-01 restoration");
    let verified = null;
    return Object.freeze({
        async prepare(backup, scenario) {
            if (typeof scenario !== "string") {
                cancelProgramming(workspace);
                fail("prepare", "invalid-scenario");
            }
            return prepare(workspace, controller, backup, scope, scenario);
        },
        claim(grant) {
            const { images, review, evidence } = spend(workspace, controller, grant, scope);
            const capture = currentSimulationRead(controller);
            // The harness retains the original only after its runner has
            // compared the complete decoded readback. Never expose this hook
            // or the gate through the session API.
            let available = true;
            function retainVerifiedWrite(read) {
                if (!available) fail("verify", "readback-retired");
                available = false;
                if (!read || read === capture || currentSimulationRead(controller) !== read ||
                    workspace.encodingSource !== evidence.source) fail("verify", "readback-required");
                const context = {
                    ...evidence, identity: read.identity, original: images.original, working: images.candidate,
                    edits: review.edits, verifiedDigest: review.candidateDigest,
                    current: () => verified === context && currentSimulationRead(controller) === read &&
                        workspace.encodingSource === evidence.source && !workspace.pending && !workspace.candidate,
                };
                checkTarget(context);
                verified = context;
            }
            return { ...images, review, retainVerifiedWrite };
        },
        forgetWrite() { verified = null; },
        async prepareRestore(backup, scenario) {
            if (typeof scenario !== "string") {
                cancelProgramming(workspace);
                fail("prepare", "invalid-scenario");
            }
            if (!verified || !verified.current()) {
                cancelProgramming(workspace);
                fail("prepare", "verified-write-required");
            }
            return prepare(workspace, controller, backup, restoreScope, scenario, verified);
        },
        claimRestore(grant) {
            const { images, review } = spend(workspace, controller, grant, restoreScope);
            return { ...images, review };
        },
    });
}
