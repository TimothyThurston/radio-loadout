// PGM-002. This module is deliberately outside the lab HTTP allowlist.
// There is no injected target, transport, write callback or caller-supplied image.
import { sameBytes } from "./configuration-decoder.mjs";
import { createConnectionController, currentSimulationRead } from "./controller.mjs";
import { createImageWorkspace } from "./device-image.mjs";
import { labDriver, labRegistry } from "./lab-drivers.mjs";
import { authorizeProgramming, cancelProgramming, createSimulationGate } from "./programming-safety.mjs";
import { createSimulator } from "./simulator.mjs";
import { capabilities, createVirtualRadio, identity, seal } from "./virtual-radio.mjs";

const delivery = new Map([
    ["wrong-identity", "invalid-identity"], ["bad-checksum", "invalid-integrity"],
    ["truncated", "truncated"], ["disconnect", "disconnect"], ["timeout", "missing"],
    ["fragmented", "fragmented"],
]);
const scenarios = new Set(["normal", "before-write", "partial-write", "lost-ack",
    "dropped-write", "reserved-mismatch", "invalid-channel", ...delivery.keys()]);

function reject(code) {
    throw Object.assign(new Error("Simulated transaction unavailable."), {
        name: "SimulationError", phase: "admission", code, simulationOnly: true,
        automaticRetry: false, automaticRecovery: false,
    });
}

// A dedicated RL-SIM-01 fixture. The only outbound operation is a local
// mutation of differing bytes. Framed replies always sample device storage.
function createTarget() {
    const memory = createVirtualRadio().snapshot();
    let identifies = 0;
    let reads = 0;
    let readbackFault;
    const device = Object.freeze({
        capabilities,
        get identity() { identifies++; return identity; },
        snapshot() {
            reads++;
            const reply = memory.slice();
            if (readbackFault === "reserved-mismatch") {
                reply[134] ^= 1;
                seal(reply);
            } else if (readbackFault === "invalid-channel") {
                // A populated slot with zero RX passes framing and checksum.
                reply[192] = 1;
                reply.fill(0, 194, 198);
                seal(reply);
            }
            return reply;
        },
    });
    return {
        device,
        inspect: () => ({ memory: memory.slice(), identifies, reads }),
        matches: (original) => sameBytes(memory, original),
        write(candidate, scenario, progress) {
            for (let i = 0; i < memory.length; i++) {
                if (candidate[i] === memory[i]) continue;
                progress.attempted++;
                if (scenario !== "dropped-write") memory[i] = candidate[i];
                if (scenario === "partial-write") return "interrupted";
            }
            if (scenario === "lost-ack") return "acknowledgement-lost";
            progress.acknowledged = progress.attempted;
            readbackFault = scenario;
            return null;
        },
    };
}

/** Open a fresh in-memory fixture. Explicit capture, offline edit, review and consent follow. */
export async function openProgrammingSimulation() {
    const target = createTarget();
    const serial = createSimulator({ createDevice: () => target.device });
    serial.scenario = "radio";
    const controller = createConnectionController(serial, { baudRate: 12345 }, () => {});
    const workspace = createImageWorkspace(labRegistry);
    const gate = createSimulationGate(workspace, controller);
    await controller.select();
    await controller.connect();
    if (controller.snapshot().state !== "Open") reject("unavailable");

    let busy = false;
    let closed = false;
    let last = null;

    function ready() {
        if (busy) reject("busy");
        if (closed || controller.snapshot().state !== "Open") reject("closed");
    }

    async function disconnect() {
        closed = true;
        cancelProgramming(workspace);
        await controller.disconnect();
    }

    async function execute(grant) {
        ready();
        // No await or caller callback between the final ownership check,
        // the live baseline comparison and the end of the write.
        const { original, candidate, review } = gate.claim(grant);
        const { scenario } = review;
        const progress = { attempted: 0, acknowledged: 0, compared: 0 };
        let phase = "write";
        function record(status, code) {
            last = Object.freeze({
                status, phase, code, simulationOnly: true, verified: status === "verified",
                revision: review.revision, candidateDigest: review.candidateDigest,
                planned: review.changed, ...progress, automaticRetry: false, automaticRecovery: false,
            });
            return last;
        }
        async function stop(code) {
            const result = record("uncertain", code);
            await disconnect();
            return result;
        }

        busy = true;
        try {
            if (!target.matches(original)) return record("unchanged", "baseline-mismatch");
            if (scenario === "before-write") return record("unchanged", "interrupted");
            const error = target.write(candidate, scenario, progress);
            if (error) return await stop(error);

            // Use the normal driver, including identity, framing, bounds and
            // integrity checks. Never use inspect() or an acknowledgement as proof.
            phase = "readback";
            const reply = await labDriver.execute(controller, "readConfiguration", delivery.get(scenario));
            const read = currentSimulationRead(controller);
            if (closed) return await stop("disconnected");
            if (!reply || !read) {
                const reason = controller.snapshot().operation?.code;
                return await stop(reason ?? "readback-failed");
            }
            phase = "verify";
            try {
                await labDriver.image.decode({ metadata: review.target, bytes: reply.bytes });
            } catch {
                return await stop("invalid-configuration");
            }
            if (closed || currentSimulationRead(controller) !== read) return await stop("disconnected");
            if (labRegistry.select(read.identity) !== labDriver) return await stop("identity-mismatch");
            if (reply.bytes.length !== candidate.length) return await stop("length-mismatch");
            let different = 0;
            for (let i = 0; i < candidate.length; i++) {
                if (reply.bytes[i] !== candidate[i]) different++;
            }
            progress.compared = candidate.length;
            if (different) return await stop("byte-mismatch");
            return record("verified", "match");
        } catch {
            return await stop("transaction-failed");
        } finally {
            busy = false;
        }
    }

    return Object.freeze({
        async capture(confirm) {
            ready();
            return workspace.capture(controller, labDriver.metadata.id, { confirm });
        },
        async prepareEncoding(changes) {
            ready();
            return workspace.prepareEncoding(workspace.encodingSource, changes);
        },
        async applyEncoding(draft, confirm) {
            ready();
            return workspace.applyEncoding(draft, { confirm });
        },
        discardEncoding() { ready(); workspace.discardEncoding(); },
        async review(backup, scenario = "normal") {
            ready();
            if (!scenarios.has(scenario)) {
                cancelProgramming(workspace);
                reject("invalid-scenario");
            }
            return gate.prepare(backup, scenario);
        },
        async authorize(review, confirm) {
            ready();
            return authorizeProgramming(workspace, review, confirm);
        },
        execute,
        async cancel() {
            if (busy) return disconnect();
            cancelProgramming(workspace);
        },
        disconnect,
        original: workspace.original,
        working: workspace.working,
        exportBackup: workspace.exportBackup,
        inspect: () => ({ ...target.inspect(), busy, closed, last, revision: workspace.revision }),
    });
}
