import assert from "node:assert/strict";
import test from "node:test";
import { createDriverRegistry } from "./serial-lab/driver.mjs";
import { labDriver, labRegistry } from "./serial-lab/lab-drivers.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { encodeBackup } from "./serial-lab/device-image-backup.mjs";
import { createVirtualRadio } from "./serial-lab/virtual-radio.mjs";

const metadata = {
    format: "radio-loadout-device-image", version: 1, driver: "rl-sim-01", interfaceVersion: 1,
    manufacturer: "Radio Loadout Simulation", model: "RL-SIM-01", firmware: "SIM-1.0",
    revision: "SIM-A", type: "Virtual analog handheld", imageVersion: 1, length: 3328,
    capturedAt: "2026-01-01T00:00:00.000Z", algorithm: "SHA-256",
};
const fixture = () => createVirtualRadio().snapshot();
const confirm = (review) => review.approve();
const decode = (bytes, patch) => labDriver.image.decode({ metadata: { ...metadata, ...patch }, bytes });
const backup = async (target, bytes) => new File([(await encodeBackup(target, bytes)).file], "test.rlimage");

// Independently seal test images so malformed fields reach the relevant check.
function image(edit) {
    const bytes = Buffer.from(fixture());
    edit(bytes);
    let hash = 0x811c9dc5;
    for (let i = 0; i < 3324; i++) hash = Math.imul(hash ^ bytes[i], 0x1000193);
    bytes.writeUInt32LE(hash >>> 0, 3324);
    return bytes;
}

const none = { mode: "None", value: null };
test("the three fixture channels match universal values without inventing missing data", async () => {
    const { counts, memories, limitations } = await decode(fixture());
    assert.deepEqual(counts, { capacity: 128, populated: 3, empty: 125 });
    assert.deepEqual(memories.filter((item) => !item.empty).map((item) => item.index), [0, 4, 127]);
    assert.deepEqual(memories[0].channel, {
        name: "SIM A", mode: "FM", receive_frequency_hz: 11000001, transmit_frequency_hz: 11000001,
        receive_only: false, receive_tone: none, transmit_tone: none, power: { high: false }, scan_behavior: "",
    });
    assert.deepEqual(memories[4].channel, {
        name: "SIM RX", mode: "NFM", receive_frequency_hz: 22000002, transmit_frequency_hz: null,
        receive_only: true, receive_tone: { mode: "DCS", value: 123, digits: "123", polarity: null },
        transmit_tone: null, power: null, scan_behavior: "S",
    });
    assert.deepEqual(memories[4].inactiveTransmit, { tone: none, power: { high: false } });
    assert.deepEqual(memories[127].channel, {
        name: "SIM PAIR", mode: "FM", receive_frequency_hz: 33000003, transmit_frequency_hz: 44000004,
        receive_only: false, receive_tone: { mode: "CTCSS", value: 91.5 },
        transmit_tone: { mode: "DCS", value: 245, digits: "245", polarity: null },
        power: { high: true }, scan_behavior: "",
    });
    assert.match(limitations.join(" "), /polarity is unknown/);
    assert.deepEqual([memories[0].scanIncluded, memories[4].scanIncluded, memories[127].scanIncluded],
        [true, false, true]);
});

test("default typed settings come from the six actual indices", async () => {
    const { settings } = await decode(fixture());
    assert.deepEqual(settings.map(({ id, rawIndex, value }) => [id, rawIndex, value]), [
        ["squelch", 3, 3], ["brightness", 2, 2], ["backlightSeconds", 2, 15],
        ["keypadSound", 1, true], ["scan", 0, "pause"], ["batterySaver", 0, false],
    ]);
});

for (const [i, [id, values]] of Object.entries({
    squelch: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], brightness: [0, 1, 2, 3, 4],
    backlightSeconds: [0, 5, 15, 30], keypadSound: [false, true], scan: ["pause", "skip", "stop"],
    batterySaver: [false, true],
}).entries()) {
    test("all stored indices and first invalid index for " + id, async () => {
        for (const [rawIndex, value] of values.entries()) {
            const result = await decode(image((b) => { b[128 + i] = rawIndex; }));
            assert.deepEqual(result.settings[i].supported, values);
            assert.equal(result.settings[i].value, value);
            assert.equal(result.settings[i].rawIndex, rawIndex);
            assert.equal(result.memories[0].channel.scan_behavior, "");
        }
        await assert.rejects(decode(image((b) => { b[128 + i] = values.length; })),
            { code: "invalid-image", field: id });
    });
}

