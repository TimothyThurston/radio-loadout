import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { labDriver } from "./serial-lab/lab-drivers.mjs";
import { openProgrammingSimulation } from "./serial-lab/simulated-programming.mjs";

const approve = d => d.approve();
const write = d => d.authorizeSimulatedWrite();
const restore = d => d.authorizeSimulatedRestore();
const safety = code => ({ name: "ProgrammingSafetyError", code, io: false });
const admission = code => ({ name: "SimulationError", phase: "admission", code });
const changes = { version: 1, operations: [
    { op: "setting", id: "squelch", value: 7 },
    { op: "update", index: 0, fields: { name: "CHECK", high: true } },
    { op: "clear", index: 127 },
] };

// Expected storage from the documented binary layout, independent of both
// the encoder and the transaction. The backup digest also binds its header.
function checksum(bytes) {
    let n = 2166136261n;
    for (const byte of bytes.subarray(0, 3324)) n = BigInt.asUintN(32, (n ^ BigInt(byte)) * 16777619n);
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(3324, Number(n), true);
    return bytes;
}
function expectedImage(bytes) {
    const image = bytes.slice();
    image[128] = 7;
    image[193] |= 1;
    image.set([67, 72, 69, 67, 75, 0, 0, 0], 206);
    image[3240] = 0;
    return checksum(image);
}
const digest = (backup, bytes) => createHash("sha256").update(backup.subarray(0, -3360)).update(bytes).digest("hex");

async function open(t) {
    const lab = await openProgrammingSimulation();
    t.after(() => lab.disconnect());
    await lab.capture();
    return lab;
}

async function program(lab, scenario = "normal") {
    const original = (await lab.original()).bytes;
    const backup = await lab.exportBackup();
    const expected = expectedImage(original);
    const draft = await lab.prepareEncoding(changes);
    let offline;
    await lab.applyEncoding(draft, d => (offline = d.approve()));
    const review = await lab.review(backup, scenario);
    const grant = await lab.authorize(review, write);
    const receipt = await lab.execute(grant);
    const count = expected.filter((b, i) => b !== original[i]).length;
    if (scenario === "normal") {
        assert.ok(receipt.verified);
        assert.equal(receipt.compared, 3328);
        assert.deepEqual(lab.inspect().memory, expected);
    }
    const consent = async fault => lab.authorize(await lab.reviewRestore(backup, fault), restore);
    async function preserved() {
        assert.deepEqual((await lab.original()).bytes, original);
        assert.deepEqual(await lab.exportBackup(), backup);
        assert.deepEqual(lab.working().bytes, expected);
        assert.equal(lab.inspect().lastWrite, receipt);
    }
    return { original, backup, expected, count, offline, grant, receipt, consent, preserved };
}

