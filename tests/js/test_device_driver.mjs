import assert from "node:assert/strict";
import test from "node:test";
import { createDeviceCatalog } from "./serial-lab/device-driver.mjs";
import { createDriverRegistry } from "./serial-lab/driver.mjs";
import { createConnectionController, currentSimulationRead } from "./serial-lab/controller.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { labRegistry } from "./serial-lab/lab-drivers.mjs";
import { identity as legacy } from "./serial-lab/virtual-radio.mjs";

// Tiny invented responses. No serial commands or real device identifiers.
const red = Object.freeze({
    manufacturer: "Radio Loadout Simulation", model: "RL-SIM-02", type: "Test tile",
    firmware: "F1", revision: "H1", region: "Lab", variant: "Red",
});
const blue = Object.freeze({ ...red, variant: "Blue" });
const identify = "fixture.identity";
const first = "fixture.block.1.2";
const last = "fixture.block.9.3";
const invalid = { code: "invalid-driver" };
const lookup = tag => tag === 1 ? red : tag === 2 ? blue : null;

function spec(identity = red) {
    return {
        id: "fixture." + identity.variant.toLowerCase(), identity: { ...identity }, size: 12,
        regions: [
            { offset: 1, length: 2, access: "read" },
            { offset: 3, length: 2, access: "protected" },
            { offset: 6, length: 3, access: "unknown" },
            { offset: 9, length: 3, access: "read" },
        ],
        protocol: {
            identitySize: 2, overhead: 3,
            decodeIdentity(frame) {
                return { identity: lookup(frame[0]), valid: frame[1] === 42 };
            },
            decodeBlock(frame) {
                const valid = frame.reduce((a, b) => a ^ b, 0) === 0;
                return { identity: lookup(frame[0]), offset: frame[1], bytes: frame.subarray(2, -1), valid };
            },
        },
    };
}

function reply(name, tag = 1) {
    if (name === identify) return Uint8Array.of(tag, 42);
    const frame = name === first ? [tag, 1, 11, 22] : [tag, 9, 33, 44, 55];
    assert.ok(name === first || name === last);
    return Uint8Array.from([...frame, frame.reduce((a, b) => a ^ b, 0)]);
}

function envelope(body, tag) {
    return Uint8Array.from([...tag.slice(0, 16), ...body, ...tag.slice(16)]);
}

async function open(t, { definition = spec(), respond = name => reply(name), cleanup, clock } = {}) {
    const calls = [];
    const publications = [];
    let stream;
    const port = Object.assign(new EventTarget(), {
        async open() { this.readable = new ReadableStream({ start(s) { stream = s; } }); },
        simulate(label) {
            const [name, token] = label.split(":");
            assert.match(token, /^[a-f0-9]{64}$/);
            const tag = Uint8Array.from(token.match(/../g), pair => parseInt(pair, 16));
            calls.push(name);
            const body = respond(name, stream, tag);
            if (!body) return;
            const frame = envelope(body, tag);
            stream.enqueue(frame.slice(0, 1));
            stream.enqueue(frame.slice(1));
        },
        close() { if (cleanup) throw cleanup; },
    });
    const catalog = createDeviceCatalog([definition]);
    const driver = catalog.get(definition.id);
    const controller = createConnectionController({ requestPort: async () => port }, {}, (_, result) => {
        if (result) publications.push(result);
    }, { clock });
    t.after(() => controller.disconnect());
    await controller.select();
    await controller.connect();
    assert.equal(controller.snapshot().state, "Open");
    return { driver, controller, calls, publications, catalog, port };
}

test("C1/C2: exact variants coexist independently of order and cannot enter the standard lab", () => {
    for (const devices of [[red, blue], [blue, red]]) {
        const catalog = createDeviceCatalog(devices.map(spec));
        assert.equal(catalog.select(red), catalog.get("fixture.red"));
        assert.equal(catalog.select(blue), catalog.get("fixture.blue"));
        assert.equal(catalog.register, undefined);
        for (const key of Object.keys(red)) {
            const missing = { ...red };
            delete missing[key];
            for (const patch of [missing, { ...red, [key]: "Other" }]) {
                assert.throws(() => catalog.select(patch));
                assert.throws(() => catalog.get("fixture.red").verifyCompatibility(patch));
            }
        }
        let accesses = 0;
        assert.equal(catalog.select({ ...red, get variant() { return ++accesses === 1 ? "Blue" : "Red"; } }),
            catalog.get("fixture.blue"));
        assert.equal(accesses, 1);
    }
    assert.throws(() => createDeviceCatalog([spec(), { ...spec(), id: "fixture.same" }]), { code: "ambiguous-driver" });
    assert.throws(() => createDeviceCatalog([spec(), spec()]), { code: "duplicate-driver" });
    assert.throws(() => labRegistry.select(red), { code: "unsupported-device" });
    for (const variant of ["Red", null, undefined]) {
        assert.throws(() => labRegistry.select({ ...legacy, variant }), { code: "identity-mismatch" });
    }
    assert.equal(labRegistry.select(legacy).metadata.id, "rl-sim-01");
});

