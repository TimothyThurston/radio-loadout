import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createConnectionController } from "./serial-lab/controller.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { labRegistry } from "./serial-lab/lab-drivers.mjs";
import { authorizeProgramming, consumeProgramming, createSimulationGate, prepareProgramming }
    from "./serial-lab/programming-safety.mjs";
import { openProgrammingSimulation } from "./serial-lab/simulated-programming.mjs";
import { createSimulator } from "./serial-lab/simulator.mjs";

const approve = (decision) => decision.approve();
const consent = (decision) => decision.authorizeSimulatedWrite();
const changes = (...operations) => ({ version: 1, operations });
const setting = { op: "setting", id: "squelch", value: 8 };
const batch = changes(setting, { op: "update", index: 0, fields: { name: "R2", high: true } },
    { op: "clear", index: 127 });
const safety = (code) => ({ name: "ProgrammingSafetyError", code, io: false });
const admission = (code) => ({ name: "SimulationError", phase: "admission", code });

// Independent oracle: use the published layout and BigInt FNV-1a, without
// the encoder, simulator checksum function or transaction's candidate.
function expectedImage(original) {
    const bytes = original.slice();
    bytes[128] = 8;
    bytes[193] |= 1;
    bytes.set([82, 50, 0, 0, 0, 0, 0, 0], 206);
    bytes[3240] = 0;
    let check = 2166136261n;
    for (const b of bytes.subarray(0, 3324)) check = ((check ^ BigInt(b)) * 16777619n) & 0xffffffffn;
    for (let i = 0; i < 4; i++) bytes[3324 + i] = Number((check >> BigInt(8 * i)) & 255n);
    return bytes;
}

async function session(t) {
    const lab = await openProgrammingSimulation();
    t.after(() => lab.disconnect());
    assert.equal(await lab.capture(), true);
    const original = (await lab.original()).bytes;
    const backup = await lab.exportBackup();
    const draft = await lab.prepareEncoding(batch);
    let offline;
    await lab.applyEncoding(draft, (decision) => (offline = decision.approve()));
    const expected = expectedImage(original);
    assert.deepEqual(lab.working().bytes, expected);
    const before = lab.inspect();
    assert.deepEqual(before.memory, original);
    assert.equal(before.reads, 1);
    assert.equal(before.identifies, 1);
    const grant = async (scenario) => lab.authorize(await lab.review(backup, scenario), consent);
    async function preserved() {
        assert.deepEqual((await lab.original()).bytes, original);
        assert.deepEqual(await lab.exportBackup(), backup);
        assert.deepEqual(lab.working().bytes, expected);
        assert.equal(lab.inspect().revision, before.revision);
    }
    return { lab, original, backup, draft, offline, expected, before, grant, preserved };
}

for (const scenario of ["normal", "fragmented"]) {
    test("B1–B4: authorized write and independently framed readback: " + scenario, async (t) => {
        const { lab, original, expected, backup, preserved } = await session(t);
        const supplied = backup.slice();
        const review = await lab.review(supplied, scenario);
        const digest = createHash("sha256").update(backup.subarray(0, -3360)).update(expected).digest("hex");
        assert.equal(review.candidateDigest, digest);
        assert.equal(review.operation, "simulate-write");
        assert.equal(review.scenario, scenario);
        assert.equal(review.simulationOnly, true);
        assert.equal(review.target.model, "RL-SIM-01");
        assert.throws(() => { review.scenario = "partial-write"; }, TypeError);
        const grant = await lab.authorize(review, (decision) => {
            assert.equal(decision.review, review);
            assert.equal(decision.authorizeProgramming, undefined);
            const token = consent(decision);
            assert.equal(consent(decision), undefined);
            return token;
        });
        assert.deepEqual(lab.inspect().memory, original);
        // No caller-owned array can change the approved or stored bytes.
        lab.inspect().memory.fill(0);
        lab.working().bytes.fill(0);
        supplied.fill(0);
        const diff = expected.filter((b, i) => b !== original[i]).length;
        const outcome = await lab.execute(grant);
        assert.deepEqual(outcome, {
            status: "verified", phase: "verify", code: "match", verified: true, simulationOnly: true,
            revision: review.revision, candidateDigest: digest, planned: diff, attempted: diff,
            acknowledged: diff, compared: 3328, automaticRetry: false, automaticRecovery: false,
        });
        assert.ok(Object.isFrozen(outcome));
        assert.equal(lab.inspect().last, outcome);
        assert.deepEqual(lab.inspect().memory, expected);
        assert.equal(lab.inspect().identifies, 2);
        assert.equal(lab.inspect().reads, 2);
        await assert.rejects(lab.execute(grant), safety("invalid-grant"));
        await assert.rejects(lab.review(backup), safety("capture-required"));
        await preserved();
        // A later explicit capture must see the changed target, not the old fixture.
        assert.equal(await lab.capture(approve), true);
        assert.deepEqual((await lab.original()).bytes, expected);
        assert.deepEqual(lab.working().bytes, expected);
        assert.equal(lab.inspect().reads, 3);
        await assert.rejects(lab.review(await lab.exportBackup()), safety("no-change"));
        const next = await lab.prepareEncoding(changes({ op: "setting", id: "brightness", value: 4 }));
        await lab.applyEncoding(next, approve);
        await assert.rejects(lab.review(backup), safety("backup-mismatch"));
        const second = await lab.authorize(await lab.review(await lab.exportBackup()), consent);
        assert.equal((await lab.execute(second)).verified, true);
        assert.deepEqual(lab.inspect().memory, lab.working().bytes);
        assert.equal(lab.inspect().memory[129], 4);
        assert.deepEqual((await lab.original()).bytes, expected);
    });
}

