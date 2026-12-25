import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createConnectionController } from "./serial-lab/controller.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { encodeBackup } from "./serial-lab/device-image-backup.mjs";
import { createDriverRegistry } from "./serial-lab/driver.mjs";
import { labDriver, labRegistry } from "./serial-lab/lab-drivers.mjs";
import { interpretSim01 } from "./serial-lab/rl-sim-01-decoder.mjs";
import { sim01Encoding } from "./serial-lab/rl-sim-01-encoder.mjs";
import { createSimulator } from "./serial-lab/simulator.mjs";
import { createVirtualRadio, identity } from "./serial-lab/virtual-radio.mjs";

const metadata = {
    ...identity, format: "radio-loadout-device-image", version: 1, driver: "rl-sim-01",
    interfaceVersion: 1, imageVersion: 1, length: 3328,
    capturedAt: "2026-01-01T00:00:00.000Z", algorithm: "SHA-256",
};
const fixture = () => createVirtualRadio().snapshot();
const changes = (...operations) => ({ version: 1, operations });
const setting = (id, value) => ({ op: "setting", id, value });
const update = (index, fields) => ({ op: "update", index, fields });
const populate = (index, fields) => ({ op: "populate", index, fields });
const clear = (index) => ({ op: "clear", index });
const none = { mode: "None", value: null };
const ct = (value) => ({ mode: "CTCSS", value });
const dcs = (digits) => ({ mode: "DCS", value: Number(digits), digits, polarity: null });
const listen = {
    name: "ABCDEFGH", mode: "NFM", receive_frequency_hz: 0xffffffff, transmit_frequency_hz: null,
    scanIncluded: false, receive_tone: dcs("000"),
};
const rename = changes(update(0, { name: "NEW" }));
const encode = (request, bytes = fixture()) => labDriver.image.encode({ metadata, bytes }, request);
const file = async (bytes = fixture(), target = metadata) =>
    new File([(await encodeBackup(target, bytes)).file], "test.rlimage");
const confirm = (review) => review.approve();

async function workspace(registry = labRegistry) {
    const ws = createImageWorkspace(registry);
    await ws.importFile(await file());
    return ws;
}

// Independent checksum for expected results and intentionally defective encoders.
function seal(bytes) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < 3324; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193);
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(3324, hash >>> 0, true);
    return bytes;
}

function unusual() {
    const b = fixture();
    b.fill(234, 120, 128);
    b.fill(147, 134, 192);
    b.fill(176, 3264, 3324);
    for (let offset = 192; offset < 3264; offset += 24) {
        if (b[offset] === 0) b.fill(255, offset + 1, offset + 24);
        b[offset + 1] |= 0xac;
        b.set([29, 193], offset + 22);
    }
    b.set([255, 127], 202); // Valid stored CTCSS outside the universal range.
    return seal(b);
}

test("no-op round trips preserve the PR #22 fixture, opaque data and unmappable tones", async () => {
    assert.equal(createHash("sha256").update(fixture()).digest("hex"),
        "d2897325f730cb72907e49f7fca96153c4f808f0dfe7971e787127bc05b7898c");
    for (const bytes of [fixture(), unusual()]) {
        for (const request of [changes(), changes(update(0, { name: "SIM A" }), setting("squelch", 3))]) {
            const result = await encode(request, bytes);
            assert.deepEqual(result.bytes, bytes);
            assert.notEqual(result.bytes.buffer, bytes.buffer);
            assert.equal(result.changed, 0);
        }
    }
});

for (const [i, [id, values]] of Object.entries({
    squelch: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], brightness: [0, 1, 2, 3, 4],
    backlightSeconds: [0, 5, 15, 30], keypadSound: [false, true], scan: ["pause", "skip", "stop"],
    batterySaver: [false, true],
}).entries()) {
    test("typed setting changes only its own index and integrity bytes: " + id, async () => {
        for (const [index, value] of values.entries()) {
            const expected = unusual();
            expected[128 + i] = index;
            const result = await encode(changes(setting(id, value)), unusual());
            assert.deepEqual(result.bytes, seal(expected));
            assert.equal(result.decoded.settings[i].value, value);
            assert.match(result.decoded.findings.join(" "), /outside the universal/);
        }
    });
}

test("combined edits at both ends preserve unrequested flags, unused slots and inactive bytes", async () => {
    const source = unusual();
    const result = await encode(changes(
        update(0, { high: true, name: "A", mode: "NFM", receive_frequency_hz: 1 }),
        update(127, { scanIncluded: false, transmit_frequency_hz: 0xffffffff }),
        setting("backlightSeconds", 0)
    ), source);
    const expected = unusual();
    expected[130] = 0;
    expected.set([2, 0xaf, 1, 0, 0, 0], 192);
    expected.set([65, 0, 0, 0, 0, 0, 0, 0], 206);
    expected[3241] = 0xad;
    expected.fill(255, 3246, 3250);
    assert.deepEqual(result.bytes, seal(expected));
    assert.equal(result.changed, expected.filter((byte, i) => byte !== source[i]).length);
    assert.deepEqual(source, unusual());
});