for (const full of [false, true]) {
    test("all 128 positions in a completely " + (full ? "populated" : "empty") + " image", async () => {
        const bytes = image((b) => {
            b.fill(255, 192, 3264);
            for (let index = 0; index < 128; index++) {
                const offset = 192 + index * 24;
                b[offset] = full ? 2 : 0;
                if (!full) continue;
                b.writeUInt32LE(0xfedcba00 + index, offset + 2);
                b.writeUInt32LE(1, offset + 6);
                b.writeUInt16LE(0x8017, offset + 10);
                b.writeUInt16LE(1001, offset + 12);
                b.write("FULLNAME", offset + 14);
            }
        });
        const { counts, memories } = await decode(bytes);
        assert.deepEqual(counts, { capacity: 128, populated: full ? 128 : 0, empty: full ? 0 : 128 });
        for (let i = 0; i < 128; i++) {
            const item = memories[i];
            assert.equal(item.index, i);
            assert.equal(item.offset, 192 + 24 * i);
            assert.equal(item.length, 24);
            assert.equal(item.empty, !full);
            if (!full) {
                assert.equal(item.channel, undefined);
                assert.equal(item.unknownFlags, undefined);
                continue;
            }
            assert.equal(item.channel.name, "FULLNAME");
            assert.equal(item.channel.receive_frequency_hz, 0xfedcba00 + i);
            assert.equal(item.channel.transmit_frequency_hz, 1);
            assert.deepEqual(item.channel.receive_tone, { mode: "DCS", value: 23, digits: "023", polarity: null });
            assert.deepEqual(item.channel.transmit_tone, { mode: "CTCSS", value: 100.1 });
            assert.equal(item.unknownFlags, 252);
        }
    });
}

test("receive-only preserves inactive TX data, including code 000, without activating it", async () => {
    const bytes = image((b) => {
        b[289] = 1;
        b.writeUInt16LE(0x8000, 300);
        b.writeUInt16LE(499, 298);
    });
    const { memories, findings } = await decode(bytes);
    assert.deepEqual(memories[4].inactiveTransmit, {
        tone: { mode: "DCS", value: 0, digits: "000", polarity: null }, power: { high: true },
    });
    assert.equal(memories[4].channel.transmit_tone, null);
    assert.equal(memories[4].channel.power, null);
    assert.equal(memories[4].channel.receive_tone.value, 49.9);
    assert.match(findings.join(" "), /Slot 4 receive_tone.*CTCSS/);
});

test("every byte is accounted for and arbitrary reserved, unused and unknown contents survive", async () => {
    const bytes = image((b) => {
        b.fill(75, 120, 128);
        b.fill(174, 134, 192);
        b[193] = 0x82;
        b.fill(0xfe, 214, 216);
        b.fill(0xff, 217, 240);
        b.fill(0xcc, 3264, 3324);
    });
    const workspace = createImageWorkspace(labRegistry);
    const file = await backup(metadata, bytes);
    await workspace.importFile(file);
    for (const role of ["original", "working"]) {
        const { regions, memories, findings } = await workspace.decode(role);
        const kinds = [];
        for (const { offset, length, kind } of regions) {
            assert.equal(offset, kinds.length);
            kinds.push(...Array(length).fill(kind));
        }
        assert.equal(kinds.length, 3328);
        assert.deepEqual(kinds.slice(120, 128), Array(8).fill("reserved"));
        assert.deepEqual(kinds.slice(134, 192), Array(58).fill("reserved"));
        assert.equal(kinds[193], "mixed");
        assert.equal(memories[0].unknownFlags, 128);
        assert.equal(memories[0].channel.power.high, false);
        assert.equal(memories[0].scanIncluded, true);
        assert.match(findings.join(" "), /Unknown flag/);
        assert.deepEqual(kinds.slice(214, 216), ["reserved", "reserved"]);
        assert.deepEqual(kinds.slice(217, 240), Array(23).fill("unused"));
        assert.deepEqual(kinds.slice(3264, 3324), Array(60).fill("unknown"));
        assert.deepEqual(kinds.slice(3324), Array(4).fill("integrity"));
        assert.deepEqual(Buffer.from(workspace.working().bytes), bytes);
        assert.deepEqual(Buffer.from((await workspace.original()).bytes), bytes);
        assert.deepEqual(await workspace.exportBackup(), new Uint8Array(await file.arrayBuffer()));
    }
});