test("C2: no cross-product of tuples and no silent variant loss to an image v1 driver", () => {
    const { manufacturer, model, type, ...one } = red;
    const two = { firmware: "F2", revision: "H2", region: "Elsewhere", variant: "Blue" };
    const definition = {
        metadata: {
            id: "fixture.both", manufacturer, model, type, targets: [one, two], interfaceVersion: 1,
            classification: "Simulation only", configuration: true, limitations: ["Fixture"],
            operations: ["identify", "capabilities", "readConfiguration"],
        },
        identify() {}, capabilities() {}, readConfiguration() {},
    };
    const registry = createDriverRegistry();
    assert.throws(() => registry.register({ ...definition, image: { version: 1, validate: () => true } }), invalid);
    const driver = registry.register(definition);
    assert.equal(registry.select({ ...red, ...two }), driver);
    for (const key of Object.keys(two)) {
        assert.throws(() => registry.select({ ...red, [key]: two[key] }), { code: "identity-mismatch" });
    }
    assert.throws(() => { driver.metadata.targets[0].variant = "Blue"; }, TypeError);
});

test("C1/C3: unsupported operations fail before use and projections cannot become backups", async t => {
    const { driver, controller, calls, catalog } = await open(t);
    for (const operation of [...driver.unsupported, "reset", "restore", "status", "write", "constructor"]) {
        await assert.rejects(driver.execute(null, operation), { code: "unsupported-operation" });
    }
    assert.equal(driver.image, undefined);
    const workspace = createImageWorkspace(catalog);
    await assert.rejects(workspace.capture(controller, driver.metadata.id), /lacks configuration image/);
    assert.deepEqual(calls, []);
    assert.equal(workspace.status, null);
});

test("C3/C4: immutable map reads only approved spans and returns independent packed bytes", async t => {
    const definition = spec();
    const { driver, controller, calls, publications } = await open(t, { definition });
    definition.identity.variant = "Blue";
    definition.regions[0].length = 8;
    definition.regions[1].access = "read";
    definition.protocol.decodeBlock = () => assert.fail("decoder replaced");
    assert.deepEqual(await driver.execute(controller, "capabilities"),
        { inspectionOnly: true, readableBytes: 5, blocks: 2 });
    assert.deepEqual(calls, [identify]);
    const expected = {
        bytes: Uint8Array.of(11, 22, 33, 44, 55),
        summary: { inspectionOnly: true, size: 5, spans: [
            { offset: 1, length: 2, packed: 0 }, { offset: 9, length: 3, packed: 2 },
        ] },
    };
    const result = await driver.execute(controller, "readConfiguration");
    assert.deepEqual(result, expected);
    assert.equal(result.bytes.buffer.byteLength, 5);
    result.bytes.fill(0);
    result.summary.spans[0].offset = 3;
    assert.deepEqual(await driver.execute(controller, "readConfiguration"), expected);
    assert.deepEqual(calls, [identify, identify, first, last, identify, first, last]);
    assert.equal(publications.length, 3);
    assert.deepEqual(controller.snapshot().verifiedIdentity, red);
    assert.equal(currentSimulationRead(controller), undefined);
});

test("C3/C4: reject invalid declarations, unbounded spans and undeclared capabilities", () => {
    for (const change of [
        s => { s.identity.manufacturer = "Other"; }, s => { s.identity.model = "RL-SIM-01"; },
        s => { s.identity.variant = ""; }, s => { delete s.identity.region; }, s => { s.id = "real"; },
        s => { s.protocol.write = () => {}; }, s => { s.protocol.decodeBlock = null; },
        s => { s.protocol.identitySize = 4065; }, s => { s.protocol.overhead = 0; },
        s => { s.regions = []; }, s => { s.regions = Array(33).fill(s.regions[0]); },
        s => { s.regions.reverse(); }, s => { s.regions[1].offset = 2; }, s => { s.size = 11; },
        s => { s.size = 65537; }, s => { delete s.regions[2]; },
        s => { s.regions.forEach(r => { r.access = "protected"; }); },
        s => { s.regions[3].access = "write"; }, s => { s.regions[1].writable = true; },
        s => { s.protocol.overhead = 4062; }, s => { s.regions[0].length = 0; },
        s => { s.regions[0].offset = -1; }, s => { s.regions[0].offset = 0.5; },
        s => { s.regions[0].length = Number.MAX_SAFE_INTEGER; },
        s => { Object.defineProperty(s.regions[1], "access", { get: () => assert.fail("getter invoked") }); },
    ]) {
        const d = spec();
        change(d);
        assert.throws(() => createDeviceCatalog([d]), invalid);
    }
});