test("B2: dry run and write scopes cannot spend one another's approvals on the same capture", async (t) => {
    const sim = createSimulator();
    sim.scenario = "radio";
    const c = createConnectionController(sim, { baudRate: 12345 }, () => {});
    t.after(() => c.disconnect());
    await c.select();
    await c.connect();
    const ws = createImageWorkspace(labRegistry);
    await ws.capture(c, "rl-sim-01");
    const backup = await ws.exportBackup();
    const draft = await ws.prepareEncoding(ws.encodingSource, batch);
    await ws.applyEncoding(draft, { confirm: approve });
    const gate = createSimulationGate(ws, c);
    const dry = await prepareProgramming(ws, c, "program", backup);
    const token = await authorizeProgramming(ws, dry, (decision) => decision.authorizeProgramming());
    assert.throws(() => gate.claim(token), safety("intent-mismatch"));
    assert.throws(() => consumeProgramming(ws, c, token), safety("invalid-grant"));
    const grant = async () => authorizeProgramming(ws, await gate.prepare(backup, "normal"), consent);
    const write = await grant();
    assert.throws(() => consumeProgramming(ws, c, write), safety("intent-mismatch"));
    assert.throws(() => gate.claim(write), safety("invalid-grant"));
    const other = createSimulationGate(ws, c);
    const bound = await grant();
    assert.throws(() => other.claim(bound), safety("intent-mismatch"));
    await assert.rejects(prepareProgramming(ws, c, "simulate-write", backup), safety("unsupported-operation"));
});

test("B2: decline, copied review, bad backup, unknown scenario and foreign tokens never write", async (t) => {
    const { lab, before, draft, offline, backup, grant, preserved } = await session(t);
    const other = await session(t);
    const bad = backup.slice();
    bad[bad.length - 1] ^= 1;
    for (const attempt of [undefined, bad, lab.working().bytes]) {
        await assert.rejects(lab.review(attempt), safety("invalid-backup"));
    }
    for (const scenario of [null, {}, "program", "recover", "NORMAL"]) {
        await assert.rejects(lab.review(backup, scenario), admission("invalid-scenario"));
    }
    const review = await lab.review(backup);
    for (const value of [draft, { ...review }, await other.lab.review(other.backup)]) {
        await assert.rejects(lab.authorize(value, consent), safety("invalid-review"));
    }
    for (const value of [offline, true, false, Symbol("simulate-write"), await other.grant()]) {
        await assert.rejects(lab.authorize(await lab.review(backup), () => value), safety("declined"));
        await assert.rejects(lab.execute(value), safety("invalid-grant"));
    }
    await assert.rejects(lab.authorize(await lab.review(backup), () => { throw new Error("private"); }),
        safety("confirmation-failed"));
    const token = await grant();
    await lab.cancel();
    await assert.rejects(lab.execute(token), safety("invalid-grant"));
    assert.deepEqual(lab.inspect(), before);
    await preserved();
});