for (const [receive, rx, transmit, tx] of [
    [dcs("023"), 0x8017, dcs("000"), 0x8000],
    [ct(0.1), 1, ct(3276.7), 32767],
    [ct(91.5), 915, dcs("777"), 0x8309],
    [none, 0, none, 0],
]) {
    test("independent RX/TX tone words " + rx + "/" + tx, async () => {
        const { bytes, decoded } = await encode(changes(update(127, {
            receive_tone: receive, transmit_tone: transmit,
        })));
        const view = new DataView(bytes.buffer);
        assert.equal(view.getUint16(3250, true), rx);
        assert.equal(view.getUint16(3252, true), tx);
        assert.deepEqual(decoded.memories[127].channel.receive_tone, receive);
        assert.deepEqual(decoded.memories[127].channel.transmit_tone, transmit);
    });
}

test("disabling preserves inactive TX metadata and enabling requires both explicit choices", async () => {
    const off = await encode(changes(update(127, { transmit_frequency_hz: null })), unusual());
    const expected = unusual();
    expected.fill(0, 3246, 3250);
    assert.deepEqual(off.bytes, seal(expected));
    assert.deepEqual(off.decoded.memories[127].inactiveTransmit, { tone: dcs("245"), power: { high: true } });
    const edited = await encode(changes(update(127, { mode: "NFM" })), off.bytes);
    for (const incomplete of [{}, { high: false }, { transmit_tone: none }]) {
        await assert.rejects(encode(changes(update(127, {
            transmit_frequency_hz: 123, ...incomplete,
        })), edited.bytes));
    }
    const on = await encode(changes(update(127, {
        transmit_frequency_hz: 123, high: false, transmit_tone: none,
    })), edited.bytes);
    assert.equal(on.decoded.memories[127].inactiveTransmit, null);
    assert.deepEqual(on.decoded.memories[127].channel.power, { high: false });
    assert.deepEqual(on.decoded.memories[127].channel.transmit_tone, none);
});

test("population initializes the active fields and clearing changes only the marker and checksum", async () => {
    const added = await encode(changes(populate(1, listen), populate(2, {
        ...listen, transmit_frequency_hz: 1, high: true, transmit_tone: ct(100.1),
    })), unusual());
    assert.deepEqual([...added.bytes.slice(216, 240)], [
        2, 252, 255, 255, 255, 255, 0, 0, 0, 0, 0, 128, 0, 0,
        65, 66, 67, 68, 69, 70, 71, 72, 29, 193,
    ]);
    assert.deepEqual(added.decoded.memories[1].inactiveTransmit, { tone: none, power: { high: false } });
    assert.equal(added.bytes[241], 253);
    assert.deepEqual(added.decoded.memories[2].channel.transmit_tone, ct(100.1));
    const cleared = await encode(changes(clear(2)), added.bytes);
    const expected = added.bytes.slice();
    expected[240] = 0;
    assert.deepEqual(cleared.bytes, seal(expected));
    assert.equal(cleared.decoded.memories[2].empty, true);
    for (const key of Object.keys(listen)) {
        const partial = { ...listen };
        delete partial[key];
        await assert.rejects(encode(changes(populate(2, partial)), cleared.bytes));
    }
});