for (const [number, [field, edit, code = "invalid-image", slot]] of [
    ["header", (b) => { b[7] = 23; }], ["imageVersion", (b) => { b[5] = 5; }],
    ["manufacturer", (b) => { b[8] = 0xff; }], ["model", (b) => { b[55] = 65; }],
    ["firmware", (b) => { b[62] = 49; }, "unsupported-firmware"],
    ["revision", (b) => { b[76] = 66; }, "invalid-identity"],
    ["type", (b) => { b[88] = 0; }],
    ["mode", (b) => { b[3240] = 3; }, "invalid-image", 127],
    ["receive_frequency_hz", (b) => b.writeUInt32LE(0, 3242), "invalid-memory", 127],
    ["name", (b) => { b[206] = 0x7f; }, "invalid-memory", 0],
    ["name", (b) => { b[213] = 65; }, "invalid-memory", 0],
    ["name", (b) => b.fill(0, 206, 214), "invalid-memory", 0],
    ["receive_tone", (b) => b.writeUInt16LE(0x8000 | 89, 298), "invalid-memory", 4],
    ["transmit_tone", (b) => b.writeUInt16LE(0xffff, 3252), "invalid-memory", 127],
    ["transmit_tone", (b) => b.writeUInt16LE(0x8000 | 888, 300), "invalid-memory", 4],
].entries()) {
    test("valid checksum cannot mask " + field + " corruption (case " + (number + 1) + ")", async () => {
        await assert.rejects(decode(image(edit)), { code, field, ...(slot === undefined ? {} : { slot }) });
    });
}

test("size, checksum, identity, driver and format failures are distinct", async () => {
    for (const length of [3327, 3329]) {
        await assert.rejects(decode(new Uint8Array(length), { length }), { code: "invalid-image" });
    }
    const bad = fixture();
    bad[333] ^= 4;
    await assert.rejects(decode(bad), { code: "invalid-integrity" });
    for (const [patch, code] of [
        [{ length: 4 }, "invalid-image"], [{ driver: "other" }, "identity-mismatch"],
        [{ interfaceVersion: 2 }, "unsupported-driver"], [{ imageVersion: 2 }, "unsupported-format"],
        [{ model: "B" }, "identity-mismatch"], [{ revision: "B" }, "identity-mismatch"],
        [{ region: "X" }, "identity-mismatch"], [{ firmware: "Y" }, "unsupported-firmware"],
    ]) await assert.rejects(decode(fixture(), patch), { code });
});

test("a changing metadata getter and hostile byte subview are captured once before any await", async () => {
    const view = Buffer.alloc(3336).subarray(4, 3332);
    view.set(fixture());
    view[Symbol.iterator] = view.slice = view.subarray = () => assert.fail("overridden copy");
    let reads = 0;
    let models = 0;
    const pending = labDriver.image.decode({
        get bytes() { reads++; return view; },
        metadata: { ...metadata, get model() { return ++models === 1 ? "RL-SIM-01" : "wrong"; } },
    });
    view.fill(0);
    const result = await pending;
    assert.equal(reads, 1);
    assert.equal(models, 1);
    assert.equal(result.memories[127].channel.name, "SIM PAIR");
});