for (const scenario of ["normal", "fragmented"]) {
    test("C1–C4/C7: restore a non-factory baseline and recapture it · " + scenario, async t => {
        const lab = await open(t);
        const factory = await lab.original();
        const first = await lab.exportBackup();
        const decoded = await labDriver.image.decode(factory);
        assert.equal(decoded.settings[1].value, 2);
        const draft = await lab.prepareEncoding({ version: 1, operations: [
            { op: "setting", id: "brightness", value: 4 },
        ] });
        await lab.applyEncoding(draft, approve);
        const token = await lab.authorize(await lab.review(first), write);
        assert.ok((await lab.execute(token)).verified);
        assert.ok(await lab.capture(approve));
        const { original, backup, count, expected, preserved } = await program(lab);
        const baseline = factory.bytes.slice();
        baseline[129] = 4;
        assert.deepEqual(original, checksum(baseline));
        await assert.rejects(lab.reviewRestore(first), safety("backup-mismatch"));
        const before = lab.inspect();
        const supplied = backup.slice();
        const pending = lab.reviewRestore(supplied, scenario);
        supplied.fill(0);
        const review = await pending;
        assert.equal(review.operation, "simulate-restore");
        assert.equal(review.target.model, "RL-SIM-01");
        assert.equal(review.scenario, scenario);
        assert.equal(review.currentDigest, digest(backup, expected));
        assert.equal(review.candidateDigest, digest(backup, original));
        assert.equal(review.revision, before.revision);
        assert.equal(review.changed, count);
        assert.deepEqual(review.reverting, [changes]);
        assert.throws(() => { review.reverting[0].operations[0].value = 2; }, TypeError);
        assert.throws(() => { review.scenario = "partial-write"; }, TypeError);
        const grant = await lab.authorize(review, d => {
            assert.equal(d.review, review);
            assert.equal(d.authorizeSimulatedWrite, undefined);
            assert.equal(d.approve, undefined);
            const decision = restore(d);
            assert.equal(restore(d), undefined);
            return decision;
        });
        // All externally accessible byte buffers are copies.
        lab.inspect().memory.fill(0);
        (await lab.original()).bytes.fill(0);
        lab.working().bytes.fill(0);
        assert.deepEqual(lab.inspect(), before);
        const result = await lab.restore(grant);
        assert.deepEqual(result, {
            operation: "simulate-restore", status: "verified", phase: "verify", code: "match",
            currentDigest: review.currentDigest, candidateDigest: review.candidateDigest,
            simulationOnly: true, verified: true, revision: before.revision, planned: count,
            attempted: count, acknowledged: count, compared: 3328, automaticRetry: false, automaticRecovery: false,
        });
        assert.ok(Object.isFrozen(result));
        assert.equal(lab.inspect().identifies, before.identifies + 1);
        assert.equal(lab.inspect().reads, before.reads + 1);
        assert.deepEqual(lab.inspect().memory, baseline);
        await preserved();
        await assert.rejects(lab.restore(grant), safety("invalid-grant"));
        await assert.rejects(lab.reviewRestore(backup), safety("verified-write-required"));
        await assert.rejects(lab.review(backup), safety("capture-required"));
        assert.ok(await lab.capture(approve));
        const fresh = await lab.original();
        assert.deepEqual(fresh.bytes, baseline);
        assert.deepEqual(lab.working().bytes, baseline);
        assert.equal((await labDriver.image.decode(fresh)).settings[1].value, 4);
        assert.ok((await program(lab)).receipt.verified);
    });
}

test("C1/C3: require a verified write and prohibit spending grants in the opposite direction", async t => {
    const lab = await open(t);
    const backup = await lab.exportBackup();
    await assert.rejects(lab.reviewRestore(backup), safety("verified-write-required"));
    const draft = await lab.prepareEncoding(changes);
    await lab.applyEncoding(draft, approve);
    const grant = await lab.authorize(await lab.review(backup), write);
    await assert.rejects(lab.restore(grant), safety("intent-mismatch"));
    await assert.rejects(lab.execute(grant), safety("invalid-grant"));
    assert.equal(lab.inspect().last, null);
    const token = await lab.authorize(await lab.review(backup), write);
    assert.ok((await lab.execute(token)).verified);
    const reversal = await lab.authorize(await lab.reviewRestore(backup), restore);
    const before = lab.inspect();
    await assert.rejects(lab.execute(reversal), safety("intent-mismatch"));
    await assert.rejects(lab.restore(reversal), safety("invalid-grant"));
    assert.deepEqual(lab.inspect(), before);
});

test("C2: reject missing, corrupt and validly re-sealed different backups", async t => {
    const lab = await open(t);
    const { backup, expected, consent, preserved } = await program(lab);
    const before = lab.inspect();
    const corrupt = backup.slice();
    corrupt[corrupt.length - 1] ^= 1;
    for (const value of [undefined, true, expected, corrupt, backup.slice(0, -1)]) {
        await assert.rejects(lab.reviewRestore(value), safety("invalid-backup"));
    }
    for (const part of ["image", "metadata", "reserved"]) {
        const other = backup.slice();
        const bytes = other.subarray(-3360, -32);
        if (part === "image") bytes.set(expected);
        if (part === "metadata") {
            const offset = Buffer.from(other).indexOf("SIM-A");
            assert.ok(offset > 18);
            other[offset + 4] = 66;
        }
        if (part === "reserved") {
            bytes[134] ^= 1;
            checksum(bytes);
        }
        other.set(createHash("sha256").update(other.subarray(0, -32)).digest(), other.length - 32);
        const old = await consent();
        await assert.rejects(lab.reviewRestore(other), safety("backup-mismatch"));
        await assert.rejects(lab.restore(old), safety("invalid-grant"));
    }
    assert.deepEqual(lab.inspect(), before);
    await preserved();
});