for (const [label, requests] of Object.entries({
    envelope: [null, {}, { version: "1", operations: [] }, { version: 2, operations: [] },
        { version: 1, operations: {} }, { ...rename, offset: 42 }, changes(null), changes(["update"])],
    patch: [changes({ op: "patch", offset: 128, mask: 1 }), changes(update(0, { offset: 3 })),
        changes({ ...clear(0), fields: {} }), changes(update(0, { receive_only: true })),
        changes(update(0, { power: { high: false } })), changes(update(0, { scan_behavior: "P" }))],
    conflicts: [changes(clear(0), update(0, { high: true })), changes(clear(0), clear(0)),
        changes(setting("scan", "skip"), setting("scan", "stop")), changes(populate(4, listen)),
        changes(update(1, { mode: "NFM" })), changes(clear(1)), changes(update(0, {}))],
    locations: [-1, "0", null, 0.25, 128, NaN, true].map((index) => changes(clear(index))),
    settings: [["bad", false], ["keypadSound", 1], ["batterySaver", 0], ["squelch", false],
        ["brightness", 5], ["backlightSeconds", 2], ["scan", "Pause"], ["squelch", null],
        ["scan", { value: "skip" }]].map(([id, value]) => changes(setting(id, value))),
    channels: [{ name: " " }, { name: "" }, { name: "123456789" }, { name: "café" }, { name: "A\0" },
        { high: 1 }, { scanIncluded: 0 }, { mode: "AM" }, { name: undefined },
        { transmit_frequency_hz: null, high: false }, { transmit_frequency_hz: null, transmit_tone: none },
    ].map((fields) => changes(update(0, fields))),
    receiveOnly: [changes(update(4, { high: true })), changes(update(4, { transmit_tone: none })),
        changes(populate(1, { ...listen, high: true })), changes(populate(1, { ...listen, transmit_tone: none }))],
    frequencies: [0, -1, 0x100000000, 1.5, "1", Infinity, NaN, false].flatMap((value) =>
        ["receive_frequency_hz", "transmit_frequency_hz"].map((key) => changes(update(0, { [key]: value })))),
    tones: [null, [], { mode: "None" }, { ...none, value: false }, ct(0), ct(-1), ct(1.01), ct(3276.8),
        ct("88.5"), { ...ct(100), digits: "100" }, dcs("888"), dcs("12"), { ...dcs("001"), value: 2 },
        { ...dcs("012"), polarity: "N" }, { ...dcs("000"), unknown: {} }, { mode: "DCS", value: 23 },
    ].flatMap((value) => ["receive_tone", "transmit_tone"].map((key) => changes(update(0, { [key]: value })))),
})) {
    test("reject invalid " + label + " without even a partial edit", async () => {
        const source = unusual();
        for (const request of requests) {
            await assert.rejects(encode(request, source), (error) => typeof error.code === "string");
            assert.deepEqual(source, unusual());
        }
    });
}

test("reject holes, cycles, exotic objects, hidden keys and binary instructions", async () => {
    const fields = { name: "TEST" };
    fields.self = fields;
    const extra = Object.defineProperty({ name: "OK" }, "mask", { value: 255 });
    const hidden = Object.defineProperty({ name: "OK" }, "high", { value: true });
    for (const operations of [new Array(1), [update(0, fields)], [update(0, extra)], [update(0, hidden)],
        [update(0, new Map())], [update(0, Uint8Array.of(5))], Object.assign([clear(0)], { index: 1 })]) {
        await assert.rejects(encode({ version: 1, operations }), { code: "invalid-changes" });
    }
});

test("exact driver, interface, format, target, metadata and source integrity are mandatory", async () => {
    for (const [key, value, code] of [
        ["driver", "another", "identity-mismatch"], ["interfaceVersion", 2, "unsupported-driver"],
        ["imageVersion", 2, "unsupported-format"], ["firmware", "F", "unsupported-firmware"],
        ["manufacturer", "M", "identity-mismatch"], ["revision", "R", "identity-mismatch"],
        ["type", "Other", "identity-mismatch"], ["region", "X", "identity-mismatch"],
        ["model", "Y", "identity-mismatch"], ["capturedAt", "", "invalid-image"], ["length", 1, "invalid-image"],
    ]) {
        await assert.rejects(labDriver.image.encode({ metadata: { ...metadata, [key]: value }, bytes: fixture() },
            rename), { code });
    }
    const bad = fixture();
    bad[120] ^= 1;
    await assert.rejects(encode(rename, bad), { code: "invalid-integrity" });
    bad[192] = 7;
    await assert.rejects(encode(rename, seal(bad)), { code: "invalid-image" });
    await assert.rejects(encode(rename, new Uint16Array(1664)), { code: "invalid-image" });
});

test("nonzero view and aliased change data are captured by value once, before the first await", async () => {
    const padded = new Uint8Array(3400);
    const bytes = padded.subarray(8, 3336);
    bytes.set(fixture());
    let digits = 0, reads = 0, targets = 0;
    const tone = { mode: "DCS", value: 23, get digits() { return ++digits === 1 ? "023" : "777"; } };
    const operation = update(0, { receive_tone: tone, transmit_tone: tone });
    const operations = [operation];
    const forbidden = () => assert.fail("unexpected iterator or overridden method");
    operations[Symbol.iterator] = bytes[Symbol.iterator] = bytes.slice = forbidden;
    const target = { ...metadata, get model() { return ++targets === 1 ? "RL-SIM-01" : "Wrong"; } };
    const result = labDriver.image.encode({ metadata: target, get bytes() { reads++; return bytes; } },
        { version: 1, operations });
    padded.fill(0);
    operations.length = 0;
    operation.index = 1;
    target.firmware = "Other";
    tone.value = 777;
    const encoded = await result;
    assert.deepEqual([digits, reads, targets], [1, 1, 1]);
    assert.equal(encoded.changes.operations[0].index, 0);
    assert.throws(() => { encoded.changes.operations[0].fields.receive_tone.value = 0; }, TypeError);
    for (const key of ["receive_tone", "transmit_tone"]) {
        assert.deepEqual(encoded.decoded.memories[0].channel[key], dcs("023"));
    }
});

