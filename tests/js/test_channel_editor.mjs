import assert from "node:assert/strict";
import test from "node:test";
import { channelDifferences, channels, frequency, tone } from "./serial-lab/channel-draft.mjs";
import { labDriver } from "./serial-lab/lab-drivers.mjs";
import { openProgrammingSimulation } from "./serial-lab/simulated-programming.mjs";

async function session(t) {
    const sim = await openProgrammingSimulation();
    t.after(() => sim.disconnect());
    await sim.capture();
    const original = await sim.original();
    const decoded = await labDriver.image.decode(original);
    const backup = await sim.exportBackup();
    return { sim, original, decoded, backup, draft: channels(decoded.memories) };
}

test("exact simulator Hz, CTCSS precision and zero-padded DCS", () => {
    assert.equal(frequency("1"), 1);
    assert.equal(frequency("4294967295"), 0xffffffff);
    for (const input of ["", "0", "1.0", "4294967296", "1e2", " 10", "-1", "NaN"]) {
        assert.throws(() => frequency(input));
    }
    for (const input of ["50", "67.0", "88.5", "300.0"]) assert.equal(tone("CTCSS", input).value, Number(input));
    for (const input of ["0", "49.9", "300.1", "88.50", "1e2"]) assert.throws(() => tone("CTCSS", input));
    assert.deepEqual(tone("DCS", "023"), { mode: "DCS", value: 23, digits: "023", polarity: null });
    for (const input of ["","23","008","-01","888","1234"]) assert.throws(() => tone("DCS", input));
});

test("draft rejects occupied destinations and invalid names, undo coalesces to original", async t => {
    const { draft } = await session(t);
    for (const i of [-1, 0, 4, 127, 128, "1", 1.5]) assert.throws(() => draft.manage(0, "Move", i));
    for (const name of ["", " ", "x ", "Á", "123456789"]) {
        assert.throws(() => draft.save(0, { ...draft.slots[0], name }, false));
    }
    assert.equal(draft.canUndo, false);
    draft.manage(127, "Copy", 1);
    draft.manage(1, "Move", 2);
    draft.save(2, { ...draft.slots[2], name: "NEW" }, false);
    assert.equal(draft.slots[127].name, "SIM PAIR");
    assert.deepEqual(draft.operations().map(op => [op.op, op.index]), [["populate", 2]]);
    draft.manage(2, "Clear");
    assert.deepEqual(draft.operations(), []);
    for (let i = 0; i < 4; i++) draft.undo();
    assert.equal(draft.canUndo, false);
    assert.deepEqual(draft.operations(), []);
});

test("bulk edit rollback includes patches before an incompatible slot", async t => {
    const { draft } = await session(t);
    for (const i of [4, 1, 128]) {
        assert.throws(() => draft.bulk([0, i], { mode: "NFM", high: true }));
        assert.deepEqual(draft.operations(), []);
    }
    draft.bulk([0, 127], { high: false, scanIncluded: false });
    assert.deepEqual(draft.operations().map(op => op.fields), [
        { scanIncluded: false }, { scanIncluded: false, high: false },
    ]);
    draft.undo();
    assert.deepEqual(draft.operations(), []);
});

test("receive-only transition preserves inactive bytes, disabling TX edits and review ambiguity", async t => {
    const { draft, sim, original, decoded } = await session(t);
    const { high, transmit_tone, ...receive } = draft.slots[127];
    draft.save(127, { ...receive, transmit_frequency_hz: null }, false);
    const operations = draft.operations();
    assert.deepEqual(operations, [{ op: "update", index: 127, fields: { transmit_frequency_hz: null } }]);
    const result = await sim.prepareEncoding({ version: 1, operations });
    const changes = [];
    channelDifferences(decoded, result.decoded, (...args) => changes.push(args));
    assert.deepEqual(changes.map(row => row[2]), ["Receive only", "Inactive · DCS 245", "Inactive · High"]);
    await sim.applyEncoding(result, decision => decision.approve());
    const expected = original.bytes.slice(0, 3324);
    expected.fill(0, 3246, 3250);
    assert.deepEqual(sim.working().bytes.slice(0, 3324), expected);
    draft.save(127, { ...receive, transmit_tone, high }, false);
    assert.deepEqual(draft.operations(), []);
});