test("C3: copied, foreign, expired, cancelled and superseded decisions cannot restore", async t => {
    const lab = await open(t);
    const other = await open(t);
    const { backup, offline, grant, consent } = await program(lab);
    const foreign = await program(other);
    const before = lab.inspect();
    const review = () => lab.reviewRestore(backup);
    await assert.rejects(lab.authorize({ ...await review() }, restore), safety("invalid-review"));
    await assert.rejects(lab.authorize(await other.reviewRestore(foreign.backup), restore), safety("invalid-review"));
    for (const invalid of [true, false, offline, grant, Symbol("simulate-restore"), await foreign.consent()]) {
        await assert.rejects(lab.authorize(await review(), () => invalid), safety("declined"));
        await assert.rejects(lab.restore(invalid), safety("invalid-grant"));
    }
    let expired;
    await assert.rejects(lab.authorize(await review(), d => { expired = d; }), safety("declined"));
    assert.equal(restore(expired), undefined);
    await assert.rejects(lab.authorize(await review()), safety("confirmation-required"));
    await assert.rejects(lab.authorize(await review(), write), safety("confirmation-failed"));
    const cancelled = await consent();
    await lab.cancel();
    await assert.rejects(lab.restore(cancelled), safety("invalid-grant"));
    const older = await consent();
    const newer = await consent("lost-ack");
    await assert.rejects(lab.restore(older), safety("invalid-grant"));
    await assert.rejects(lab.reviewRestore(backup, "recover"), admission("invalid-scenario"));
    await assert.rejects(lab.restore(newer), safety("invalid-grant"));
    await assert.rejects(lab.authorize(await review(), async d => {
        const answer = restore(d);
        await review();
        return answer;
    }), safety("stale-review"));
    const pending = review();
    await lab.cancel();
    await assert.rejects(pending, safety("stale-review"));
    assert.deepEqual(lab.inspect(), before);
});

test("C3: block simultaneous approval and retire delayed consent on recapture", async t => {
    const lab = await open(t);
    const { backup, expected } = await program(lab);
    const review = await lab.reviewRestore(backup);
    const pause = Promise.withResolvers();
    const pending = lab.authorize(review, async d => {
        const answer = restore(d);
        await pause.promise;
        return answer;
    });
    await assert.rejects(lab.authorize(review, restore), safety("invalid-review"));
    assert.ok(await lab.capture(approve));
    pause.resolve();
    await assert.rejects(pending, safety("stale-review"));
    await assert.rejects(lab.reviewRestore(backup), safety("verified-write-required"));
    assert.deepEqual(lab.inspect().memory, expected);
});

test("C3: editor activity, declined recapture and disconnect retire approved restores", async t => {
    for (const action of ["draft", "discard", "decline", "disconnect"]) {
        const lab = await open(t);
        const { consent, backup, expected } = await program(lab);
        const key = await consent();
        if (action === "draft") {
            await lab.prepareEncoding({ version: 1, operations: [{ op: "setting", id: "squelch", value: 8 }] });
        }
        if (action === "discard") lab.discardEncoding();
        if (action === "decline") assert.equal(await lab.capture(() => false), false);
        if (action === "disconnect") await lab.disconnect();
        const closed = action === "disconnect";
        await assert.rejects(lab.restore(key), closed ? admission("closed") : safety("stale-review"));
        await assert.rejects(lab.reviewRestore(backup), closed ? admission("closed") : safety("verified-write-required"));
        assert.deepEqual(lab.inspect().memory, expected);
    }
});

test("C1/C6: neither an interrupted nor an uncertain program allows restoration", async t => {
    for (const scenario of ["before-write", "partial-write", "lost-ack", "reserved-mismatch"]) {
        const lab = await open(t);
        const { backup, receipt } = await program(lab, scenario);
        const stopped = lab.inspect();
        assert.equal(receipt.verified, false);
        await assert.rejects(lab.reviewRestore(backup), scenario === "before-write"
            ? safety("verified-write-required") : admission("closed"));
        assert.deepEqual(lab.inspect(), stopped);
    }
});