const forbidden = () => assert.fail("device I/O");
function register(image = {}, target = labDriver.metadata) {
    const registry = createDriverRegistry();
    registry.register({
        metadata: target, identify: forbidden, capabilities: forbidden, status: forbidden, readConfiguration: forbidden,
        image: { version: 1, validate: labDriver.image.validate, decode: interpretSim01, ...image },
    });
    return registry;
}

test("registration needs explicit, complete encoding, validation and decoding functions", async () => {
    for (const patch of [{ encoding: null }, { encoding: {} }, { encoding: { ...sim01Encoding, write: 1 } },
        { encoding: { ...sim01Encoding, plan: null } }, { encoding: { ...sim01Encoding, extra: 1 } },
        { encoding: sim01Encoding, decode: undefined }, { encoding: sim01Encoding, validate: false }]) {
        assert.throws(() => register(patch), { code: "invalid-driver" });
    }
    const ws = await workspace(register());
    assert.equal(ws.canEncode, false);
    await assert.rejects(ws.prepareEncoding(ws.encodingSource, rename), { code: "unsupported-encoder" });
    await assert.rejects(labDriver.execute({ run: forbidden }, "encodeConfiguration"), { code: "unsupported-operation" });
});

test("registration captures encoding policy, callbacks and metadata once", async () => {
    let formats = 0, policies = 0, plans = 0, writes = 0, ids = 0;
    const policy = {
        get plan() { return ++plans === 1 ? sim01Encoding.plan : forbidden; },
        get write() { return ++writes === 1 ? sim01Encoding.write : forbidden; },
    };
    const target = { ...labDriver.metadata, get id() { return ++ids === 1 ? metadata.driver : "other"; } };
    const driver = createDriverRegistry().register({
        metadata: target, identify: forbidden, capabilities: forbidden, status: forbidden, readConfiguration: forbidden,
        get image() {
            formats++;
            return { version: 1, validate: labDriver.image.validate, decode: interpretSim01,
                get encoding() { return ++policies === 1 ? policy : null; } };
        },
    });
    delete policy.write;
    target.model = "other";
    assert.ok(Object.isFrozen(driver.image));
    assert.equal((await driver.image.encode({ metadata, bytes: fixture() }, rename)).decoded.memories[0].channel.name,
        "NEW");
    assert.deepEqual([formats, policies, plans, writes, ids], [1, 1, 1, 1, 1]);
});

// Independent two-byte indicator with one editable low nibble and no memories.
test("settings-only format has its own image version, masks and semantic rules", async () => {
    const registry = register({
        version: 7, validate: (bytes) => bytes.length === 2,
        decode: (bytes) => ({
            schemaVersion: 1, settings: [{ id: "level", label: "Level", value: bytes[0] & 15 }],
            memories: null, regions: [{ offset: 0, length: 2, kind: "mixed", field: "Level" }],
            findings: [], limitations: [],
        }),
        encoding: {
            plan(source, { operations }, allow) {
                const [change] = operations;
                if (operations.length !== 1 || change.op !== "setting" || change.id !== "level" ||
                    !Number.isInteger(change.value) || change.value < 0 || change.value > 15) throw new Error("Level");
                allow(0, 1, 15);
                return { settings: [{ ...source.settings[0], value: change.value }], memories: null };
            },
            write(bytes, { operations }) {
                bytes[0] = (bytes[0] & 240) | operations[0].value;
                return bytes;
            },
        },
    }, {
        id: "indicator", interfaceVersion: 1, manufacturer: "Test", model: "Display", type: "Indicator",
        targets: [{ firmware: "F", revision: "R" }], classification: "Simulation only", configuration: true,
        operations: ["identify", "capabilities", "readConfiguration", "status"], limitations: ["Test only"],
    });
    const ws = createImageWorkspace(registry);
    await ws.importFile(await file(Uint8Array.of(0xb2, 42), {
        ...metadata, driver: "indicator", manufacturer: "Test", model: "Display", type: "Indicator",
        firmware: "F", revision: "R", imageVersion: 7, length: 2,
    }));
    await assert.rejects(ws.prepareEncoding(ws.encodingSource, rename), /Level/);
    const candidate = await ws.prepareEncoding(ws.encodingSource, changes(setting("level", 9)));
    assert.equal(candidate.decoded.memories, null);
    assert.equal(candidate.changed, 1);
    await ws.applyEncoding(candidate, { confirm });
    assert.deepEqual(ws.working().bytes, Uint8Array.of(0xb9, 42));
});

function custom(write, validate = labDriver.image.validate) {
    return register({ validate, encoding: { plan: sim01Encoding.plan, write } });
}

