import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createConnectionController, currentSimulationRead } from "./serial-lab/controller.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { encodeBackup } from "./serial-lab/device-image-backup.mjs";
import { labDriver, labRegistry, createLabRegistry } from "./serial-lab/lab-drivers.mjs";
import { authorizeProgramming, cancelProgramming, consumeProgramming, prepareProgramming }
    from "./serial-lab/programming-safety.mjs";
import { createSimulator } from "./serial-lab/simulator.mjs";
import { createVirtualRadio } from "./serial-lab/virtual-radio.mjs";

const confirm = (review) => review.approve();
const allow = (decision) => decision.authorizeProgramming();
const rename = { op: "update", index: 0, fields: { name: "TEST" } };
const dim = { op: "setting", id: "brightness", value: 1 };
const boundary = { simulationOnly: true, io: false, programmed: false, automaticRetry: false, automaticRecovery: false };
const failure = (phase, code) => ({ name: "ProgrammingSafetyError", phase, code, ...boundary });

async function edit(ws, ...operations) {
    const draft = await ws.prepareEncoding(ws.encodingSource, { version: 1, operations });
    let token;
    await ws.applyEncoding(draft, { confirm: (decision) => (token = decision.approve()) });
    return { draft, token };
}

async function setup(t, { registry = labRegistry, apply = true, wrap = false, onChange } = {}) {
    const device = createVirtualRadio();
    const serial = createSimulator({ createDevice: () => device });
    serial.scenario = "radio";
    const request = serial.requestPort.bind(serial);
    const traffic = [];
    serial.requestPort = async () => {
        const port = await request();
        const simulate = port.simulate.bind(port);
        port.simulate = (...args) => {
            traffic.push(args[0]);
            simulate(...args);
        };
        return wrap ? Object.create(port) : port;
    };
    const controller = createConnectionController(serial, { baudRate: 12345 }, (state, result) => {
        if (result?.operation === "readConfiguration") onChange?.(controller, state, result);
    });
    t.after(() => controller.disconnect());
    await controller.select();
    await controller.connect();
    const ws = createImageWorkspace(registry);
    await ws.capture(controller, "rl-sim-01");
    const backup = await ws.exportBackup();
    const offline = apply && await edit(ws, rename);
    const prepare = () => prepareProgramming(ws, controller, "program", backup);
    const grant = async () => authorizeProgramming(ws, await prepare(), allow);
    const consume = (token) => consumeProgramming(ws, controller, token);
    return { ws, controller, device, traffic, backup, offline, prepare, grant, consume };
}

// Independent v1 fixture checksum and expected image. Do not use the encoder as the oracle.
function seal(bytes) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < 3324; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193);
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(3324, hash >>> 0, true);
    return bytes;
}

test("A1–A4: exact approved changes, independent bytes, immutable review, zero dispatch", async (t) => {
    const { ws, controller, device, backup, traffic, prepare, consume } = await setup(t);
    const original = device.snapshot();
    const expected = original.slice();
    expected.set([84, 69, 83, 84, 0, 0, 0, 0], 206);
    expected[129] = 1;
    expected[193] &= ~2;
    expected[3240] = 0; // Clear slot 127 while preserving its inactive data.
    seal(expected);
    await edit(ws, dim, { op: "update", index: 0, fields: { scanIncluded: false } }, { op: "clear", index: 127 });
    const revision = ws.revision;
    const review = await prepare();
    assert.deepEqual(review.target, ws.status.metadata);
    assert.equal(review.operation, "program");
    assert.equal(review.revision, revision);
    assert.equal(review.changed, expected.filter((byte, i) => byte !== original[i]).length);
    assert.equal(review.originalDigest, createHash("sha256").update(backup.subarray(0, -32)).digest("hex"));
    const digest = createHash("sha256").update(backup.subarray(0, -3360)).update(expected).digest("hex");
    assert.equal(review.candidateDigest, digest);
    assert.equal(review.workingDigest, digest);
    assert.equal(review.edits.length, 2);
    assert.throws(() => { review.edits[0].operations[0].fields.name = "other"; }, TypeError);
    assert.throws(() => { review.target.model = "other"; }, TypeError);
    assert.throws(() => { review.revision++; }, TypeError);
    const token = await authorizeProgramming(ws, review, (decision) => {
        assert.equal(decision.review, review);
        const decisionToken = allow(decision);
        assert.equal(allow(decision), undefined);
        return decisionToken;
    });
    assert.deepEqual(consume(token), { status: "preflight-only", ...boundary });
    assert.throws(() => consume(token), failure("consume", "invalid-grant"));
    for (const operation of ["program", "verifyReadback", "recover"]) {
        await assert.rejects(labDriver.execute(controller, operation), { code: "unsupported-operation" });
    }
    assert.deepEqual(traffic, ["identify", "memory"]);
    assert.deepEqual(device.snapshot(), original);
    assert.deepEqual((await ws.original()).bytes, original);
    assert.deepEqual(ws.working().bytes, expected);
    assert.deepEqual(await ws.exportBackup(), backup);
    assert.equal(ws.revision, revision);
});