test("working and original previews are immutable, revision-bound and independent across workspaces", async () => {
    const left = createImageWorkspace(labRegistry);
    const right = createImageWorkspace(labRegistry);
    const file = await backup(metadata, fixture());
    await left.importFile(file);
    await right.importFile(file);
    const first = await left.decode("original");
    const other = await right.decode("original");
    assert.equal(first.schemaVersion, 1);
    assert.equal(first.status, "decoded");
    assert.equal(first.role, "original");
    assert.equal(first.source, "import");
    assert.equal(first.revision, left.revision);
    assert.notEqual(first.workspace, other.workspace);
    assert.deepEqual(first.metadata, metadata);
    for (const item of [first, first.metadata, first.memories, first.memories[4].inactiveTransmit.power,
        first.memories[127].channel.transmit_tone, first.settings[1], first.settings[1].supported, first.regions[0]]) {
        assert.throws(() => { item.value = 5; }, TypeError);
    }
    const changed = image((bytes) => { bytes[128] = 8; });
    await left.replaceWorking({ ...left.working(), bytes: changed });
    assert.equal(left.preview, null);
    const second = await left.decode("working");
    assert.equal(second.settings[0].value, 8);
    assert.equal(second.workspace, first.workspace);
    assert.equal(second.revision, first.revision + 1);
    assert.equal(second.originalDigest, first.originalDigest);
    assert.equal(second.role, "working");
    assert.equal((await left.decode("original")).settings[0].value, 3);
    assert.deepEqual(Buffer.from(left.working().bytes), changed);
    await left.reset({ confirm });
    assert.equal(left.preview, null);
    assert.equal((await left.decode("working")).settings[0].value, 3);
    left.clearPreview();
    assert.equal(left.preview, null);
    assert.deepEqual(left.working().bytes, fixture());
    assert.equal(right.preview, other);
});

test("invalid working channel cannot publish a partial preview or damage either image", async () => {
    const ws = createImageWorkspace(labRegistry);
    await ws.importFile(await backup(metadata, fixture()));
    const bad = image((b) => b.writeUInt32LE(0, 3242));
    await ws.replaceWorking({ ...ws.working(), bytes: bad });
    await ws.decode("original");
    await assert.rejects(ws.decode("working"), { code: "invalid-memory", slot: 127 });
    assert.equal(ws.preview, null);
    assert.deepEqual(Buffer.from(ws.working().bytes), bad);
    assert.deepEqual((await ws.original()).bytes, fixture());
    await assert.rejects(ws.decode("export"), RangeError);
});

// A single-byte, settings-only format. Entering a connected operation is always a failure.
const dial = { ...metadata, driver: "dial", manufacturer: "Test", model: "Dial", region: "Lab",
    type: "Indicator", firmware: "D", revision: "A", imageVersion: 7, length: 1 };
function interpret(bytes) {
    return {
        schemaVersion: 1, memories: null, findings: [], limitations: ["No memories"],
        settings: [{ id: "level", label: "Level", value: bytes[0] }],
        regions: [{ offset: 0, length: 1, kind: "interpreted", field: "Level" }],
    };
}
const offlineOnly = () => assert.fail("device I/O");
function dialRegistry(image = {}) {
    const registry = createDriverRegistry();
    registry.register({
        metadata: {
            id: "dial", interfaceVersion: 1, manufacturer: "Test", model: "Dial", type: "Indicator",
            classification: "Simulation only", limitations: ["Test"], configuration: true,
            operations: ["identify", "capabilities", "readConfiguration"],
            targets: [{ firmware: "D", revision: "A", region: "Lab" }],
        },
        identify: offlineOnly, capabilities: offlineOnly, readConfiguration: offlineOnly,
        image: { version: 7, validate: (bytes) => bytes.length === 1, ...image },
    });
    return registry;
}

test("a different offline format needs neither analog memories nor a serial controller", async () => {
    const registry = dialRegistry({ decode: interpret });
    const ws = createImageWorkspace(registry);
    await ws.importFile(await backup(dial, Uint8Array.of(9)));
    assert.equal(ws.canDecode, true);
    const data = await ws.decode("original");
    assert.equal(data.counts, null);
    assert.equal(data.memories, null);
    assert.equal(data.settings[0].value, 9);
    assert.equal(data.metadata.imageVersion, 7);
    assert.equal(data.schemaVersion, 1);
    await assert.rejects(registry.get("dial").execute(null, "decodeConfiguration"), { code: "unsupported-operation" });
});

