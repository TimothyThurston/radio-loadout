import assert from "node:assert/strict";
import test from "node:test";
import { createConnectionController } from "./serial-lab/controller.mjs";
import { readRadioResponse } from "./serial-lab/radio-link.mjs";
import { createSimulator } from "./serial-lab/simulator.mjs";
import { createVirtualRadio, identity, imageSize, summarizeMemory } from "./serial-lab/virtual-radio.mjs";

async function connect({ createDevice, clock } = {}) {
    const serial = createSimulator({ createDevice });
    serial.scenario = "radio";
    const results = [];
    const controller = createConnectionController(serial, { baudRate: 12345 }, (_, result) => {
        if (result) results.push(result);
    }, { clock });
    await controller.select();
    await controller.connect();
    assert.equal(controller.snapshot().state, "Open");
    const request = (operation, fault) => controller.exchange(operation, readRadioResponse, fault);
    return { serial, request, results, controller };
}

test("deterministic image contains separate synthetic slots, tone directions and flags", () => {
    const radio = createVirtualRadio();
    const bytes = radio.snapshot();
    assert.equal(bytes.length, 3328);
    assert.deepEqual(bytes, createVirtualRadio().snapshot());
    assert.deepEqual(summarizeMemory(bytes), { populated: 3, size: 3328, integrity: "Valid" });
    const view = new DataView(bytes.buffer);
    const first = 192;
    const receive = first + 4 * 24;
    const pair = first + 127 * 24;
    assert.equal(view.getUint32(first + 2, true), view.getUint32(first + 6, true));
    assert.deepEqual(bytes.slice(first + 24, first + 48), new Uint8Array(24));
    assert.deepEqual([...bytes.slice(receive, receive + 2)], [2, 0]);
    assert.equal(view.getUint32(receive + 6, true), 0);
    assert.deepEqual([...bytes.slice(pair, pair + 2)], [1, 3]);
    assert.equal(view.getUint32(pair + 2, true), 33000003);
    assert.equal(view.getUint32(pair + 6, true), 44000004);
    assert.equal(view.getUint16(pair + 10, true), 915);
    assert.equal(view.getUint16(pair + 12, true), 0x8000 | 245);
    assert.equal(new TextDecoder().decode(bytes.slice(pair + 14, pair + 22)), "SIM PAIR");
});

test("bounded reads and snapshots cannot alias the virtual image", () => {
    const radio = createVirtualRadio();
    const original = radio.snapshot();
    assert.deepEqual(radio.read(imageSize - 1, 1), original.slice(-1));
    radio.read(0, imageSize).fill(0);
    radio.snapshot().fill(0);
    assert.deepEqual(radio.snapshot(), original);
    for (const args of [[-1, 1], [0, 0], [0, -1], [0.5, 1], [1, NaN], [0, Infinity],
        [imageSize, 1], [1, imageSize], [0, Number.MAX_SAFE_INTEGER]]) {
        assert.throws(() => radio.read(...args), RangeError);
    }
    assert.throws(() => summarizeMemory(original.slice(1)), { code: "invalid-image" });
    original[140] ^= 1;
    assert.throws(() => summarizeMemory(original), { code: "invalid-integrity" });
});

test("only supported global values change, with reserved, unknown and channel bytes preserved", () => {
    const radio = createVirtualRadio();
    const original = radio.snapshot();
    assert.deepEqual(radio.readSettings(), {
        squelch: 3, brightness: 2, backlightSeconds: 15, keypadSound: true, scan: "pause", batterySaver: false,
    });
    for (const patch of [{ squelch: 10 }, { brightness: -1 }, { backlightSeconds: 10 },
        { keypadSound: 0 }, { scan: "other" }, { batterySaver: "yes" }, { squelch: 1, extra: 1 }, {}]) {
        assert.throws(() => radio.changeSettings(patch), RangeError);
        assert.deepEqual(radio.snapshot(), original);
    }
    const values = {
        squelch: 9, brightness: 0, backlightSeconds: 30, keypadSound: false, scan: "stop", batterySaver: true,
    };
    radio.changeSettings(values);
    assert.deepEqual(radio.readSettings(), values);
    assert.deepEqual(radio.status(), { integrity: true, original: false });
    assert.deepEqual(radio.read(0, 128), original.slice(0, 128));
    assert.deepEqual(radio.snapshot().slice(134, -4), original.slice(134, -4));
    radio.reset();
    assert.deepEqual(radio.snapshot(), original);
});