for (const [label, offset, bit] of [
    ["header", 0, 1], ["identity", 40, 1], ["reserved prefix", 120, 1], ["unrequested setting", 130, 1],
    ["reserved settings", 150, 1], ["mode", 192, 1], ["scan flag", 193, 2], ["unknown flag", 193, 128],
    ["same channel RX", 194, 1], ["reserved tail", 215, 1], ["neighbor slot", 217, 1], ["unknown", 3264, 1],
]) {
    test("valid checksum cannot authorize edits to " + label, async () => {
        const ws = await workspace(custom((bytes, ops) => {
            sim01Encoding.write(bytes, ops);
            bytes[offset] ^= bit;
            return seal(bytes);
        }));
        await assert.rejects(ws.prepareEncoding(ws.encodingSource, changes(update(0, { high: true }))),
            { code: "protected-change", offset });
        assert.equal(ws.candidate, null);
        assert.deepEqual(ws.working().bytes, fixture());
    });
}

for (const [label, write, code] of [
    ["incorrect checksum", (b) => { b[206] = 65; return b; }, "invalid-integrity"],
    ["omitted edit", (b) => b, "round-trip"],
    ["different valid name", (b) => { b[206] = 65; return seal(b); }, "round-trip"],
    ["malformed name", (b) => { b[206] = 255; return seal(b); }, "invalid-memory"],
    ["truncated bytes", (b) => b.subarray(1), "invalid-image"],
    ["incorrect type", () => new Uint16Array(1664), "encoding-failed"],
]) {
    test("faulty encoder rejected for " + label, async () => {
        const driver = custom(write).get(metadata.driver);
        const bytes = fixture();
        await assert.rejects(driver.image.encode({ metadata, bytes }, rename), { code });
        assert.deepEqual(bytes, fixture());
    });
}

test("invalid later operation blocks every write and a failed preparation retires the earlier proposal", async () => {
    let writes = 0;
    const ws = await workspace(custom((bytes, ops) => {
        writes++;
        return sim01Encoding.write(bytes, ops);
    }));
    const old = await ws.prepareEncoding(ws.encodingSource, rename);
    await assert.rejects(ws.prepareEncoding(ws.encodingSource, changes(clear(4), setting("keypadSound", 0))),
        { code: "invalid-setting", field: "keypadSound" });
    assert.equal(writes, 1);
    assert.equal(ws.candidate, null);
    await assert.rejects(ws.applyEncoding(old, { confirm }), { code: "stale-candidate" });
    const next = await ws.prepareEncoding(ws.encodingSource, rename);
    assert.ok(await ws.applyEncoding(next, { confirm }));
    assert.equal(writes, 2);
});

test("preparation, inspection and application never expose private buffers or alter the backup", async () => {
    let retained;
    const ws = await workspace(custom((bytes, input) => {
        const padded = new Uint8Array(bytes.length + 2);
        retained = padded.subarray(1, -1);
        retained.set(sim01Encoding.write(bytes, input));
        return retained;
    }));
    const backup = await ws.exportBackup();
    const baseline = await ws.original();
    const preview = await ws.decode("working");
    const source = ws.encodingSource;
    const request = changes(update(0, { name: "TEST" }));
    const proposal = await ws.prepareEncoding(source, request);
    request.operations[0].fields.name = "CHANGED";
    retained.fill(0);
    ws.working().bytes.fill(0);
    assert.equal(proposal.source, source);
    assert.equal(proposal.source.originalDigest, baseline.originalDigest);
    assert.deepEqual(proposal.source.metadata, baseline.metadata);
    assert.equal(proposal.changes.operations[0].fields.name, "TEST");
    assert.equal(proposal.bytes, undefined);
    assert.throws(() => { proposal.decoded.memories[0].channel.name = "NO"; }, TypeError);
    assert.throws(() => { proposal.source.revision++; }, TypeError);
    assert.deepEqual(ws.working().bytes, baseline.bytes);
    assert.equal(ws.preview, preview);
    const diff = await ws.applyEncoding(proposal, { confirm(review) {
        assert.equal(review.candidate, proposal);
        assert.equal(review.action, "apply");
        const token = review.approve();
        assert.equal(review.approve(), undefined);
        return token;
    } });
    assert.equal(diff.changed, proposal.changed);
    assert.equal(ws.revision, source.revision + 1);
    assert.equal(ws.candidate, null);
    assert.equal(ws.preview, null);
    assert.equal((await ws.decode("working")).memories[0].channel.name, "TEST");
    const again = await ws.prepareEncoding(ws.encodingSource, changes(setting("squelch", 9)));
    await ws.applyEncoding(again, { confirm });
    assert.equal((await ws.decode("working")).memories[0].channel.name, "TEST");
    assert.equal(ws.working().bytes[128], 9);
    assert.deepEqual(await ws.original(), baseline);
    assert.deepEqual(await ws.exportBackup(), backup);
    await ws.reset({ confirm });
    assert.deepEqual(ws.working().bytes, baseline.bytes);
    assert.deepEqual(await ws.exportBackup(), backup);
});