test("C2: every connected operation verifies current evidence before any block request", async t => {
    for (const key of Object.keys(red)) {
        const definition = spec();
        let observed = red;
        definition.protocol.decodeIdentity = () => ({ valid: true, identity: observed });
        const { driver, controller, calls, publications } = await open(t, { definition });
        assert.deepEqual(await driver.execute(controller, "identify"), red);
        observed = { ...red, [key]: "Different" };
        assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
        assert.equal(controller.snapshot().operation.code,
            key === "firmware" ? "unsupported-firmware" : "identity-mismatch");
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.equal(publications.length, 1);
        assert.deepEqual(calls, [identify, identify]);
    }
});

for (const [fault, stop, code] of [
    ["unknown identity", identify, "invalid-reply"],
    ["identity integrity", identify, "invalid-reply"],
    ["different variant", identify, "identity-mismatch"],
    ["wrong block owner", first, "identity-mismatch"],
    ["wrong offset", first, "invalid-reply"],
    ["long payload", first, "invalid-reply"],
    ["short payload", first, "invalid-reply"],
    ["decoder exception", first, "invalid-reply"],
    ["corrupt final block", last, "invalid-reply"],
    ["truncated", first, "disconnected"],
    ["unplugged", first, "disconnected"],
]) {
    test("C4/C5: no partial result, retries or later requests after " + fault, async t => {
        const definition = spec();
        const decode = definition.protocol.decodeBlock;
        definition.protocol.decodeBlock = bytes => {
            const block = decode(bytes);
            if (fault === "wrong offset") block.offset = 3;
            if (fault === "long payload") block.bytes = bytes;
            if (fault === "short payload") block.bytes = block.bytes.slice(1);
            if (fault === "decoder exception") throw new Error("private diagnostic");
            return block;
        };
        const { controller, driver, calls, publications, port } = await open(t, {
            definition,
            respond(name, stream) {
                if (name !== stop) return reply(name);
                if (fault === "different variant" || fault === "wrong block owner") return reply(name, 2);
                if (fault === "unknown identity") return reply(name, 3);
                const frame = reply(name);
                if (fault === "truncated" || fault === "unplugged") {
                    stream.enqueue(frame.slice(0, -1));
                    if (fault === "truncated") stream.close();
                    else queueMicrotask(() => port.dispatchEvent(new Event("disconnect")));
                    return;
                }
                if (fault.includes("integrity") || fault.includes("corrupt")) frame[frame.length - 1] ^= 1;
                return frame;
            },
        });
        assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
        await new Promise(setImmediate);
        const state = controller.snapshot();
        assert.equal(state.state, "Closed");
        assert.equal(state.operation.code, code);
        assert.doesNotMatch(state.operation.error.message, /private diagnostic/);
        assert.equal(state.verifiedIdentity, null);
        assert.deepEqual(publications, []);
        assert.deepEqual(calls, [identify, first, last].slice(0, [identify, first, last].indexOf(stop) + 1));
    });
}

