import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createConnectionController } from "./serial-lab/controller.mjs";
import { createLabRegistry } from "./serial-lab/lab-drivers.mjs";
import { createSimulator } from "./serial-lab/simulator.mjs";
import { createVirtualRadio } from "./serial-lab/virtual-radio.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { compareImages, rangeLimit } from "./serial-lab/device-image-diff.mjs";
import {
    decodeBackup, encodeBackup, maxFile, maxImage, readBackup, sha256,
} from "./serial-lab/device-image-backup.mjs";

// Independent wire fixture. The literal header and digest were calculated with Python struct/hashlib.
const json = '{"format":"radio-loadout-device-image","version":1,"driver":"tiny","interfaceVersion":1,' +
    '"manufacturer":"Test","model":"A","firmware":"F","revision":"R","region":"West","imageVersion":3,' +
    '"length":3,"capturedAt":"2026-01-02T03:04:05.006Z","algorithm":"SHA-256"}';
const metadata = JSON.parse(json);
const payload = Uint8Array.of(97, 98, 99);
const digest = "a36bb779d0e7caa5c9c97d4f321b022279da11d0337bb3cedf5c5d4446b0faa1";
const fixture = Buffer.concat([Buffer.from("524c494d4147450a00010000010200000003", "hex"),
    Buffer.from(json), Buffer.from(payload), Buffer.from(digest, "hex")]);
const approve = ({ approve }) => approve();
const asFile = (bytes) => new File([bytes], "test.rlimage");

function container(fields = metadata, bytes = payload) {
    const data = Buffer.isBuffer(fields) ? fields : Buffer.from(JSON.stringify(fields));
    const head = Buffer.from(fixture.subarray(0, 18));
    head.writeUInt32BE(data.length, 10);
    head.writeUInt32BE(bytes.length, 14);
    const body = Buffer.concat([head, data, bytes]);
    return Buffer.concat([body, createHash("sha256").update(body).digest()]);
}

function tiny(read = async () => ({ bytes: payload, summary: { size: 3 } })) {
    return {
        metadata: {
            id: "tiny", interfaceVersion: 1, classification: "Simulation only", limitations: ["Test only"],
            manufacturer: "Test", model: "A", targets: [{ firmware: "F", revision: "R", region: "West" }],
            operations: ["identify", "capabilities", "readConfiguration"], configuration: true,
        },
        identify: async () => ({ manufacturer: "Test", model: "A", firmware: "F", revision: "R", region: "West" }),
        capabilities: async () => ({}),
        readConfiguration: read,
        image: { version: 3, validate: (bytes, target) => bytes.length === 3 && bytes[0] !== 0 && target.region === "West" },
    };
}

function workspace(definition = tiny()) {
    const registry = createLabRegistry();
    registry.register(definition);
    return createImageWorkspace(registry);
}

async function connected(onChange = () => {}) {
    const serial = createSimulator();
    serial.scenario = "radio";
    const controller = createConnectionController(serial, { baudRate: 12345 }, onChange);
    await controller.select();
    await controller.connect();
    return controller;
}