test("an interrupted change leaves detectable damage until a verified byte-for-byte reset", async () => {
    const radio = createVirtualRadio();
    const original = radio.snapshot();
    const { request, controller } = await connect({ createDevice: () => radio });
    assert.throws(() => radio.changeSettings({ squelch: 8, brightness: 1 }, { interrupt: true }),
        { code: "interrupted" });
    assert.equal(radio.readSettings().brightness, 2);
    assert.deepEqual(await request("status"), { integrity: false, original: false });
    assert.throws(() => radio.changeSettings({ brightness: 4 }), { code: "invalid-integrity" });
    assert.throws(() => summarizeMemory(radio.snapshot()), { code: "invalid-integrity" });
    for (let count = 0; count < 2; count++) {
        assert.deepEqual(await request("reset"), { integrity: true, original: true });
        assert.deepEqual(radio.snapshot(), original);
    }
    await controller.disconnect();
});

test("combined and fragmented frames exercise exact reads, leftovers and independent response ownership", async () => {
    const { request, controller, results } = await connect();
    assert.deepEqual(results, []);
    assert.deepEqual(await request("identify"), {
        manufacturer: "Radio Loadout Simulation", model: "RL-SIM-01", firmware: "SIM-1.0",
        revision: "SIM-A", type: "Virtual analog handheld",
    });
    assert.deepEqual(await request("capabilities", "fragmented"), { capacity: 128, modes: ["FM", "NFM"] });
    const summary = await request("memory", "fragmented");
    assert.equal(summary.populated, 3);
    summary.bytes.fill(0);
    assert.deepEqual((await request("memory")).bytes, createVirtualRadio().snapshot());
    await controller.disconnect();
});

test("reject oversized, invalid and cross-operation data before publishing a response", async () => {
    for (const [operation, id, body] of [
        ["identify", 1, { ...identity, capacity: 256 }],
        ["capabilities", 2, { capacity: 128, modes: ["FM", "NFM"], firmware: "SIM-2.0" }],
        ["status", 4, { original: true, integrity: true, model: "Other" }],
        ["reset", 5, { original: false, integrity: true }],
        ["identify", 1, "{"],
        ["capabilities", 1, identity],
        ["status", 4, "x".repeat(513)],
    ]) {
        const bytes = new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
        const header = Uint8Array.of(0x53, id, bytes.length, bytes.length >> 8);
        const reads = [];
        await assert.rejects(readRadioResponse(operation, (size) => {
            reads.push(size);
            return reads.length === 1 ? header : bytes;
        }), { code: "malformed" });
        if (bytes.length > 512 || (operation === "capabilities" && id !== 2)) assert.deepEqual(reads, [4]);
    }
});

test("alternate synthetic targets have deterministic metadata and fail the default compatibility check", async () => {
    for (const [overrides, code] of [[{ model: "RL-OTHER" }, "invalid-identity"],
        [{ revision: "SIM-B" }, "invalid-identity"], [{ firmware: "SIM-2.0" }, "unsupported-firmware"]]) {
        const radio = createVirtualRadio(overrides);
        assert.deepEqual(radio.snapshot(), createVirtualRadio(overrides).snapshot());
        assert.throws(() => summarizeMemory(radio.snapshot()), { code });
        const { controller, request } = await connect({ createDevice: () => radio });
        await request("identify");
        assert.equal(controller.snapshot().operation.code, code);
    }
    assert.throws(() => createVirtualRadio({ model: "X".repeat(17) }), RangeError);
});