test("A1–A2: fail closed on unknown operations, lookalikes and foreign sessions", async (t) => {
    const { ws, controller, backup, traffic } = await setup(t);
    const other = await setup(t);
    for (const operation of [undefined, "readConfiguration", "recover", "verifyReadback", "write", "Program"]) {
        await assert.rejects(prepareProgramming(ws, controller, operation, backup),
            failure("prepare", "unsupported-operation"));
    }
    for (const target of [other.controller, { ...controller }, null]) {
        await assert.rejects(prepareProgramming(ws, target, "program", backup), failure("target", "capture-required"));
    }
    await assert.rejects(prepareProgramming({ ...ws }, controller, "program", backup),
        failure("target", "capture-required"));
    await assert.rejects((await setup(t, { registry: createLabRegistry() })).prepare(),
        failure("target", "unsupported-driver"));
    await assert.rejects((await setup(t, { wrap: true })).prepare(), failure("target", "capture-required"));
    assert.deepEqual(traffic, ["identify", "memory"]);
});

test("A2–A3: an imported genuine backup confers no live provenance", async (t) => {
    const { ws, backup, prepare } = await setup(t);
    await ws.importFile(new File([backup], "original.rlimage"), { confirm });
    await edit(ws, dim);
    await assert.rejects(prepare(), failure("target", "capture-required"));
});

test("A2–A3: validate container, exact tuple, capture time and content, even after resealing", async (t) => {
    const { ws, controller, backup, device, traffic } = await setup(t);
    const before = ws.working();
    const bad = backup.slice();
    bad[bad.length - 1] ^= 1;
    const attempt = (file) => prepareProgramming(ws, controller, "program", file);
    for (const value of [bad, undefined, new Uint8Array(), {}, backup.subarray(1)]) {
        await assert.rejects(attempt(value), failure("backup", "invalid-backup"));
    }
    for (const patch of [{ manufacturer: "A" }, { model: "B" }, { type: "C" }, { firmware: "SIM-1.1" },
        { revision: "SIM-B" }, { region: "US" }, { driver: "alternate" }, { interfaceVersion: 2 },
        { imageVersion: 2 }, { capturedAt: "2000-01-01T00:00:00.000Z" }]) {
        const { file } = await encodeBackup({ ...ws.status.metadata, ...patch }, device.snapshot());
        await assert.rejects(attempt(file), failure("backup", "backup-mismatch"));
    }
    await assert.rejects(attempt((await encodeBackup(ws.status.metadata, before.bytes)).file),
        failure("backup", "backup-mismatch"));
    assert.deepEqual(ws.working(), before);
    assert.deepEqual(await ws.exportBackup(), backup);
    assert.deepEqual(traffic, ["identify", "memory"]);
    const external = backup.slice();
    const pending = attempt(external);
    external.fill(0);
    assert.equal((await pending).originalDigest, ws.status.originalDigest);
});

test("A3: reject protected changes with valid checksums and arbitrary working replacements", async (t) => {
    const { ws, backup, prepare, grant, consume } = await setup(t, { apply: false });
    await assert.rejects(prepare(), failure("memory", "no-change"));
    for (const i of [120, 127, 134, 191, 193, 214, 215, 217, 3241, 3262, 3263, 3264, 3323]) {
        const copy = ws.working();
        copy.bytes[i] ^= 0x80;
        seal(copy.bytes);
        await ws.replaceWorking(copy);
        await assert.rejects(prepare(), failure("memory", "protected-change"));
        assert.deepEqual(ws.working(), copy);
        await ws.reset({ confirm });
    }
    await edit(ws, rename);
    await ws.replaceWorking(ws.working());
    await assert.rejects(prepare(), failure("memory", "unreviewed-image"));
    await edit(ws, dim);
    await assert.rejects(prepare(), failure("memory", "unreviewed-image"));
    await ws.reset({ confirm });
    await edit(ws, rename);
    assert.equal(consume(await grant()).programmed, false);
    assert.deepEqual(await ws.exportBackup(), backup);
});