test("no Boolean, copied review, replayed token, other workspace or stale preview grants approval", async () => {
    const ws = await workspace();
    const other = await workspace();
    const review = await ws.prepareEncoding(ws.encodingSource, rename);
    const another = await other.prepareEncoding(other.encodingSource, rename);
    for (const source of [await ws.decode("original"), await ws.decode("working"),
        other.encodingSource, { ...ws.encodingSource }]) {
        await assert.rejects(ws.prepareEncoding(source, rename), { code: "stale-source" });
    }
    for (const candidate of [{ ...review }, another, ws.preview, null]) {
        await assert.rejects(ws.applyEncoding(candidate, { confirm }), { code: "stale-candidate" });
    }
    await assert.rejects(ws.applyEncoding(review, { confirm: true }), /Confirm/);
    assert.equal(await ws.applyEncoding(review, { confirm: () => true }), false);
    let retired;
    assert.equal(await ws.applyEncoding(review, { confirm(decision) { retired = decision.approve(); } }), false);
    assert.equal(await ws.applyEncoding(review, { confirm: () => retired }), false);
    assert.equal(await other.applyEncoding(another, { confirm: () => retired }), false);
    assert.deepEqual(ws.working().bytes, fixture());
    assert.deepEqual(other.working().bytes, fixture());
    await ws.applyEncoding(review, { confirm });
    await assert.rejects(ws.applyEncoding(review, { confirm }), { code: "stale-candidate" });
});

for (const [label, retire] of Object.entries({
    discard: (ws) => ws.discardEncoding(),
    supersede: (ws) => ws.prepareEncoding(ws.encodingSource, changes(clear(4))),
    reset: (ws) => ws.reset({ confirm }),
    clear: (ws) => ws.clear({ confirm }),
    identical: async (ws) => ws.importFile(await file(), { confirm }),
    replacement: async (ws) => ws.importFile(await file(unusual()), { confirm }),
    working: (ws) => ws.replaceWorking({ ...ws.working(), bytes: unusual() }),
})) {
    test("delayed approval cannot survive " + label, async () => {
        const ws = await workspace();
        const source = ws.encodingSource;
        const prepared = await ws.prepareEncoding(source, rename);
        const ready = Promise.withResolvers();
        const gate = Promise.withResolvers();
        const approval = ws.applyEncoding(prepared, { confirm(review) {
            ready.resolve(review);
            return gate.promise;
        } });
        const decision = await ready.promise;
        await assert.rejects(ws.applyEncoding(prepared, { confirm }), { code: "stale-candidate" });
        await retire(ws);
        const latest = ws.candidate;
        const revision = ws.revision;
        assert.equal(decision.approve(), undefined);
        gate.resolve(true);
        assert.equal(await approval, undefined);
        await assert.rejects(ws.applyEncoding(prepared, { confirm }), { code: "stale-candidate" });
        if (revision !== source.revision) {
            await assert.rejects(ws.prepareEncoding(source, rename), { code: "stale-source" });
        }
        assert.equal(ws.candidate, latest);
        assert.equal(ws.revision, revision);
        assert.equal(ws.pending, null);
        if (ws.status) assert.deepEqual(ws.working().bytes,
            ["replacement", "working"].includes(label) ? unusual() : fixture());
    });
}

test("mutation queued immediately after approval still retires the application before commit", async () => {
    const ws = await workspace();
    const prepared = await ws.prepareEncoding(ws.encodingSource, rename);
    let replacement;
    const result = await ws.applyEncoding(prepared, { confirm(review) {
        const token = review.approve();
        queueMicrotask(() => { replacement = ws.replaceWorking({ ...ws.working(), bytes: unusual() }); });
        return token;
    } });
    await replacement;
    assert.equal(result, undefined);
    assert.deepEqual(ws.working().bytes, unusual());
    assert.deepEqual((await ws.original()).bytes, fixture());
});

for (const fails of [false, true]) {
    for (const stage of ["source", "encoder", "candidate"]) {
        test("superseded " + stage + (fails ? " failure" : " success") + " cannot retire newer changes", async () => {
            const gate = Promise.withResolvers();
            const entered = Promise.withResolvers();
            let pause = true;
            let importing = true;
            async function delay(step, result) {
                if (pause && step === stage) {
                    pause = false;
                    entered.resolve();
                    await gate.promise;
                }
                return result;
            }
            const ws = await workspace(custom((bytes, input) =>
                delay("encoder", sim01Encoding.write(bytes, input)), (bytes) => {
                const result = labDriver.image.validate(bytes);
                // The import validates first, before the workspace exists.
                if (importing) return result;
                return delay(bytes[206] === 78 ? "candidate" : "source", result);
            }));
            importing = false;
            const previous = ws.prepareEncoding(ws.encodingSource, rename);
            await entered.promise;
            const current = await ws.prepareEncoding(ws.encodingSource, changes(clear(4)));
            if (fails) gate.reject(new Error("retired failure"));
            else gate.resolve();
            assert.equal(await previous, undefined);
            assert.equal(ws.candidate, current);
            await ws.applyEncoding(current, { confirm });
            assert.equal(ws.working().bytes[288], 0);
            assert.equal(ws.working().bytes[206], 83);
        });
    }
}