test("C5: timeout retires the read and keeps cleanup failures independent", async t => {
    const timers = new Set();
    const clock = {
        setTimeout(fn) { timers.add(fn); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
    };
    const entered = Promise.withResolvers();
    const cleanup = new Error("cleanup");
    const { driver, controller, calls, publications } = await open(t, {
        cleanup, clock, respond(name) {
            if (name === first) return entered.resolve();
            return reply(name);
        },
    });
    const running = driver.execute(controller, "readConfiguration");
    await entered.promise;
    assert.equal(timers.size, 1);
    const [expire] = timers;
    expire();
    assert.equal(await running, undefined);
    assert.equal(timers.size, 0);
    assert.equal(controller.snapshot().operation.code, "timeout");
    assert.equal(controller.snapshot().cleanup.error, cleanup);
    assert.equal(controller.snapshot().state, "Faulted");
    assert.deepEqual(calls, [identify, first]);
    assert.deepEqual(publications, []);
});

for (const mode of ["cancel", "reconnect"]) {
    test("C5: suppress stale decoder completions and concurrent reads · " + mode, async t => {
        const entered = Promise.withResolvers();
        const resume = Promise.withResolvers();
        const definition = spec();
        const decode = definition.protocol.decodeBlock;
        definition.protocol.decodeBlock = async bytes => {
            entered.resolve();
            await resume.promise;
            return decode(bytes);
        };
        const { driver, controller, calls, publications } = await open(t, { definition });
        const abort = new AbortController();
        const running = driver.execute(controller, "readConfiguration", undefined, {
            signal: abort.signal, prepare() { assert.fail("retired capture"); },
        });
        await entered.promise;
        assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
        if (mode === "cancel") abort.abort();
        else {
            await controller.disconnect();
            await controller.connect();
            assert.deepEqual(await driver.execute(controller, "identify"), red);
        }
        resume.resolve();
        assert.equal(await running, undefined);
        assert.deepEqual(calls, mode === "cancel" ? [identify, first] : [identify, first, identify]);
        assert.deepEqual(publications.map(x => x.operation), mode === "cancel" ? [] : ["identify"]);
        assert.equal(controller.snapshot().operation, null);
        assert.equal(controller.snapshot().state, "Open");
    });
}

for (const mode of ["coalesced", "queued"]) {
    test("C2/C5: a surplus " + mode + " identity cannot satisfy the next action", async t => {
        let prior;
        const { driver, controller, calls, publications } = await open(t, {
            respond(name, stream, tag) {
                if (prior) {
                    assert.notDeepEqual(prior, tag);
                    return reply(name, 2);
                }
                prior = tag;
                const frame = envelope(reply(name), tag);
                if (mode === "coalesced") stream.enqueue(Uint8Array.from([...frame, ...frame]));
                else {
                    stream.enqueue(frame);
                    stream.enqueue(frame);
                }
            },
        });
        assert.deepEqual(await driver.execute(controller, "identify"), red);
        assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
        assert.equal(controller.snapshot().operation.code, "invalid-reply");
        assert.equal(controller.snapshot().state, "Closed");
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.deepEqual(calls, [identify, identify]);
        assert.equal(publications.length, 1);
    });
}

test("C4/C5: a prior block for the same span cannot satisfy a fresh inspection", async t => {
    let prior;
    const { driver, controller, calls, publications } = await open(t, {
        respond(name, stream, tag) {
            const body = reply(name);
            if (name === first) {
                if (prior) return stream.enqueue(prior);
                prior = envelope(body, tag);
            }
            return body;
        },
    });
    assert.equal((await driver.execute(controller, "readConfiguration")).summary.size, 5);
    assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
    assert.equal(controller.snapshot().operation.code, "invalid-reply");
    assert.deepEqual(calls, [identify, first, last, identify, first]);
    assert.equal(publications.length, 1);
});

test("C2: a hidden variant cannot disappear into a legacy image capture", async t => {
    const { controller, publications } = await open(t);
    const { manufacturer, model, type, firmware, revision, region } = red;
    const observed = Object.defineProperty({ ...red }, "variant", { enumerable: false });
    let reads = 0;
    const registry = createDriverRegistry();
    const driver = registry.register({
        metadata: {
            id: "fixture.legacy", manufacturer, model, type, targets: [{ firmware, revision, region }],
            configuration: true, interfaceVersion: 1, classification: "Simulation only", limitations: ["Fixture"],
            operations: ["identify", "capabilities", "readConfiguration"],
        },
        identify() { return observed; }, capabilities() { return {}; },
        readConfiguration() { reads++; return { bytes: Uint8Array.of(7), summary: { size: 1 } }; },
        image: { version: 1, validate: () => true },
    });
    assert.throws(() => registry.select(observed), { code: "identity-mismatch" });
    assert.throws(() => driver.verifyCompatibility(observed), { code: "identity-mismatch" });
    const workspace = createImageWorkspace(registry);
    await assert.rejects(workspace.capture(controller, driver.metadata.id));
    assert.equal(controller.snapshot().operation.code, "identity-mismatch");
    assert.equal(reads, 0);
    assert.equal(workspace.status, null);
    assert.deepEqual(publications, []);
});

test("C2/C5: surplus bytes cannot complete a truncated identity with a fresh trailer", async t => {
    let initial = true;
    const { driver, controller, calls, publications } = await open(t, {
        respond(name, stream, tag) {
            const frame = envelope(reply(name), tag);
            if (initial) {
                initial = false;
                stream.enqueue(Uint8Array.from([...frame, 1]));
            } else {
                // Drop the leading tag and first byte. The saved 1 plus 42
                // would look valid to a decoder checking only the trailer.
                stream.enqueue(frame.slice(17));
                stream.close();
            }
        },
    });
    assert.deepEqual(await driver.execute(controller, "identify"), red);
    assert.equal(await driver.execute(controller, "capabilities"), undefined);
    assert.equal(controller.snapshot().operation.code, "disconnected");
    assert.equal(controller.snapshot().verifiedIdentity, null);
    assert.deepEqual(calls, [identify, identify]);
    assert.equal(publications.length, 1);
});