test("A4/A6: offline, foreign, declined and failed decisions cannot grant permission", async (t) => {
    const { ws, prepare, offline, consume, backup } = await setup(t);
    const before = ws.working();
    const prior = await prepare();
    const other = await setup(t);
    const foreign = await other.grant();
    for (const review of [offline.draft, { ...prior }, await other.prepare(), null]) {
        await assert.rejects(authorizeProgramming(ws, review, allow), failure("authorize", "invalid-review"));
    }
    for (const value of [undefined, true, offline.token, foreign, Symbol(), {}]) {
        assert.throws(() => consume(value), failure("consume", "invalid-grant"));
        const review = await prepare();
        await assert.rejects(authorizeProgramming(ws, review, () => value), failure("authorize", "declined"));
        await assert.rejects(authorizeProgramming(ws, review, allow), failure("authorize", "invalid-review"));
    }
    await assert.rejects(authorizeProgramming(ws, await prepare()), failure("authorize", "confirmation-required"));
    let late;
    await assert.rejects(authorizeProgramming(ws, await prepare(), async (decision) => {
        late = decision;
        throw new Error("sensitive payload");
    }), (error) => {
        assert.deepEqual({ ...error }, failure("authorize", "confirmation-failed"));
        assert.doesNotMatch(String(error), /sensitive/);
        assert.equal(error.cause, undefined);
        return true;
    });
    assert.equal(allow(late), undefined);
    assert.deepEqual(ws.working(), before);
    assert.deepEqual(await ws.exportBackup(), backup);
});

for (const [scenario, invalidate] of Object.entries({
    "clear": ({ ws }) => ws.clear({ confirm }),
    "same bytes after reset and edit": async ({ ws }) => {
        const before = ws.working();
        await ws.reset({ confirm });
        await edit(ws, rename);
        assert.deepEqual(ws.working(), before);
    },
    "new committed edit": ({ ws }) => edit(ws, dim),
    "raw replacement": ({ ws }) => ws.replaceWorking(ws.working()),
    "draft prepared then discarded": async ({ ws }) => {
        await ws.prepareEncoding(ws.encodingSource, { version: 1, operations: [dim] });
        ws.discardEncoding();
    },
    "identical recapture": ({ ws, controller }) => ws.capture(controller, "rl-sim-01", { confirm }),
    "new identification": ({ controller }) => labDriver.execute(controller, "identify"),
    "abandoned exchange": async ({ controller }) => {
        const abort = new AbortController();
        await controller.run("status", () => abort.abort(), { signal: abort.signal });
    },
    "disconnect and reconnect": async ({ controller }) => {
        await controller.disconnect();
        await controller.connect();
        await labDriver.execute(controller, "identify");
    },
})) {
    test("A5: spend and reject stale grant after " + scenario, async (t) => {
        const run = await setup(t);
        const token = await run.grant();
        await invalidate(run);
        assert.throws(() => run.consume(token), failure("consume", "stale-review"));
        assert.throws(() => run.consume(token), failure("consume", "invalid-grant"));
    });
}

test("A5: attempted substitution spends the grant, foreign workspaces cannot use it", async (t) => {
    const a = await setup(t);
    const b = await setup(t);
    const token = await a.grant();
    const other = await b.grant();
    assert.throws(() => b.consume(token), failure("consume", "invalid-grant"));
    assert.throws(() => consumeProgramming(a.ws, b.controller, token), failure("consume", "target-mismatch"));
    assert.throws(() => a.consume(token), failure("consume", "invalid-grant"));
    assert.equal(b.consume(other).programmed, false);
});

test("A5: in-flight hash, pending mutation and live draft block authorization", async (t) => {
    const { ws, prepare, grant, consume } = await setup(t);
    const inFlight = prepare();
    const draft = ws.prepareEncoding(ws.encodingSource, { version: 1, operations: [dim] });
    await assert.rejects(prepare(), failure("prepare", "workspace-busy"));
    await assert.rejects(inFlight, failure("prepare", "stale-review"));
    await draft;
    await assert.rejects(prepare(), failure("prepare", "workspace-busy"));
    ws.discardEncoding();
    const token = await grant();
    const gate = Promise.withResolvers();
    const reset = ws.reset({ confirm: () => gate.promise });
    assert.throws(() => consume(token), failure("consume", "stale-review"));
    await assert.rejects(prepare(), failure("prepare", "workspace-busy"));
    gate.resolve(false);
    assert.equal(await reset, false);
});