test("SHA-256 empty and abc vectors and literal v1 container round-trip", async () => {
    for (const [bytes, expected] of [
        [new Uint8Array(), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
        [payload, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    ]) assert.equal(Buffer.from(await sha256(bytes)).toString("hex"), expected);
    const encoded = await encodeBackup(metadata, payload);
    assert.equal(encoded.digest, digest);
    assert.deepEqual(Buffer.from(encoded.file), fixture);
    assert.deepEqual(await decodeBackup(fixture), { metadata, bytes: payload, digest });
    const images = workspace();
    await images.importFile(asFile(fixture));
    assert.equal(images.status.source, "import");
    assert.equal(images.status.originalDigest, digest);
    assert.deepEqual(Buffer.from(await images.exportBackup()), fixture);
});

test("v1 bounds reject truncation, missing digest, extra data, signature, version and uint32 lengths", async () => {
    for (const end of [0, 1, 17, 18, 18 + json.length - 1, fixture.length - 33, fixture.length - 32,
        fixture.length - 1]) await assert.rejects(decodeBackup(fixture.subarray(0, end)));
    await assert.rejects(decodeBackup(Buffer.concat([fixture, Buffer.from([0])])));
    for (const offset of [0, 7, 8, 9, 10, 13, 14, 17, fixture.length - 33, fixture.length - 1]) {
        const bad = Buffer.from(fixture);
        bad[offset] ^= 1;
        await assert.rejects(decodeBackup(bad));
    }
    for (const offset of [10, 14]) {
        for (const size of [0, 0xffffffff]) {
            const bad = Buffer.from(fixture);
            bad.writeUInt32BE(size, offset);
            await assert.rejects(decodeBackup(bad), /boundaries/);
        }
    }
    await assert.rejects(decodeBackup(container({ ...metadata, length: 0 }, Buffer.alloc(0))));
    await assert.rejects(decodeBackup(container({ ...metadata, length: 4 })));
    await assert.rejects(encodeBackup(metadata, new Uint16Array(3)));
});

test("digest binds metadata, version, identity, length and binary bytes", async () => {
    for (const file of [container({ ...metadata, model: "B" }), container({ ...metadata, imageVersion: 4 }),
        container({ ...metadata, length: 2 }, payload.slice(1)), container(metadata, Uint8Array.of(1, 2, 3))]) {
        fixture.copy(file, file.length - 32, fixture.length - 32);
        await assert.rejects(decodeBackup(file), /SHA-256 mismatch/);
    }
});

test("noncanonical, duplicate, malformed or invalid UTF-8 metadata fails even after rehashing", async () => {
    for (const bytes of [Buffer.from([0xff]), Buffer.from("{"), Buffer.from("null"), Buffer.from("[]"),
        Buffer.from(" " + json), Buffer.from("\ufeff" + json), Buffer.from('{"driver":"other",' + json.slice(1)),
        Buffer.from(json.replace('"model"', '"mo\\u0064el"'))]) {
        await assert.rejects(decodeBackup(container(bytes)));
    }
    for (const key of Object.keys(metadata).filter((key) => key !== "region")) {
        await assert.rejects(decodeBackup(container({ ...metadata, [key]: undefined })));
    }
    for (const patch of [{ extra: 1 }, { version: "1" }, { imageVersion: 0 }, { version: 2 },
        { driver: "TINY" }, { interfaceVersion: 1.1 }, { type: null }, { model: 3 }, { region: [] },
        { manufacturer: "" }, { revision: " R" }, { firmware: "X\nY" }, { format: "radio-loadout" },
        { algorithm: "SHA-1" }, { capturedAt: "2026-02-30T00:00:00.000Z" }, { length: "3" }]) {
        await assert.rejects(decodeBackup(container({ ...metadata, ...patch })));
    }
});

test("exact metadata, payload and file limits work and excess is rejected before file reads", async () => {
    const bytes = new Uint8Array(maxImage);
    bytes[maxImage - 1] = 42;
    const large = { ...metadata, length: bytes.length };
    large.model += "x".repeat(65536 - JSON.stringify(large).length);
    const { file } = await encodeBackup(large, bytes);
    assert.equal(file.length, maxFile);
    const read = await readBackup(asFile(file));
    assert.equal(read.bytes.length, maxImage);
    assert.equal(read.bytes.at(-1), 42);
    await assert.rejects(encodeBackup({ ...large, model: large.model + "x" }, bytes));
    await assert.rejects(encodeBackup(large, new Uint8Array(maxImage + 1)));
    await assert.rejects(decodeBackup(container(Buffer.alloc(65537))));
    await assert.rejects(decodeBackup(container(metadata, new Uint8Array(maxImage + 1))));
    for (const size of [maxFile + 1, -1, 0, NaN, Infinity, 90.5]) {
        await assert.rejects(readBackup({ size, arrayBuffer: () => assert.fail("oversized read") }), /file size/);
    }
    await assert.rejects(readBackup({ size: 100, arrayBuffer: async () => new ArrayBuffer(99) }), /Incomplete/);
});

test("registration snapshots image validation and rejects invalid or unsupported definitions", async () => {
    for (const image of [null, {}, { version: 0, validate() {} }, { version: 1, validate: true },
        { version: 1, validate() {}, unknown: true }]) {
        assert.throws(() => workspace({ ...tiny(), image }), { code: "invalid-driver" });
    }
    const definition = tiny();
    const images = workspace(definition);
    definition.image.version = 9;
    definition.image.validate = () => false;
    await images.importFile(asFile(fixture));
    definition.metadata.operations.pop();
    delete definition.readConfiguration;
    definition.metadata.configuration = false;
    assert.throws(() => workspace(definition), { code: "invalid-driver" });
    delete definition.image;
    await assert.rejects(workspace(definition).importFile(asFile(fixture)), /lacks configuration/);
});

for (const [name, patch] of Object.entries({
    driver: { driver: "unknown" }, crossDriver: { driver: "rl-sim-01", imageVersion: 1 },
    firmware: { firmware: "Z" }, revision: { revision: "X" }, region: { region: "East" },
    missingRegion: { region: undefined }, type: { type: "invented" }, manufacturer: { manufacturer: "Fake" },
    model: { model: "B" }, interface: { interfaceVersion: 2 }, format: { imageVersion: 1 },
})) {
    test("reject rehashed incompatible backup: " + name, async () => {
        const images = workspace();
        await images.importFile(asFile(fixture));
        const before = images.working();
        await assert.rejects(images.importFile(asFile(container({ ...metadata, ...patch })), { confirm: approve }));
        assert.deepEqual(images.working(), before);
        assert.deepEqual(Buffer.from(await images.exportBackup()), fixture);
    });
}

test("verified capture owns each view independently, even with changing getters and custom iterators", async () => {
    const source = Uint8Array.of(0, 1, 2, 3, 0);
    const view = source.subarray(1, 4);
    view.slice = view[Symbol.iterator] = () => assert.fail("source hook");
    Object.defineProperty(view, "length", { value: 99 });
    let reads = 0;
    let retained;
    const definition = tiny(async () => ({
        get bytes() { return ++reads === 1 ? view : Uint8Array.of(4, 5, 6); }, summary: { size: 3 },
    }));
    definition.image.validate = (bytes) => { retained = bytes; return true; };
    const images = workspace(definition);
    const controller = await connected((_, result) => result?.value.bytes.fill(42));
    assert.equal(await images.capture(controller, "tiny"), true);
    assert.equal(reads, 1);
    source.fill(9);
    retained.fill(8);
    const original = await images.original();
    const working = images.working();
    assert.equal(original.source, "capture");
    assert.equal(original.role, "original");
    assert.equal(working.role, "working");
    assert.equal(original.bytes.buffer.byteLength, 3);
    assert.notEqual(original.bytes.buffer, working.bytes.buffer);
    assert.notEqual(original.bytes.buffer, source.buffer);
    assert.throws(() => { working.metadata.revision = "X"; }, TypeError);
    assert.throws(() => { images.status.metadata.model = "X"; }, TypeError);
    original.bytes.fill(0);
    working.bytes.fill(1);
    original.originalDigest = "";
    assert.deepEqual((await images.original()).bytes, Uint8Array.of(1, 2, 3));
    assert.deepEqual(images.working().bytes, Uint8Array.of(1, 2, 3));
    await assert.rejects(images.capture(controller, "tiny"), /Confirm/);
    assert.equal(reads, 1);
    const first = await images.original();
    await images.capture(controller, "tiny", { confirm: approve });
    assert.deepEqual((await images.original()).bytes, Uint8Array.of(4, 5, 6));
    assert.deepEqual(first.bytes, Uint8Array.of(1, 2, 3));
    await controller.disconnect();
});

test("fragmented driver capture preserves reserved and unknown bytes through working changes and reset", async () => {
    const controller = await connected();
    const images = workspace();
    await images.capture(controller, "rl-sim-01", { fault: "fragmented" });
    const radio = createVirtualRadio();
    const expected = radio.snapshot();
    assert.equal(images.status.metadata.region, undefined);
    assert.deepEqual((await images.original()).bytes, expected);
    assert.deepEqual(images.working().bytes.slice(134, 192), new Uint8Array(58).fill(0xa5));
    assert.deepEqual(images.working().bytes.slice(3264, 3324), new Uint8Array(60).fill(0x6b));
    const file = await images.exportBackup();
    radio.changeSettings({ squelch: 6 });
    const update = { ...images.working(), bytes: radio.snapshot() };
    const diff = await images.replaceWorking(update);
    update.bytes.fill(0);
    assert(diff.changed > 0);
    assert.equal(images.status.changed, diff.changed);
    assert.deepEqual(await images.compare(), diff);
    assert.deepEqual(images.working().bytes, radio.snapshot());
    assert.deepEqual(await images.exportBackup(), file);
    assert.deepEqual((await images.original()).bytes, expected);
    await images.reset({ confirm: approve });
    assert.deepEqual(images.working().bytes, expected);
    assert.equal((await images.compare()).equal, true);
    await controller.disconnect();
});

test("working replacement snapshots all input exactly once and rejects foreign or invalid associations", async () => {
    const images = workspace();
    await images.importFile(asFile(fixture));
    const pristine = images.working();
    const source = Buffer.from([0, 3, 2, 1, 0]).subarray(1, 4);
    source[Symbol.iterator] = () => assert.fail("iterator");
    let reads = 0;
    let fields = 0;
    const operation = images.replaceWorking({
        ...pristine, metadata: { ...metadata, get model() { return ++fields === 1 ? "A" : "changed"; } },
        get bytes() { return ++reads === 1 ? source : new Uint8Array(); },
    });
    source.fill(0);
    await operation;
    assert.equal(fields, 1);
    assert.equal(reads, 1);
    const before = images.working();
    assert.deepEqual(before.bytes, Uint8Array.of(3, 2, 1));
    for (const patch of [{ originalDigest: "a".repeat(64) }, { source: "capture" }, { role: "original" },
        { bytes: new Uint8Array(2) }, { bytes: new Uint8Array(3) }, { bytes: [1, 2, 3] },
        { metadata: { ...metadata, driver: "rl-sim-01" } }, { metadata: { ...metadata, model: "B" } },
        { metadata: { ...metadata, capturedAt: "2026-01-01T00:00:00.000Z" } }]) {
        await assert.rejects(images.replaceWorking({ ...pristine, ...patch }));
        assert.deepEqual(images.working(), before);
    }
    await assert.rejects(images.importFile(asFile(fixture), { replace: false }));
    assert.throws(() => images.clear(), /Confirm/);
    assert.deepEqual(images.working(), before);
    assert.deepEqual(Buffer.from(await images.exportBackup()), fixture);
    await images.clear({ confirm: approve });
    assert.equal(images.status, null);
    assert.throws(images.working);
    for (const operation of [images.original, images.compare, images.exportBackup, images.reset]) {
        await assert.rejects(operation(), /No preserved/);
    }
});

test("RL-SIM-01 rejects invalid FNV and resealed invalid fields even with matching outer SHA-256", async () => {
    const controller = await connected();
    const images = workspace();
    await images.capture(controller, "rl-sim-01");
    const before = images.working();
    for (const offset of [null, 5, 8, 128, 133, 192]) {
        const image = images.working();
        const bytes = image.bytes;
        if (offset === null) bytes[134] ^= 1;
        else {
            bytes[offset] = 255;
            let hash = 2166136261;
            for (const byte of bytes.subarray(0, -4)) hash = Math.imul(hash ^ byte, 16777619);
            new DataView(bytes.buffer).setUint32(bytes.length - 4, hash, true);
        }
        await assert.rejects(images.importFile(asFile(container(image.metadata, bytes)), { confirm: approve }),
            { code: offset === null ? "invalid-integrity" : "invalid-image" });
        await assert.rejects(images.replaceWorking(image));
        assert.deepEqual(images.working(), before);
    }
    await controller.disconnect();
});

function pair(bytes, patch = {}) {
    return { bytes, metadata: { ...metadata, length: bytes.length, ...patch } };
}

for (const [label, positions, ranges] of [
    ["identical", [], []], ["first", [0], [[0, 1]]], ["last", [5], [[5, 1]]],
    ["middle", [3], [[3, 1]]], ["adjacent", [1, 2], [[1, 2]]],
    ["separated", [0, 2, 3, 5], [[0, 1], [2, 2], [5, 1]]],
    ["all", [0, 1, 2, 3, 4, 5], [[0, 6]]],
]) {
    test("exact immutable binary comparison: " + label, () => {
        const left = pair(new Uint8Array(6));
        const right = pair(new Uint8Array(6));
        for (const position of positions) right.bytes[position]++;
        const copy = structuredClone([left, right]);
        assert.deepEqual(compareImages(left, right), {
            equal: !positions.length, changed: positions.length, rangeCount: ranges.length,
            ranges: ranges.map(([offset, length]) => ({ offset, length })), truncated: false,
        });
        assert.deepEqual([left, right], copy);
    });
}

test("fragmented differences have bounded detail with exact counts, incompatible targets fail", () => {
    const a = pair(new Uint8Array(200000));
    const b = pair(Uint8Array.from(a.bytes, (_, index) => index % 2));
    const diff = compareImages(a, b);
    assert.equal(diff.changed, 100000);
    assert.equal(diff.rangeCount, 100000);
    assert.equal(diff.truncated, true);
    assert.equal(diff.ranges.length, rangeLimit);
    for (const patch of [{ driver: "other" }, { interfaceVersion: 2 }, { imageVersion: 4 },
        { firmware: "G" }, { region: undefined }, { revision: "B" }, { type: "other" }]) {
        const other = pair(payload, patch);
        if (patch.region === undefined && "region" in patch) delete other.metadata.region;
        assert.throws(() => compareImages(pair(payload), other), /Incompatible/);
    }
    assert.throws(() => compareImages(a, pair(payload)), /length mismatch/);
    assert.throws(() => compareImages(a, pair(payload, { length: 200000 })), /length mismatch/);
});

test("capture failures preserve previous working changes without partial publication", async () => {
    for (const invalid of [new Uint8Array(), Uint8Array.of(1), Uint8Array.of(0, 1, 2)]) {
        const images = workspace(tiny(async () => ({ bytes: invalid, summary: {} })));
        await images.importFile(asFile(fixture));
        await images.replaceWorking({ ...images.working(), bytes: Uint8Array.of(1, 2, 3) });
        const before = images.working();
        const controller = await connected((_, result) => assert.equal(result, undefined));
        await assert.rejects(images.capture(controller, "tiny", { confirm: approve }));
        assert.equal(controller.snapshot().state, "Closed");
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.deepEqual(images.working(), before);
        assert.deepEqual(Buffer.from(await images.exportBackup()), fixture);
    }
});

test("a different identity or incomplete reply prevents preservation", async () => {
    const images = workspace();
    const controller = await connected();
    for (const fault of ["invalid-identity", "unsupported-firmware", "truncated", "invalid-integrity"]) {
        await assert.rejects(images.capture(controller, "rl-sim-01", { fault }));
        assert.equal(images.status, null);
        assert.equal(controller.snapshot().verifiedIdentity, null);
        await controller.connect();
    }
    await controller.disconnect();
});

test("disconnect in the publication callback retires even a prepared capture", async () => {
    const images = workspace();
    const controller = await connected((_, result) => {
        if (result) void controller.disconnect();
    });
    await assert.rejects(images.capture(controller, "tiny"), /retired/);
    assert.equal(images.status, null);
});

test("disconnect during digest and late completion after reconnect cannot supersede a new capture", async (t) => {
    const images = workspace();
    const controller = await connected();
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    t.mock.method(crypto.subtle, "digest", async (...args) => {
        started.resolve();
        await release.promise;
        return digest(...args);
    }, { times: 1 });
    const late = images.capture(controller, "tiny");
    await started.promise;
    assert.equal(controller.snapshot().exchanging, true);
    assert.equal(controller.snapshot().verifiedIdentity, null);
    assert.equal(images.status, null);
    await assert.rejects(images.capture(controller, "tiny"), /in progress/);
    await assert.rejects(images.importFile(asFile(fixture)), /in progress/);
    await controller.disconnect();
    images.cancelPending();
    await controller.connect();
    await images.capture(controller, "rl-sim-01");
    const current = images.working();
    release.resolve();
    assert.equal(await late, undefined);
    assert.deepEqual(images.working(), current);
    assert.equal(controller.snapshot().verifiedIdentity.model, "RL-SIM-01");
    await controller.disconnect();
});

test("reset supersedes an outstanding read without replacing the original", async () => {
    const images = workspace();
    await images.importFile(asFile(fixture));
    const serial = createSimulator();
    serial.scenario = "radio";
    const sent = Promise.withResolvers();
    const controller = createConnectionController(serial, { baudRate: 12345 }, () => {});
    const request = serial.requestPort.bind(serial);
    serial.requestPort = async () => {
        const port = await request();
        const simulate = port.simulate.bind(port);
        port.simulate = (op, fault) => {
            simulate(op, fault);
            if (op === "memory") sent.resolve();
        };
        return port;
    };
    await controller.select();
    await controller.connect();
    const late = images.capture(controller, "rl-sim-01", { fault: "delayed", confirm: approve });
    await sent.promise;
    await images.reset();
    serial.releaseResponse();
    assert.equal(await late, undefined);
    assert.equal(images.status.originalDigest, digest);
    await controller.disconnect();
});

for (const action of ["new import", "reset", "clear", "cancel", "late rejection"]) {
    test("retire delayed file read on " + action, async () => {
        const images = workspace();
        await images.importFile(asFile(fixture));
        const delayed = Promise.withResolvers();
        const bytes = container(metadata, Uint8Array.of(1, 1, 1));
        const pending = images.importFile({ size: bytes.length, arrayBuffer: () => delayed.promise }, { confirm: approve });
        assert.equal(images.status.originalDigest, digest);
        if (action === "new import") await images.importFile(asFile(fixture), { confirm: approve });
        else if (action === "reset") await images.reset();
        else if (action === "clear") await images.clear({ confirm: approve });
        else images.cancelPending();
        if (action === "late rejection") delayed.reject(new Error("read failed"));
        else delayed.resolve(await asFile(bytes).arrayBuffer());
        assert.equal(await pending, undefined);
        assert.equal(images.pending, null);
        if (action === "clear") assert.equal(images.status, null);
        else assert.equal(images.status.originalDigest, digest);
    });
}

test("integrity verification failure blocks export, comparison, reset and work without replacing the reference", async (t) => {
    const images = workspace();
    await images.importFile(asFile(fixture));
    const before = images.working();
    t.mock.method(crypto.subtle, "digest", async () => new ArrayBuffer(32));
    for (const action of [images.original, images.exportBackup, images.compare, images.reset,
        () => images.replaceWorking(before)]) {
        await assert.rejects(action(), /SHA-256 mismatch/);
        assert.equal(images.status.originalDigest, digest);
        assert.deepEqual(images.working(), before);
    }
});

test("a rejected digest never publishes even when the read itself succeeded", async (t) => {
    const images = workspace();
    const controller = await connected((_, result) => assert.equal(result, undefined));
    t.mock.method(crypto.subtle, "digest", async () => { throw new Error("unavailable"); });
    await assert.rejects(images.capture(controller, "tiny"));
    assert.equal(controller.snapshot().state, "Closed");
    assert.equal(images.status, null);
    assert.equal(images.pending, null);
});

test("delayed model validation cannot publish partially checked data or leak late rejections", async () => {
    const validation = Promise.withResolvers();
    const started = Promise.withResolvers();
    const definition = tiny();
    definition.image.validate = () => {
        started.resolve();
        return validation.promise;
    };
    const images = workspace(definition);
    const pending = images.importFile(asFile(fixture));
    await started.promise;
    assert.equal(images.status, null);
    images.clear();
    validation.reject(new Error("invalid model data"));
    assert.equal(await pending, undefined);
    assert.equal(images.status, null);
    await assert.rejects(images.importFile(asFile(fixture)), /invalid model data/);
    assert.equal(images.status, null);
});

test("an unavailable or incomplete digest cannot authorize an import or capture", async (t) => {
    const images = workspace();
    const controller = await connected();
    t.mock.method(crypto.subtle, "digest", async () => new ArrayBuffer(0));
    await assert.rejects(images.importFile(asFile(fixture)), /Invalid SHA-256/);
    await assert.rejects(images.capture(controller, "tiny"));
    assert.equal(images.status, null);
    assert.equal(controller.snapshot().state, "Closed");
});

const alternative = (value) => asFile(container(metadata, Uint8Array.of(value, 2, 3)));

test("clear during delayed capture drains the retired response without publishing", async () => {
    const images = workspace();
    const serial = createSimulator();
    serial.scenario = "radio";
    const sent = Promise.withResolvers();
    const port = await serial.requestPort();
    const simulate = port.simulate.bind(port);
    port.simulate = (op, fault) => {
        simulate(op, fault);
        if (op === "memory") sent.resolve();
    };
    const publications = [];
    const controller = createConnectionController({ requestPort: async () => port }, { baudRate: 12345 },
        (_, result) => { if (result) publications.push(result); });
    await controller.select();
    await controller.connect();
    const late = images.capture(controller, "rl-sim-01", { fault: "delayed" });
    await sent.promise;
    images.clear();
    await images.importFile(alternative(4));
    const saved = images.working();
    assert.equal(controller.snapshot().exchanging, true);
    const driver = createLabRegistry().get("rl-sim-01");
    assert.equal(await driver.execute(controller, "identify"), undefined);
    serial.releaseResponse();
    assert.equal(await late, undefined);
    assert.deepEqual(images.working(), saved);
    const state = controller.snapshot();
    assert.deepEqual([state.verifiedIdentity?.model, ...publications.map((item) => item.operation)], [undefined]);
    assert.equal(state.operation, null);
    assert.equal(state.state, "Open");
    assert.equal((await driver.execute(controller, "identify")).model, "RL-SIM-01");
    assert.equal((await driver.execute(controller, "readConfiguration")).bytes.length, 3328);
    await controller.disconnect();
});

test("clear during pending SHA-256 discards a late rejection without a stale disconnect", async (t) => {
    const started = Promise.withResolvers();
    const hash = Promise.withResolvers();
    t.mock.method(crypto.subtle, "digest", () => {
        started.resolve();
        return hash.promise;
    }, { times: 1 });
    const images = workspace();
    const controller = await connected();
    const late = images.capture(controller, "rl-sim-01");
    await started.promise;
    images.clear();
    await images.importFile(alternative(4));
    const saved = images.working();
    hash.reject(new Error("retired digest"));
    assert.equal(await late, undefined);
    assert.deepEqual(images.working(), saved);
    const state = controller.snapshot();
    assert.deepEqual([state.state, state.operation?.code, state.verifiedIdentity, state.cleanup],
        ["Open", undefined, null, null]);
    await controller.disconnect();
});

test("a delayed A to B decision cannot replace C", async () => {
    const images = workspace();
    await images.importFile(alternative(1));
    const decision = Promise.withResolvers();
    const started = Promise.withResolvers();
    const old = images.importFile(alternative(2), { confirm(review) {
        started.resolve();
        return decision.promise.then(() => review.approve());
    } });
    await started.promise;
    await images.importFile(alternative(3), { confirm: approve });
    const expected = images.working();
    decision.resolve(true);
    assert.equal(await old, undefined);
    assert.deepEqual(images.working(), expected);
});

test("a consumed decision cannot authorize a different replacement", async () => {
    const images = workspace();
    await images.importFile(alternative(1));
    let token;
    const once = { confirm: (review) => token ??= review.approve() };
    await images.importFile(alternative(2), once);
    const expected = images.working();
    assert.equal(expected.bytes[0], 2);
    assert.equal(await images.importFile(alternative(3), once), false);
    assert.deepEqual(images.working(), expected);
});

function holdDecision() {
    const started = Promise.withResolvers();
    const answer = Promise.withResolvers();
    return {
        started: started.promise, answer,
        confirm(review) {
            started.resolve(review);
            return answer.promise;
        },
    };
}

async function inspect(images) {
    return {
        status: images.status, revision: images.revision, working: images.working(),
        original: await images.original(), backup: await images.exportBackup(),
    };
}

test("confirmation follows complete validation and commits the independent reviewed bytes once", async () => {
    const images = workspace();
    await images.importFile(alternative(1));
    const initial = await inspect(images);
    const review = holdDecision();
    const buffer = await alternative(2).arrayBuffer();
    const pending = images.importFile({ size: buffer.byteLength, arrayBuffer: async () => buffer }, review);
    const decision = await review.started;
    assert.equal(decision.action, "import");
    assert.equal(decision.revision, initial.revision);
    assert.deepEqual(decision.original, initial.status);
    assert.equal(decision.candidate.originalDigest, Buffer.from(buffer).subarray(-32).toString("hex"));
    assert.equal(decision.candidate.source, "import");
    assert.throws(() => { decision.candidate.metadata.model = "changed"; }, TypeError);
    assert.throws(() => { decision.original.originalDigest = ""; }, TypeError);
    new Uint8Array(buffer).fill(0);
    assert.deepEqual(images.working(), initial.working);
    const token = decision.approve();
    assert.equal(decision.approve(), undefined);
    review.answer.resolve(token);
    assert.equal(await pending, true);
    assert.equal(decision.approve(), undefined);
    assert.equal(images.revision, initial.revision + 1);
    assert.deepEqual(await images.exportBackup(), new Uint8Array(await alternative(2).arrayBuffer()));
    assert.deepEqual(images.working().bytes, Uint8Array.of(2, 2, 3));
    assert.equal(images.status.originalDigest, decision.candidate.originalDigest);
});

test("old Boolean API and a consumed authorization cannot replace even identical originals across workspaces", async () => {
    const images = workspace();
    const other = workspace();
    for (const item of [images, other]) await item.importFile(alternative(1));
    let token;
    await images.importFile(alternative(2), { confirm: (review) => token = review.approve() });
    const expected = await inspect(other);
    for (const value of [token, true, false, null]) {
        assert.equal(await other.importFile(alternative(2), { confirm: () => value }), false);
        assert.deepEqual(await inspect(other), expected);
    }
    await assert.rejects(other.importFile(alternative(2), { replace: true }), /Confirm/);
    assert.throws(() => other.clear({ confirm: true }), /Confirm/);
    assert.deepEqual(await inspect(other), expected);
});

for (const change of ["working", "reset", "clear and reimport", "identical replacement", "cancel", "capture"]) {
    test("pending replacement expires on " + change + " even if the digest has not changed", async () => {
        const images = workspace();
        const controller = await connected();
        await images.importFile(alternative(1));
        const initial = await inspect(images);
        const review = holdDecision();
        const pending = images.importFile(alternative(2), review);
        const { approve: authorize } = await review.started;
        const token = authorize();
        if (change === "working") await images.replaceWorking({ ...images.working(), bytes: payload });
        if (change === "reset") await images.reset();
        if (change === "clear and reimport") {
            await images.clear({ confirm: approve });
            await images.importFile(alternative(1));
        }
        if (change === "identical replacement") await images.importFile(alternative(1), { confirm: approve });
        if (change === "cancel") images.cancelPending();
        if (change === "capture") await images.capture(controller, "tiny", { confirm: approve });
        const expected = await inspect(images);
        const connection = controller.snapshot();
        if (change !== "capture") assert.equal(expected.status.originalDigest, initial.status.originalDigest);
        if (change !== "cancel") assert(expected.revision > initial.revision);
        else assert.deepEqual(expected, initial);
        review.answer.resolve(token);
        assert.equal(await pending, undefined);
        assert.equal(authorize(), undefined);
        assert.deepEqual(await inspect(images), expected);
        assert.deepEqual(controller.snapshot(), connection);
        await controller.disconnect();
    });
}

test("only the newest overlapping decision can commit, including late callback rejection", async () => {
    const images = workspace();
    await images.importFile(alternative(1));
    const first = holdDecision();
    const second = holdDecision();
    const third = holdDecision();
    const a = images.importFile(alternative(2), first);
    const old = await first.started;
    const b = images.importFile(alternative(3), second);
    await second.started;
    const c = images.importFile(alternative(4), third);
    const latest = await third.started;
    assert.equal(old.approve(), undefined);
    first.answer.resolve(old.approve());
    assert.equal(await a, undefined);
    assert.equal(images.pending, "import");
    third.answer.resolve(latest.approve());
    assert.equal(await c, true);
    const expected = await inspect(images);
    second.answer.reject(new Error("obsolete"));
    assert.equal(await b, undefined);
    assert.deepEqual(await inspect(images), expected);
    assert.equal(expected.original.bytes[0], 4);
    assert.equal(expected.revision, 2);
});

for (const action of ["clear", "reset"]) {
    test("destructive " + action + " is bound to the reviewed working copy and revision", async () => {
        const images = workspace();
        await images.importFile(alternative(1));
        await images.replaceWorking({ ...images.working(), bytes: payload });
        const before = await inspect(images);
        assert.equal(await images[action]({ confirm: () => false }), false);
        assert.deepEqual(await inspect(images), before);
        const review = holdDecision();
        const late = images[action](review);
        const question = await review.started;
        assert.equal(question.action, action);
        assert.equal(question.original.changed, 3);
        const authorization = question.approve();
        await images.replaceWorking({ ...images.working(), bytes: Uint8Array.of(7, 8, 9) });
        const expected = await inspect(images);
        review.answer.resolve(authorization);
        assert.equal(await late, undefined);
        assert.equal(await images[action]({ confirm: () => authorization }), false);
        assert.deepEqual(await inspect(images), expected);
        assert.equal(await images[action]({ confirm: approve }), true);
        if (action === "clear") assert.equal(images.status, null);
        else assert.deepEqual(images.working().bytes, before.original.bytes);
    });
}

for (const action of ["capture", "import"]) {
    test(action + " declined, throwing or rejected decisions preserve data and live state", async () => {
        const images = workspace();
        const controller = await connected();
        await images.importFile(alternative(1));
        const before = await inspect(images);
        const state = controller.snapshot();
        const attempt = (confirm) => action === "capture" ?
            images.capture(controller, "tiny", { confirm }) : images.importFile(alternative(2), { confirm });
        assert.equal(await attempt(() => false), false);
        for (const confirm of [() => { throw new Error("prompt failed"); }, () => Promise.reject(new Error("prompt failed"))]) {
            await assert.rejects(attempt(confirm), /prompt failed/);
            assert.deepEqual(await inspect(images), before);
            assert.deepEqual(controller.snapshot(), state);
        }
        await controller.disconnect();
    });
}

test("invalid replacements never reach a confirmation callback", async () => {
    const images = workspace();
    await images.importFile(alternative(1));
    const before = await inspect(images);
    let calls = 0;
    for (const bad of [asFile(payload), alternative(0)]) {
        await assert.rejects(images.importFile(bad, { confirm() { calls++; } }));
    }
    assert.equal(calls, 0);
    assert.deepEqual(await inspect(images), before);
});

for (const phase of ["validation", "hash"]) {
    for (const outcome of ["resolve", "reject"]) {
        test("reset retires " + phase + " and its late " + outcome + " leaves a newer operation alone", async (t) => {
            const began = Promise.withResolvers();
            const delayed = Promise.withResolvers();
            const definition = tiny();
            const registry = createLabRegistry();
            registry.register(definition);
            const images = createImageWorkspace(registry);
            const controller = await connected();
            await images.importFile(alternative(1));
            const before = await inspect(images);
            let prompts = 0;
            const stall = () => {
                began.resolve();
                return delayed.promise;
            };
            let id = "tiny";
            if (phase === "hash") t.mock.method(crypto.subtle, "digest", stall, { times: 1 });
            else {
                id = "probe";
                const probe = tiny();
                probe.metadata.id = id;
                probe.image.validate = stall;
                registry.register(probe);
            }
            const retired = images.capture(controller, id, { confirm() { prompts++; } });
            await began.promise;
            await images.reset();
            assert.equal(controller.snapshot().exchanging, false);
            const review = holdDecision();
            const newer = images.capture(controller, "tiny", review);
            const decision = await review.started;
            const active = controller.snapshot();
            assert.equal(active.exchanging, true);
            if (outcome === "reject") delayed.reject(new Error("obsolete preparation"));
            else delayed.resolve(phase === "validation" ? true : new ArrayBuffer(32));
            assert.equal(await retired, undefined);
            assert.equal(prompts, 0);
            assert.deepEqual(controller.snapshot(), active);
            assert.equal(images.pending, "capture");
            review.answer.resolve(false);
            assert.equal(await newer, false);
            assert.equal(decision.approve(), undefined);
            assert.deepEqual(await inspect(images), { ...before, revision: before.revision + 1 });
            assert.deepEqual(controller.snapshot(), { ...active, exchanging: false });
            await controller.disconnect();
        });
    }
}

test("disconnect retires a live review before reconnect even without a panel callback", async () => {
    const controller = await connected();
    const images = workspace();
    await images.importFile(alternative(1));
    const review = holdDecision();
    const old = images.capture(controller, "rl-sim-01", review);
    const prompt = await review.started;
    await controller.disconnect();
    await controller.connect();
    assert.equal(prompt.approve(), undefined);
    await images.capture(controller, "tiny", { confirm: approve });
    const fresh = await inspect(images);
    const state = controller.snapshot();
    assert.equal(state.verifiedIdentity.model, "A");
    review.answer.resolve(false);
    assert.equal(await old, undefined);
    assert.deepEqual(await inspect(images), fresh);
    assert.deepEqual(controller.snapshot(), state);
    await controller.disconnect();
});

test("a failed superseded file read cannot overwrite a newer successful replacement", async () => {
    const images = workspace();
    await images.importFile(alternative(1));
    const delayed = Promise.withResolvers();
    const old = images.importFile({ size: fixture.length, arrayBuffer: () => delayed.promise }, { confirm: approve });
    await images.importFile(alternative(3), { confirm: approve });
    const fresh = await inspect(images);
    delayed.reject(new Error("obsolete file"));
    assert.equal(await old, undefined);
    assert.deepEqual(await inspect(images), fresh);
});

for (const failure of ["timeout", "disconnect", "cleanup failure"]) {
    test("retired capture still reports a genuine " + failure + " while draining", async () => {
        const images = workspace();
        const serial = createSimulator();
        serial.scenario = "radio";
        const port = await serial.requestPort();
        const sent = Promise.withResolvers();
        const simulate = port.simulate.bind(port);
        port.simulate = (name, fault) => {
            simulate(name, fault);
            if (name === "memory") sent.resolve();
        };
        const cleanup = new Error("close failed");
        if (failure === "cleanup failure") port.close = () => { throw cleanup; };
        const timers = new Set();
        const clock = {
            setTimeout(callback) { timers.add(callback); return callback; },
            clearTimeout(callback) { timers.delete(callback); },
        };
        const closed = Promise.withResolvers();
        const controller = createConnectionController({ requestPort: async () => port }, { baudRate: 12345 },
            (state) => { if (state.operation && ["Closed", "Faulted"].includes(state.state)) closed.resolve(); },
            { clock });
        await controller.select();
        await controller.connect();
        const pending = images.capture(controller, "rl-sim-01", { fault: "missing" });
        await sent.promise;
        images.clear();
        await images.importFile(alternative(1));
        const expected = await inspect(images);
        assert.equal(timers.size, 1);
        if (failure === "disconnect") serial.unplug();
        else [...timers][0]();
        await closed.promise;
        assert.equal(await pending, undefined);
        const state = controller.snapshot();
        assert.equal(state.operation.code, failure === "disconnect" ? "disconnected" : "timeout");
        assert.equal(state.verifiedIdentity, null);
        assert.equal(state.state, failure === "cleanup failure" ? "Faulted" : "Closed");
        if (failure === "cleanup failure") {
            assert.equal(state.cleanup.error, cleanup);
            await controller.connect();
            assert.equal(controller.snapshot().state, "Faulted");
        } else assert.equal(state.cleanup, null);
        assert.equal(timers.size, 0);
        assert.deepEqual(await inspect(images), expected);
    });
}