test("missing and invalid codecs cannot trigger device I/O", async () => {
    for (const value of [true, {}, null, undefined]) {
        assert.throws(() => dialRegistry({ decode: value }), { code: "invalid-driver" });
    }
    const ws = createImageWorkspace(dialRegistry());
    await ws.importFile(await backup(dial, Uint8Array.of(1)));
    assert.equal(ws.canDecode, false);
    await assert.rejects(ws.decode("working"), { code: "unsupported-decoder" });
    assert.equal(ws.preview, null);
    assert.equal(ws.working().bytes[0], 1);
});

test("codec results cannot expose shared, mutable or changing values", async () => {
    const output = interpret([2]);
    output.settings.push({ id: "other", label: "Other", value: 2 });
    const shared = { get units() { return ++unitReads === 1 ? "levels" : "changed"; } };
    let unitReads = 0;
    for (const item of output.settings) item.extra = shared;
    let reads = 0;
    Object.defineProperty(output.settings[0], "value", { get() { return ++reads === 1 ? 2 : 1; } });
    output.settings[Symbol.iterator] = () => assert.fail("iterator");
    const driver = dialRegistry({ decode: () => output }).get("dial");
    const result = await driver.image.decode({ metadata: dial, bytes: Uint8Array.of(2) });
    output.settings[0].id = "changed";
    assert.deepEqual(result.settings[0], { id: "level", label: "Level", value: 2, extra: { units: "levels" } });
    assert.equal(result.settings[1].extra.units, "levels");
    assert.equal(unitReads, 1);
    assert.equal(reads, 1);
});

for (const [label, damage] of [
    ["unsupported schema", (r) => { r.schemaVersion = 2; }],
    ["partial byte accounting", (r) => { r.regions = []; }],
    ["foreign memory location", (r) => { r.memories = [{ index: "A", offset: 1, length: 1, empty: true }]; }],
    ["duplicate setting", (r) => r.settings.push(r.settings[0])],
    ["type confusion", (r) => { r.settings[0].supported = [true]; }],
    ["mutable extension", (r) => { r.settings[0].extra = new Uint8Array(4); }],
    ["sparse output", (r) => { r.settings.length++; }],
    ["cycle", (r) => { r.settings[0].extra = r; }],
    ["mutated bytes", (_, b) => { b[0]++; }],
]) {
    test("codec contract rejects " + label, async () => {
        const driver = dialRegistry({ decode(bytes) {
            const result = interpret(bytes);
            damage(result, bytes);
            return result;
        } }).get("dial");
        await assert.rejects(driver.image.decode({ metadata: dial, bytes: Uint8Array.of(1) }),
            { code: label === "unsupported schema" ? "unsupported-schema" : "invalid-configuration" });
    });
}

for (const action of ["clear", "reset", "replace working", "identical import", "different import", "clear preview",
    "newer success", "newer failure"]) {
    test(action + " retires an outstanding decode, including late failures", async () => {
        const gate = Promise.withResolvers();
        const started = Promise.withResolvers();
        const error = new Error("latest", { cause: new Error("codec") });
        let first = true;
        const ws = createImageWorkspace(dialRegistry({ decode(bytes) {
            if (first) {
                first = false;
                started.resolve();
                return gate.promise;
            }
            if (action === "newer failure") throw error;
            return interpret(bytes);
        } }));
        const file = await backup(dial, Uint8Array.of(5));
        await ws.importFile(file);
        const old = ws.decode("original");
        await started.promise;
        let expected = null;
        switch (action) {
            case "clear": await ws.clear({ confirm }); break;
            case "reset": await ws.reset(); break;
            case "replace working": await ws.replaceWorking({ ...ws.working(), bytes: Uint8Array.of(8) }); break;
            case "identical import": await ws.importFile(file, { confirm }); break;
            case "different import": await ws.importFile(await backup(dial, Uint8Array.of(7)), { confirm }); break;
            case "clear preview": ws.clearPreview(); break;
            case "newer success": expected = await ws.decode("working"); break;
            case "newer failure": await assert.rejects(ws.decode("working"), (e) => e === error); break;
        }
        if (expected) gate.reject(new Error("retired"));
        else gate.resolve(interpret([5]));
        assert.equal(await old, undefined);
        assert.equal(ws.preview, expected);
    });
}