test("A5: delayed review cannot displace a newer decision or reuse its token", async (t) => {
    const { ws, prepare, grant, consume } = await setup(t);
    const first = prepare();
    const next = prepare();
    await assert.rejects(first, failure("prepare", "stale-review"));
    const review = await next;
    const gate = Promise.withResolvers();
    let old;
    const pending = authorizeProgramming(ws, review, (decision) => {
        old = allow(decision);
        return gate.promise;
    });
    await assert.rejects(authorizeProgramming(ws, review, allow), failure("authorize", "invalid-review"));
    const newer = await grant();
    gate.resolve(old);
    await assert.rejects(pending, failure("authorize", "stale-review"));
    assert.equal(consume(newer).programmed, false);
    await assert.rejects(authorizeProgramming(ws, await prepare(), () => old), failure("authorize", "declined"));
});

test("A5: cancellation, reentrant edit and disconnect invalidate delayed decisions", async (t) => {
    const { ws, controller, prepare, grant, consume } = await setup(t);
    const token = await grant();
    cancelProgramming(ws);
    assert.throws(() => consume(token), failure("consume", "invalid-grant"));
    for (const invalidate of [() => cancelProgramming(ws), () => edit(ws, dim), () => controller.disconnect()]) {
        const review = await prepare();
        const pending = authorizeProgramming(ws, review, async (decision) => {
            const answer = allow(decision);
            await invalidate();
            return answer;
        });
        await assert.rejects(pending, failure("authorize", "stale-review"));
    }
    await assert.rejects(prepare(), failure("target", "capture-required"));
});

// PGM-001-F1: a completion observer can finish another operation before
// capture commits, even reusing the exact identity and cached reply.
for (const timing of ["notification", "microtask", "aborted", "unbranded port"]) {
    test("A2: retire a replacement capture after an intervening operation: " + timing, async (t) => {
        let armed = false;
        let first, later;
        const run = await setup(t, {
            wrap: timing === "unbranded port",
            onChange(controller, state, result) {
                if (!armed) return;
                armed = false;
                first = currentSimulationRead(controller);
                const repeat = () => controller.run("readConfiguration",
                    () => ({ identity: state.verifiedIdentity, value: result.value }));
                if (timing === "aborted") {
                    const abort = new AbortController();
                    later = controller.run("status", () => abort.abort(), { signal: abort.signal });
                } else {
                    later = timing === "microtask" ? Promise.resolve().then(repeat) : repeat();
                }
            },
        });
        const { ws, controller, backup, traffic, prepare, device } = run;
        const original = await ws.original();
        const working = ws.working();
        const revision = ws.revision;
        armed = true;
        await assert.rejects(ws.capture(controller, "rl-sim-01", { confirm }), /Capture retired/);
        assert.ok(later);
        await later;
        if (timing === "notification" || timing === "microtask") {
            const second = currentSimulationRead(controller);
            assert.notEqual(first, second);
            assert.equal(first.identity, second.identity);
        }
        assert.equal(ws.pending, null);
        assert.equal(ws.revision, revision);
        assert.deepEqual(await ws.original(), original);
        assert.deepEqual(ws.working(), working);
        assert.deepEqual(await ws.exportBackup(), backup);
        assert.deepEqual(device.snapshot(), original.bytes);
        await assert.rejects(prepare(), failure("target", "capture-required"));
        assert.deepEqual(traffic, ["identify", "memory", "identify", "memory"]);
    });
}

test("A2: a cached read after commit invalidates grants and a fresh capture restores eligibility", async (t) => {
    let cached;
    const { ws, controller, grant, consume, prepare, backup, traffic } = await setup(t, {
        onChange(_, state, result) { cached = { identity: state.verifiedIdentity, value: result.value }; },
    });
    const first = currentSimulationRead(controller);
    const token = await grant();
    const working = ws.working();
    await controller.run("readConfiguration", () => cached);
    assert.notEqual(currentSimulationRead(controller), first);
    assert.equal(controller.snapshot().verifiedIdentity, first.identity);
    assert.throws(() => consume(token), failure("consume", "stale-review"));
    await assert.rejects(prepare(), failure("target", "capture-required"));
    assert.deepEqual(ws.working(), working);
    assert.deepEqual(await ws.exportBackup(), backup);
    assert.equal(await ws.capture(controller, "rl-sim-01", { confirm }), true);
    const fresh = await ws.exportBackup();
    await edit(ws, dim);
    const review = await prepareProgramming(ws, controller, "program", fresh);
    assert.equal(consume(await authorizeProgramming(ws, review, allow)).status, "preflight-only");
    assert.deepEqual(traffic, ["identify", "memory", "identify", "memory"]);
});