test("B2: edits, supersession, disconnect and reentrant confirmation invalidate consent", async (t) => {
    const { lab, grant, before, backup } = await session(t);
    const older = await grant();
    const newer = await grant("partial-write");
    await assert.rejects(lab.execute(older), safety("invalid-grant"));
    await lab.prepareEncoding(changes(setting));
    lab.discardEncoding();
    await assert.rejects(lab.execute(newer), safety("stale-review"));
    const review = await lab.review(backup);
    await assert.rejects(lab.authorize(review, async (decision) => {
        const answer = consent(decision);
        await lab.review(backup);
        return answer;
    }), safety("stale-review"));
    const pending = await grant();
    await lab.disconnect();
    await assert.rejects(lab.execute(pending), admission("closed"));
    assert.deepEqual(lab.inspect().memory, before.memory);
    assert.equal(lab.inspect().reads, 1);
});

test("B5: pre-write interruption spends authorization without changing the fixture", async (t) => {
    const { lab, grant, before, preserved } = await session(t);
    const token = await grant("before-write");
    const result = await lab.execute(token);
    assert.equal(result.status, "unchanged");
    assert.equal(result.verified, false);
    assert.equal(result.attempted, 0);
    assert.equal(result.acknowledged, 0);
    assert.equal(result.compared, 0);
    await assert.rejects(lab.execute(token), safety("invalid-grant"));
    assert.deepEqual(lab.inspect().memory, before.memory);
    assert.equal(lab.inspect().reads, 1);
    await preserved();
    assert.equal((await lab.execute(await grant())).verified, true);
});

for (const [scenario, phase, code, identifies, reads] of [
    ["partial-write", "write", "interrupted", 1, 1],
    ["lost-ack", "write", "acknowledgement-lost", 1, 1],
    ["dropped-write", "verify", "byte-mismatch", 2, 2],
    ["reserved-mismatch", "verify", "byte-mismatch", 2, 2],
    ["invalid-channel", "verify", "invalid-configuration", 2, 2],
    ["wrong-identity", "readback", "invalid-identity", 2, 1],
    ["bad-checksum", "readback", "invalid-integrity", 2, 2],
    ["truncated", "readback", "disconnected", 2, 2],
    ["disconnect", "readback", "disconnected", 2, 2],
    ["timeout", "readback", "timeout", 2, 1],
]) {
    test("B5–B6: stop, retain evidence and prohibit reuse after " + scenario, async (t) => {
        const { lab, backup, grant, original, expected, preserved } = await session(t);
        const token = await grant(scenario);
        const result = await lab.execute(token);
        const count = expected.filter((b, i) => b !== original[i]).length;
        assert.deepEqual(result, {
            status: "uncertain", phase, code, verified: false, simulationOnly: true, revision: 2,
            candidateDigest: createHash("sha256").update(backup.subarray(0, -3360)).update(expected).digest("hex"),
            planned: count, attempted: scenario === "partial-write" ? 1 : count,
            acknowledged: phase === "write" ? 0 : count, compared: code === "byte-mismatch" ? 3328 : 0,
            automaticRetry: false, automaticRecovery: false,
        });
        const partial = original.slice();
        partial[128] = 8;
        const actual = scenario === "partial-write" ? partial : scenario === "dropped-write" ? original : expected;
        const stopped = lab.inspect();
        assert.equal(stopped.closed, true);
        assert.equal(stopped.busy, false);
        assert.equal(stopped.identifies, identifies);
        assert.equal(stopped.reads, reads);
        assert.deepEqual(stopped.memory, actual);
        assert.equal(stopped.last, result);
        assert.ok(Object.isFrozen(result));
        await assert.rejects(lab.execute(token), admission("closed"));
        await assert.rejects(lab.review(backup), admission("closed"));
        await assert.rejects(lab.capture(approve), admission("closed"));
        await lab.cancel();
        await preserved();
        assert.deepEqual(lab.inspect(), stopped);
    });
}

test("B6: an in-flight readback excludes concurrent operations and cannot be cancelled into success", async (t) => {
    const { lab, grant, backup, expected, preserved } = await session(t);
    const token = await grant("timeout");
    const running = lab.execute(token);
    assert.ok(lab.inspect().busy);
    assert.deepEqual(lab.inspect().memory, expected);
    const conflicts = [lab.execute(token), lab.review(backup), lab.prepareEncoding(batch), lab.capture(approve)];
    await Promise.all(conflicts.map((promise) => assert.rejects(promise, admission("busy"))));
    await lab.cancel();
    const result = await running;
    assert.equal(result.status, "uncertain");
    assert.equal(result.code, "disconnected");
    assert.equal(result.verified, false);
    assert.equal(result.compared, 0);
    assert.ok(lab.inspect().closed);
    assert.deepEqual(lab.inspect().memory, expected);
    await preserved();
});