test("a delayed validator failure cannot replace a newer result, active causes propagate intact", async () => {
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    const error = new Error("validation", { cause: new Error("reason") });
    let count = 0;
    const ws = createImageWorkspace(dialRegistry({ decode: interpret, validate() {
        count++;
        if (count === 2) {
            started.resolve();
            return gate.promise;
        }
        if (count === 4) throw error;
        return true;
    } }));
    await ws.importFile(await backup(dial, Uint8Array.of(1)));
    const old = ws.decode("working");
    await started.promise;
    const latest = await ws.decode("original");
    gate.reject(error);
    assert.equal(await old, undefined);
    assert.equal(ws.preview, latest);
    await assert.rejects(ws.decode("working"), (e) => e === error && e.cause.message === "reason");
    assert.equal(ws.preview, null);
});

test("registration captures the declared codec once even if a getter removes itself", async () => {
    const unused = () => assert.fail("I/O");
    function register(value) {
        return createDriverRegistry().register({
            metadata: labDriver.metadata, identify: unused, capabilities: unused, status: unused,
            readConfiguration: unused,
            image: {
                version: 1, validate: labDriver.image.validate,
                get decode() {
                    delete this.decode;
                    return value;
                },
            },
        });
    }
    assert.throws(() => register(true), { code: "invalid-driver" });
    const registered = register(() => ({
        schemaVersion: 1, settings: [], findings: [], limitations: [], memories: null,
        regions: [{ offset: 0, length: 3328, kind: "unknown", field: "Opaque" }],
    }));
    assert.equal((await registered.image.decode({ metadata, bytes: fixture() })).memories, null);
});

test("a deferred validator cannot retain or change the decode input", async () => {
    let retained;
    const gate = Promise.withResolvers();
    const driver = dialRegistry({ decode: interpret, validate(bytes) {
        retained = bytes;
        return gate.promise;
    } }).get("dial");
    const source = Uint8Array.of(9);
    const task = driver.image.decode({ metadata: dial, bytes: source });
    source.fill(1);
    assert.equal(retained[0], 9);
    gate.resolve(true);
    const result = await task;
    retained.fill(2);
    assert.equal(result.settings[0].value, 9);

    const mutating = dialRegistry({ decode: offlineOnly, validate(bytes) {
        bytes[0] = 8;
        return true;
    } }).get("dial");
    await assert.rejects(mutating.image.decode({ metadata: dial, bytes: source }), { code: "invalid-image" });
    assert.equal(source[0], 1);
});

test("alternative memory references can be named and have no analog channel", async () => {
    const driver = dialRegistry({ decode(bytes) {
        return { ...interpret(bytes), limitations: [], memories: [
            { index: "Bank A", offset: 0, length: 1, empty: false, indicator: bytes[0] },
        ] };
    } }).get("dial");
    const data = await driver.image.decode({ metadata: dial, bytes: Uint8Array.of(3) });
    assert.deepEqual(data.counts, { capacity: 1, populated: 1, empty: 0 });
    assert.equal(data.memories[0].indicator, 3);
    assert.equal(data.memories[0].index, "Bank A");
    assert.equal(data.memories[0].channel, undefined);
});

async function codecWorkspace(edit) {
    const registry = createDriverRegistry();
    registry.register({
        metadata: labDriver.metadata, identify: offlineOnly, capabilities: offlineOnly,
        status: offlineOnly, readConfiguration: offlineOnly,
        image: { ...labDriver.image, async decode(bytes, target) {
            const data = structuredClone(await labDriver.image.decode({ bytes, metadata: target }));
            await edit(data.memories);
            return data;
        } },
    });
    const ws = createImageWorkspace(registry);
    await ws.importFile(await backup(metadata, fixture()));
    return ws;
}

test("null CTCSS cannot publish, damage either image or prevent a fresh preview", async () => {
    let invalid = false;
    const ws = await codecWorkspace((records) => {
        if (invalid) records[127].channel.receive_tone.value = null;
    });
    await ws.replaceWorking({ ...ws.working(), bytes: image((b) => { b[128] = 7; }) });
    const file = await ws.exportBackup();
    const working = ws.working();
    const original = await ws.original();
    await ws.decode("original");
    invalid = true;
    await assert.rejects(ws.decode("working"), {
        code: "invalid-configuration", slot: 127, field: "receive_tone", reason: /CTCSS/,
    });
    assert.equal(ws.preview, null);
    assert.deepEqual(await ws.original(), original);
    assert.deepEqual(ws.working(), working);
    assert.deepEqual(await ws.exportBackup(), file);
    invalid = false;
    assert.equal((await ws.decode("working")).memories[127].channel.receive_tone.value, 91.5);
});