test("move, clear and RX-only activation round-trip to exact slot bytes", async t => {
    const { draft, sim, original, decoded, backup } = await session(t);
    draft.manage(0, "Move", 126);
    draft.manage(127, "Clear");
    draft.save(4, { ...draft.slots[4], transmit_frequency_hz: 12345678,
        transmit_tone: tone("DCS", "023"), high: true }, false);
    const result = await sim.prepareEncoding({ version: 1, operations: draft.operations() });
    const rows = [];
    channelDifferences(result.decoded, decoded, (...args) => rows.push(args));
    assert.ok(rows.some(([label, a, b]) => label === "Slot 0 name" && a === "—" && b === "SIM A"));
    assert.ok(rows.some(([label, a, b]) => label === "Slot 126 occupancy" && a === "Populated" && b === "Empty"));
    await sim.applyEncoding(result, decision => decision.approve());
    const expected = original.bytes.slice(0, 3324);
    expected.set(expected.slice(192, 214), 3216);
    expected[192] = expected[3240] = 0;
    expected[289] |= 1;
    new DataView(expected.buffer).setUint32(294, 12345678, true);
    expected.set([23, 128], 300);
    assert.deepEqual(sim.working().bytes.slice(0, 3324), expected);
    const review = await sim.review(backup);
    const receipt = await sim.execute(await sim.authorize(review, d => d.authorizeSimulatedWrite()));
    assert.equal(receipt.verified, true);
    assert.equal(receipt.compared, 3328);
    const reverse = await sim.reviewRestore(backup);
    const restored = await sim.restore(await sim.authorize(reverse, d => d.authorizeSimulatedRestore()));
    assert.equal(restored.verified, true);
    assert.deepEqual(sim.inspect().memory, original.bytes);
});

test("all 128 slots and six globals can change in one verified image", async t => {
    const { draft, sim, original, decoded, backup } = await session(t);
    for (let i = 0; i < 128; i++) {
        draft.save(i, { ...draft.slots[0], name: "SLOT" + i, receive_frequency_hz: 1000000 + i,
            receive_tone: tone("CTCSS", "88.5"), transmit_tone: tone("DCS", "007") }, !draft.slots[i]);
    }
    const operations = draft.operations();
    assert.equal(operations.length, 128);
    for (const s of decoded.settings) {
        operations.push({ op: "setting", id: s.id, value: s.supported.find(v => v !== s.value) });
    }
    const result = await sim.prepareEncoding({ version: 1, operations });
    assert.equal(result.decoded.counts.populated, 128);
    await sim.applyEncoding(result, d => d.approve());
    const bytes = sim.working().bytes;
    assert.deepEqual(bytes.slice(0, 128), original.bytes.slice(0, 128));
    assert.deepEqual(bytes.slice(134, 192), original.bytes.slice(134, 192));
    assert.deepEqual(bytes.slice(3264, 3324), original.bytes.slice(3264, 3324));
    for (let i = 0; i < 128; i++) {
        const start = 192 + 24 * i;
        assert.equal(bytes[start + 1] & 252, original.bytes[start + 1] & 252);
        assert.deepEqual(bytes.slice(start + 22, start + 24), original.bytes.slice(start + 22, start + 24));
        assert.equal(result.decoded.memories[i].channel.name, "SLOT" + i);
    }
    const write = await sim.authorize(await sim.review(backup), d => d.authorizeSimulatedWrite());
    assert.equal((await sim.execute(write)).verified, true);
    const restore = await sim.authorize(await sim.reviewRestore(backup), d => d.authorizeSimulatedRestore());
    assert.equal((await sim.restore(restore)).compared, 3328);
    assert.deepEqual(sim.inspect().memory, original.bytes);
});