test("encoding online or after disconnect never exchanges bytes or changes the virtual device", async () => {
    const device = createVirtualRadio();
    const serial = createSimulator({ createDevice: () => device });
    serial.scenario = "radio";
    const request = serial.requestPort.bind(serial);
    const exchanges = [];
    serial.requestPort = async () => {
        const port = await request();
        const simulate = port.simulate.bind(port);
        port.simulate = (operation, fault) => {
            exchanges.push(operation);
            simulate(operation, fault);
        };
        return port;
    };
    const controller = createConnectionController(serial, { baudRate: 12345 }, () => {});
    const ws = createImageWorkspace(labRegistry);
    await controller.select();
    await controller.connect();
    await ws.capture(controller, metadata.driver);
    const before = controller.snapshot();
    await assert.rejects(labDriver.execute(controller, "encodeConfiguration"), { code: "unsupported-operation" });
    await assert.rejects(ws.prepareEncoding(ws.encodingSource, changes(clear(1))), { code: "invalid-memory" });
    const pending = await ws.prepareEncoding(ws.encodingSource, rename);
    await ws.applyEncoding(pending, { confirm });
    assert.deepEqual(controller.snapshot(), before);
    await controller.disconnect();
    const offline = await ws.prepareEncoding(ws.encodingSource, changes(setting("brightness", 4)));
    await ws.applyEncoding(offline, { confirm });
    assert.equal(controller.snapshot().state, "Closed");
    assert.deepEqual(exchanges, ["identify", "memory"]);
    assert.deepEqual(device.snapshot(), fixture());
    assert.deepEqual((await ws.original()).bytes, fixture());
    assert.equal(ws.working().bytes[129], 4);
});

test("applying a prepared candidate cannot interrupt an in-flight capture review", async () => {
    const serial = createSimulator();
    serial.scenario = "radio";
    const controller = createConnectionController(serial, { baudRate: 12345 }, () => {});
    await controller.select();
    await controller.connect();
    const ws = await workspace();
    const prepared = await ws.prepareEncoding(ws.encodingSource, rename);
    const ready = Promise.withResolvers();
    const gate = Promise.withResolvers();
    const capture = ws.capture(controller, metadata.driver, { confirm(review) {
        ready.resolve(review);
        return gate.promise;
    } });
    const review = await ready.promise;
    await assert.rejects(ws.applyEncoding(prepared, { confirm }), /in progress/);
    assert.equal(ws.pending, "capture");
    gate.resolve(review.approve());
    assert.ok(await capture);
    assert.equal(controller.snapshot().state, "Open");
    assert.equal(ws.candidate, null);
    assert.deepEqual(ws.working().bytes, fixture());
    await controller.disconnect();
});

test("final validation sees post-approval microtasks and cannot be swapped or bypassed", async () => {
    const ws = await workspace();
    const backup = await ws.exportBackup();
    const preview = await ws.decode("working");
    const source = ws.encodingSource;
    let slot = 0;
    let checks = 0;
    let token;
    const options = { validate() { checks++; return slot === 0; } };
    const candidate = await ws.prepareEncoding(source, rename, options);
    options.validate = () => true;
    assert.equal(await ws.applyEncoding(candidate, { confirm: () => true }), false);
    assert.equal(checks, 0);
    await assert.rejects(ws.applyEncoding(candidate, {
        confirm(review) {
            token = review.approve();
            queueMicrotask(() => { slot = 127; });
            return token;
        },
        validate: () => true,
    }), { code: "stale-candidate" });
    assert.equal(checks, 1);
    assert.equal(ws.candidate, null);
    assert.equal(ws.encodingSource, source);
    assert.equal(ws.preview, preview);
    assert.deepEqual(ws.working().bytes, fixture());
    assert.deepEqual(await ws.exportBackup(), backup);
    slot = 0;
    await assert.rejects(ws.applyEncoding(candidate, { confirm }), { code: "stale-candidate" });
    const fresh = await ws.prepareEncoding(source, rename, { validate: () => true });
    assert.equal(await ws.applyEncoding(fresh, { confirm: () => token }), false);
    assert.equal(ws.revision, source.revision);
    assert.ok(await ws.applyEncoding(fresh, { confirm }));
    assert.equal(ws.revision, source.revision + 1);
    assert.equal(ws.preview, null);
    assert.deepEqual(await ws.exportBackup(), backup);
});