const invalidTones = [
    ["missing value", { mode: "CTCSS" }],
    ...[null, undefined, true, "91.5", NaN, Infinity, -Infinity, 0, -1, 91.55, 3276.8].map((value) =>
        ["CTCSS " + value, { mode: "CTCSS", value }]),
    ["active None", { mode: "None", value: 1 }],
    ["None digits", { ...none, digits: "000" }],
    ["CTCSS polarity", { mode: "CTCSS", value: 91.5, polarity: "N" }],
    ["unknown mode", { mode: "Other", value: null }],
    ...[null, "23", false, -1, 2.5, NaN, Infinity, -Infinity, 89, 1000].map((value) =>
        ["DCS " + value, { mode: "DCS", value, digits: String(value).padStart(3, "0"), polarity: null }]),
    ...[undefined, 23, "23", "0023", "089", "024"].map((digits) =>
        ["digits " + digits, { mode: "DCS", value: 23, digits, polarity: null }]),
    ["invalid polarity", { mode: "DCS", value: 23, digits: "023", polarity: 1 }],
];

for (const [label, value] of invalidTones) {
    test("reject malformed tone in each direction: " + label, async () => {
        for (const [slot, field] of [[0, "receive_tone"], [127, "transmit_tone"], [4, "inactiveTransmit.tone"]]) {
            const ws = await codecWorkspace((records) => {
                if (slot === 4) records[slot].inactiveTransmit.tone = value;
                else records[slot].channel[field] = value;
            });
            await assert.rejects(ws.decode("original"), { code: "invalid-configuration", slot, field, reason: /.+/ });
            assert.equal(ws.preview, null);
        }
    });
}

for (const [label, edit] of [
    ["inactive TX on transmitting memory", (m) => { m[0].inactiveTransmit = m[4].inactiveTransmit; }],
    ["invalid high flag", (m) => { m[0].channel.power.high = "yes"; }],
    ["invalid inactive high flag", (m) => { m[4].inactiveTransmit.power.high = 0; }],
    ["invalid scan", (m) => { m[0].channel.scan_behavior = "constructor"; }],
    ["inconsistent scan", (m) => { m[0].scanIncluded = false; }],
    ["blank name", (m) => { m[0].channel.name = " "; }],
]) {
    test("reject contradictory presentation data: " + label, async () => {
        const ws = await codecWorkspace(edit);
        await assert.rejects(ws.decode("original"), { code: "invalid-configuration" });
        assert.equal(ws.preview, null);
    });
}

test("tone snapshot captures changing getters once and preserves exact synthetic limits", async () => {
    let reads = 0;
    const retained = { mode: "DCS", get value() { return ++reads === 1 ? 23 : 89; }, digits: "023", polarity: null };
    const ws = await codecWorkspace((m) => { m[4].inactiveTransmit.tone = retained; });
    const result = await ws.decode("working");
    retained.digits = "999";
    const tone = result.memories[4].inactiveTransmit.tone;
    assert.equal(reads, 1);
    assert.equal(tone.value, 23);
    assert.equal(tone.digits, "023");
    assert.throws(() => { tone.value = 89; }, TypeError);
    for (const raw of [1, 32767]) {
        const data = await decode(image((b) => b.writeUInt16LE(raw, 202)));
        assert.equal(data.memories[0].channel.receive_tone.value, raw / 10);
        assert.match(data.findings.join(" "), /Slot 0 receive_tone.*CTCSS/);
    }
});

test("late malformed tone cannot clear a newer preview", async () => {
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    let first = true;
    const ws = await codecWorkspace(async (records) => {
        if (!first) return;
        first = false;
        started.resolve();
        await gate.promise;
        records[127].channel.receive_tone.value = null;
    });
    const old = ws.decode("original");
    await started.promise;
    const latest = await ws.decode("working");
    gate.resolve();
    assert.equal(await old, undefined);
    assert.equal(ws.preview, latest);
});