test("C5/C6: pre-restore stop leaves all bytes alone and requires new consent", async t => {
    const lab = await open(t);
    const { consent, expected, original, preserved } = await program(lab);
    const key = await consent("before-write");
    const result = await lab.restore(key);
    assert.equal(result.status, "unchanged");
    assert.equal(result.phase, "restore");
    assert.equal(result.attempted, 0);
    assert.equal(result.compared, 0);
    assert.equal(lab.inspect().reads, 2);
    assert.deepEqual(lab.inspect().memory, expected);
    await assert.rejects(lab.restore(key), safety("invalid-grant"));
    await preserved();
    assert.ok((await lab.restore(await consent())).verified);
    assert.deepEqual(lab.inspect().memory, original);
});

for (const [scenario, phase, code, identifies, reads] of [
    ["partial-write", "restore", "interrupted", 2, 2],
    ["lost-ack", "restore", "acknowledgement-lost", 2, 2],
    ["dropped-write", "verify", "byte-mismatch", 3, 3],
    ["reserved-mismatch", "verify", "byte-mismatch", 3, 3],
    ["invalid-channel", "verify", "invalid-configuration", 3, 3],
    ["wrong-identity", "readback", "invalid-identity", 3, 2],
    ["bad-checksum", "readback", "invalid-integrity", 3, 3],
    ["truncated", "readback", "disconnected", 3, 3],
    ["disconnect", "readback", "disconnected", 3, 3],
    ["timeout", "readback", "timeout", 3, 2],
]) {
    test("C5/C6: uncertain restoration stops without retry · " + scenario, async t => {
        const lab = await open(t);
        const { expected, original, count, consent, backup, preserved } = await program(lab);
        const key = await consent(scenario);
        const result = await lab.restore(key);
        assert.deepEqual(result, {
            operation: "simulate-restore", status: "uncertain", phase, code, verified: false,
            simulationOnly: true, automaticRetry: false, automaticRecovery: false,
            currentDigest: digest(backup, expected), candidateDigest: digest(backup, original),
            revision: 2, planned: count, attempted: scenario === "partial-write" ? 1 : count,
            acknowledged: phase === "restore" ? 0 : count, compared: code === "byte-mismatch" ? 3328 : 0,
        });
        const partial = expected.slice();
        partial[128] = original[128];
        const actual = scenario === "partial-write" ? partial : scenario === "dropped-write" ? expected : original;
        const stopped = lab.inspect();
        assert.deepEqual(stopped.memory, actual);
        assert.equal(stopped.last, result);
        assert.ok(Object.isFrozen(result));
        assert.equal(stopped.closed, true);
        assert.equal(stopped.busy, false);
        assert.equal(stopped.identifies, identifies);
        assert.equal(stopped.reads, reads);
        for (const op of [lab.restore(key), lab.execute(key), lab.capture(approve),
            lab.reviewRestore(backup), lab.review(backup), lab.prepareEncoding(changes)]) {
            await assert.rejects(op, admission("closed"));
        }
        await lab.cancel();
        await preserved();
        assert.deepEqual(lab.inspect(), stopped);
    });
}

test("C5/C6: concurrent actions fail and cancellation during readback cannot report success", async t => {
    const lab = await open(t);
    const { backup, consent, original, preserved } = await program(lab);
    const key = await consent("timeout");
    const running = lab.restore(key);
    assert.ok(lab.inspect().busy);
    assert.deepEqual(lab.inspect().memory, original);
    const attempts = [lab.execute(key), lab.restore(key), lab.reviewRestore(backup),
        lab.review(backup), lab.capture(approve), lab.prepareEncoding(changes)];
    await Promise.all(attempts.map(promise => assert.rejects(promise, admission("busy"))));
    await lab.cancel();
    const receipt = await running;
    assert.equal(receipt.status, "uncertain");
    assert.equal(receipt.code, "disconnected");
    assert.equal(receipt.verified, false);
    assert.equal(receipt.compared, 0);
    assert.ok(lab.inspect().closed);
    await preserved();
});