for (const [label, validate] of Object.entries({
    false: () => false,
    missing: () => undefined,
    number: () => 1,
    string: () => "true",
    object: () => ({}),
    promise: async () => true,
    rejection: async () => { throw new Error("async rejection"); },
    thenable: () => ({ then(resolve) { resolve(true); } }),
    rejectingThenable: () => ({ then(resolve, reject) { reject(new Error("bad validator")); } }),
})) {
    test("invalid final validation retires only the approved proposal: " + label, async () => {
        const ws = await workspace();
        const source = ws.encodingSource;
        const candidate = await ws.prepareEncoding(source, rename, { validate });
        await assert.rejects(ws.applyEncoding(candidate, { confirm }), { code: "stale-candidate" });
        assert.equal(ws.encodingSource, source);
        assert.equal(ws.pending, null);
        assert.equal(ws.candidate, null);
        assert.deepEqual(ws.working().bytes, fixture());
        assert.deepEqual((await ws.original()).bytes, fixture());
    });
}

test("throwing final validation preserves the diagnostic and retires the candidate", async () => {
    const ws = await workspace();
    const error = new Error("Editor replaced");
    const candidate = await ws.prepareEncoding(ws.encodingSource, rename, { validate() { throw error; } });
    await assert.rejects(ws.applyEncoding(candidate, { confirm }), (cause) => cause === error);
    assert.equal(ws.candidate, null);
    assert.equal(ws.revision, candidate.source.revision);
    assert.deepEqual(ws.working().bytes, fixture());
});

for (const operation of ["discard", "prepare", "prepare then throw", "clear", "reset", "import", "working"]) {
    test("final validation loses ownership on " + operation, async () => {
        const ws = await workspace();
        const source = ws.encodingSource;
        const replacement = await file(unusual());
        let newer;
        let entered = 0;
        const candidate = await ws.prepareEncoding(source, rename, { validate() {
            entered++;
            switch (operation) {
                case "discard": ws.discardEncoding(); break;
                case "clear": newer = ws.clear({ confirm }); break;
                case "reset": newer = ws.reset({ confirm }); break;
                case "import": newer = ws.importFile(replacement, { confirm }); break;
                case "working": newer = ws.replaceWorking({ ...ws.working(), bytes: unusual() }); break;
                default:
                    newer = ws.prepareEncoding(source, changes(clear(4)));
                    if (operation === "prepare then throw") throw new Error("obsolete");
            }
            return true;
        } });
        const result = await ws.applyEncoding(candidate, { confirm });
        const next = await newer;
        assert.equal(entered, 1);
        assert.equal(result, undefined);
        assert.equal(ws.pending, null);
        const prepared = operation.startsWith("prepare");
        assert.equal(ws.candidate, prepared ? next : null);
        assert.equal(ws.revision, source.revision + Number(!prepared && operation !== "discard"));
        if (operation === "clear") assert.equal(ws.status, null);
        else {
            assert.deepEqual(ws.working().bytes, ["import", "working"].includes(operation) ? unusual() : fixture());
            assert.deepEqual((await ws.original()).bytes, operation === "import" ? unusual() : fixture());
        }
        if (prepared) {
            assert.ok(await ws.applyEncoding(next, { confirm }));
            assert.equal(ws.working().bytes[288], 0);
        }
    });
}

test("final validation has no private receiver, cannot reapply, and commits before the next microtask", async () => {
    const ws = await workspace();
    const source = ws.encodingSource;
    let review, recursive, observed;
    let confirmations = 0;
    let checks = 0;
    const candidate = await ws.prepareEncoding(source, rename, { validate(...args) {
        checks++;
        assert.equal(this, undefined);
        assert.deepEqual(args, []);
        assert.equal(review.approve(), undefined);
        assert.throws(() => { review.candidate.changes.operations[0].fields.name = "OTHER"; }, TypeError);
        assert.throws(() => { review.candidate = null; }, TypeError);
        ws.working().bytes.fill(0);
        recursive = assert.rejects(ws.applyEncoding(candidate, { confirm }), { code: "stale-candidate" });
        queueMicrotask(() => { observed = [ws.revision, ws.candidate, ws.working().bytes[206]]; });
        return true;
    } });
    const diff = await ws.applyEncoding(candidate, { confirm(decision) {
        confirmations++;
        review = decision;
        return decision.approve();
    } });
    await recursive;
    assert.equal(diff.changed, candidate.changed);
    assert.deepEqual([confirmations, checks], [1, 1]);
    assert.deepEqual(observed, [source.revision + 1, null, 78]);
    assert.equal(ws.revision, source.revision + 1);
    assert.equal((await ws.decode("working")).memories[0].channel.name, "NEW");
    assert.deepEqual((await ws.original()).bytes, fixture());
});