for (const [operation, fault, code] of [
    ["memory", "invalid-integrity", "invalid-integrity"],
    ["identify", "unsupported-firmware", "unsupported-firmware"],
    ["identify", "invalid-identity", "invalid-identity"],
    ["capabilities", "truncated", "disconnected"],
    ["status", "malformed", "malformed"],
    ["memory", "disconnect", "disconnected"],
]) {
    test(`${fault} retires the response and a new connection starts clean`, async () => {
        const { controller, request, results } = await connect();
        await request(operation, fault);
        await new Promise(setImmediate);
        assert.deepEqual(results, []);
        assert.equal(controller.snapshot().state, "Closed");
        assert.equal(controller.snapshot().operation.code, code);
        assert.equal(controller.snapshot().cleanup, null);
        await controller.connect();
        assert.deepEqual(await request("identify"), identity);
        await controller.disconnect();
    });
}

test("a controlled deadline retires missing data and clears its timer", async () => {
    const timers = new Set();
    const clock = {
        setTimeout(fn) { timers.add(fn); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
    };
    const { request, controller, results } = await connect({ clock });
    const pending = request("memory", "missing");
    assert.equal(timers.size, 1);
    const [expire] = timers;
    expire();
    await pending;
    assert.equal(timers.size, 0);
    assert.equal(controller.snapshot().operation.code, "timeout");
    assert.equal(controller.snapshot().state, "Closed");
    assert.deepEqual(results, []);
    await controller.connect();
    assert.deepEqual(await request("identify"), identity);
    await controller.disconnect();
});

test("delayed responses serialize requests and disconnect discards the outstanding reply", async () => {
    const { request, controller, serial, results } = await connect();
    const first = request("identify", "delayed");
    await request("reset");
    assert.deepEqual(results, []);
    serial.releaseResponse();
    assert.deepEqual(await first, identity);
    const retired = request("memory", "delayed");
    await controller.disconnect();
    await controller.connect();
    serial.releaseResponse();
    await retired;
    assert.equal(results.length, 1);
    assert.deepEqual(await request("status"), { integrity: true, original: true });
    await controller.disconnect();
});

test("a retired decoder cannot consume a new response or publish after a reconnect", async () => {
    const { controller, request, results, serial } = await connect();
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const retired = controller.exchange("identify", async (_, read) => {
        await read(4);
        started.resolve();
        await resume.promise;
        return read(1);
    });
    await started.promise;
    await controller.disconnect();
    await controller.connect();
    const fresh = request("status", "delayed");
    resume.resolve();
    await retired;
    assert.deepEqual(results, []);
    assert.equal(controller.snapshot().exchanging, true);
    serial.releaseResponse();
    assert.deepEqual(await fresh, { integrity: true, original: true });
    assert.equal(results.length, 1);
    await controller.disconnect();
});

test("even a fully decoded result is discarded if its connection retired before publication", async () => {
    const { controller, results, request } = await connect();
    const decoded = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const pending = controller.exchange("identify", async (operation, read) => {
        const value = await readRadioResponse(operation, read);
        decoded.resolve();
        await resume.promise;
        return value;
    });
    await decoded.promise;
    await controller.disconnect();
    await controller.connect();
    const value = await request("capabilities");
    resume.resolve();
    assert.equal(await pending, undefined);
    assert.deepEqual(results, [{ operation: "capabilities", value }]);
    await controller.disconnect();
});

test("a failed radio cleanup preserves the operation error and permanently blocks reuse", async () => {
    const { controller, request, results } = await connect();
    await request("status", "cleanup-failure");
    await request("identify", "invalid-identity");
    const fault = controller.snapshot();
    assert.equal(fault.state, "Faulted");
    assert.equal(fault.operation.code, "invalid-identity");
    assert.equal(fault.cleanup.code, "cleanup-failed");
    await controller.connect();
    await controller.select();
    await request("reset");
    assert.equal(results.length, 1);
    assert.equal(controller.snapshot().cleanup.error, fault.cleanup.error);
});

// Recalculate FNV-1a independently so a bad checksum cannot mask a bad field.
function reseal(image) {
    const end = image.length - 4;
    let hash = 2166136261n;
    for (const byte of image.subarray(0, end)) {
        hash = BigInt.asUintN(32, (hash ^ BigInt(byte)) * 16777619n);
    }
    new DataView(image.buffer, image.byteOffset).setUint32(end, Number(hash), true);
}

async function rejectImage(edit, code = "invalid-image") {
    const device = createVirtualRadio();
    const original = device.snapshot();
    const image = original.slice();
    edit(image);
    reseal(image);
    const before = image.slice();
    const { request, results, controller } = await connect({
        createDevice: () => ({ ...device, snapshot: () => image }),
    });
    const response = await request("memory", "fragmented");
    assert.equal(response?.integrity, undefined);
    assert.equal(response, undefined);
    assert.deepEqual(results, []);
    assert.equal(controller.snapshot().operation.code, code);
    assert.equal(controller.snapshot().state, "Closed");
    assert.equal(controller.snapshot().cleanup, null);
    assert.throws(() => summarizeMemory(image), { code });
    assert.deepEqual(image, before);
    assert.deepEqual(device.snapshot(), original);
    await controller.connect();
    assert.deepEqual(await request("identify"), identity);
    await controller.disconnect();
}

// Counts and offsets are from the documented v1 image format.
for (const [name, offset, count] of [
    ["squelch", 128, 10], ["brightness", 129, 5], ["backlight", 130, 4],
    ["keypad sound", 131, 2], ["scan", 132, 3], ["battery saver", 133, 2],
]) {
    for (const index of [count, 255]) {
        test(`memory rejects ${name} index ${index} despite a matching checksum`, async () => {
            await rejectImage((image) => { image[offset] = index; });
        });
    }
    test(`memory accepts every supported ${name} index without changing bytes`, () => {
        const image = createVirtualRadio().snapshot();
        for (let index = 0; index < count; index++) {
            image[offset] = index;
            reseal(image);
            const before = image.slice();
            assert.equal(summarizeMemory(image).integrity, "Valid");
            assert.deepEqual(image, before);
        }
    });
}

for (const [key, offset, width] of [
    ["manufacturer", 8, 32], ["model", 40, 16], ["firmware", 56, 16],
    ["revision", 72, 16], ["type", 88, 32],
]) {
    test(`memory rejects a UTF-8 BOM before ${identity[key]}`, async () => {
        await rejectImage((image) => {
            image.copyWithin(offset + 3, offset, offset + identity[key].length);
            image.set([0xef, 0xbb, 0xbf], offset);
        });
    });
    test(`memory rejects malformed raw ${key} bytes before compatibility checks`, async () => {
        for (const edit of [
            (field) => { field[0] = 0x80; },
            (field) => { field[1] = 0; },
            (field) => { field[width - 1] = 0x20; },
            (field) => { field[0] = 0x1f; },
            (field) => { field[0] = 0x7f; },
            (field) => field.fill(0),
        ]) {
            await rejectImage((image) => edit(image.subarray(offset, offset + width)));
        }
    });
    test(`memory accepts padded and full-width ASCII ${key} for exact identity comparison`, () => {
        const image = createVirtualRadio().snapshot();
        assert.equal(summarizeMemory(image).integrity, "Valid");
        // Full-width text has valid syntax but must still fail exact target matching.
        const text = " " + "~".repeat(width - 1);
        const alternate = createVirtualRadio({ [key]: text }).snapshot();
        assert.deepEqual(alternate.slice(offset, offset + width), new TextEncoder().encode(text));
        assert.throws(() => summarizeMemory(alternate), {
            code: key === "firmware" ? "unsupported-firmware" : "invalid-identity",
        });
    });
}
