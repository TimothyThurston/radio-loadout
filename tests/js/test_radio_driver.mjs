import assert from "node:assert/strict";
import test from "node:test";
import { createDriverRegistry, driverInterfaceVersion } from "./serial-lab/driver.mjs";
import { createLabRegistry, labDriver } from "./serial-lab/lab-drivers.mjs";
import { createConnectionController } from "./serial-lab/controller.mjs";
import { createSimulator, resetSimulation } from "./serial-lab/simulator.mjs";
import { createVirtualRadio, identity } from "./serial-lab/virtual-radio.mjs";

// This test device has one indicator, no channel memories and a one-byte protocol.
const indicator = Object.freeze({
    manufacturer: "Test Workshop", model: "Indicator", firmware: "A", revision: "R", region: "Test",
});

function stub(id = "test.indicator") {
    return {
        metadata: {
            id, interfaceVersion: 1, manufacturer: indicator.manufacturer, model: indicator.model,
            targets: [{ firmware: "A", revision: "R", region: "Test" }],
            classification: "Simulation only", configuration: false,
            limitations: ["Indicator only"], operations: ["identify", "capabilities"],
        },
        identify: (exchange) => exchange("who", async (_, read) => {
            assert.deepEqual(await read(1), Uint8Array.of(7));
            return indicator;
        }),
        capabilities: (exchange) => exchange("features", async (_, read) => ({ indicators: (await read(1))[0] })),
    };
}

async function open({ serial = createSimulator(), clock, intercept } = {}) {
    serial.scenario = "radio";
    const calls = [];
    const publications = [];
    const picker = {
        async requestPort() {
            const port = await serial.requestPort();
            const simulate = port.simulate.bind(port);
            port.simulate = (name, fault) => {
                calls.push([name, fault]);
                intercept?.(name, port);
                simulate(name, fault);
            };
            return port;
        },
    };
    const controller = createConnectionController(picker, { baudRate: 12345 }, (state, result) => {
        if (result) publications.push({ result, identity: state.verifiedIdentity });
    }, { clock });
    await controller.select();
    await controller.connect();
    assert.equal(controller.snapshot().state, "Open");
    assert.equal(controller.snapshot().verifiedIdentity, null);
    assert.deepEqual(calls, []);
    return { controller, serial, calls, publications };
}

test("registry selects exact candidates independently of registration order, without probing", () => {
    for (const reverse of [false, true]) {
        const registry = createDriverRegistry();
        const other = stub("test.other");
        other.metadata.targets = [{ firmware: "B", revision: "R", region: "Test" }];
        const drivers = [other, stub()];
        for (const item of reverse ? drivers.reverse() : drivers) registry.register(item);
        assert.equal(registry.select(indicator), registry.get("test.indicator"));
        assert.equal(registry.select({ ...indicator, firmware: "B" }), registry.get("test.other"));
        assert.throws(() => registry.register(stub()), { code: "duplicate-driver" });
        assert.throws(() => registry.get("unknown"), { code: "unknown-driver" });
        assert.throws(() => registry.select(identity), { code: "unsupported-device" });
        registry.register(stub("test.ambiguous"));
        assert.throws(() => registry.select(indicator), { code: "ambiguous-driver" });
    }
});

test("firmware, hardware and regional constraints must match a single exact tuple", () => {
    const registry = createDriverRegistry();
    const definition = stub();
    definition.metadata.targets.push({ firmware: "B", revision: "S", region: "Other" });
    const driver = registry.register(definition);
    for (const [patch, code] of [
        [{ firmware: "A.1" }, "unsupported-firmware"], [{ firmware: undefined }, "unsupported-firmware"],
        [{ revision: "S" }, "identity-mismatch"], [{ region: undefined }, "identity-mismatch"],
        [{ region: "Other" }, "identity-mismatch"], [{ revision: undefined }, "identity-mismatch"],
    ]) {
        const device = { ...indicator, ...patch };
        assert.throws(() => registry.select(device), { code });
        assert.throws(() => driver.verifyCompatibility(device), { code });
    }
    assert.equal(labDriver.verifyCompatibility(identity), true);
    for (const key of ["model", "manufacturer", "type", "revision", "region"]) {
        assert.throws(() => labDriver.verifyCompatibility({ ...identity, [key]: "Other" }), { code: "identity-mismatch" });
    }
});

test("registration rejects invalid metadata, unknown operations and incomplete implementations", () => {
    const registry = createDriverRegistry();
    for (const patch of [
        { id: " " }, { interfaceVersion: 2 }, { manufacturer: "" }, { model: 2 },
        { targets: [] }, { targets: [{ firmware: "A" }] }, { targets: [{ revision: "R" }] },
        { targets: [{ firmware: "A", revision: "R", region: "" }] }, { region: "misplaced" },
        { classification: "Fully supported" }, { configuration: "yes" }, { limitations: [] },
        { operations: ["identify"] }, { operations: ["identify", "capabilities", "identify"] },
        { operations: ["identify", "capabilities", "readConfiguration"] },
    ]) {
        const definition = stub();
        Object.assign(definition.metadata, patch);
        assert.throws(() => registry.register(definition), { code: "invalid-driver" });
    }
    for (const bad of [null, {}, { ...stub(), identify: undefined }, { ...stub(), capabilities: true },
        { ...stub(), program() {} }]) {
        assert.throws(() => registry.register(bad), { code: "invalid-driver" });
    }
    const definition = stub();
    definition.metadata.operations.push("program");
    definition.program = () => assert.fail("unavailable");
    assert.throws(() => registry.register(definition), { code: "invalid-driver" });
    assert.throws(() => registry.get("test.indicator"), { code: "unknown-driver" });
});

test("registration snapshots metadata and protects nested fields and advertised operations", () => {
    const definition = stub();
    const registry = createLabRegistry();
    const driver = registry.register(definition);
    const { metadata } = driver;
    definition.metadata.id = "replaced";
    definition.metadata.targets[0].firmware = "Z";
    definition.metadata.operations.push("recover");
    definition.metadata.limitations.length = 0;
    assert.equal(registry.select(indicator), driver);
    assert.equal(metadata.id, "test.indicator");
    assert.deepEqual(metadata.operations, ["identify", "capabilities"]);
    assert.deepEqual(metadata.limitations, ["Indicator only"]);
    for (const item of [driver, metadata, metadata.targets, metadata.targets[0], metadata.operations,
        metadata.limitations, driver.unsupported]) assert(Object.isFrozen(item));
    assert.throws(() => { metadata.targets[0].revision = "X"; }, TypeError);
    assert.equal(registry.select(identity).metadata.interfaceVersion, driverInterfaceVersion);
    assert.throws(() => createLabRegistry().select(indicator), { code: "unsupported-device" });
});

function changingRevision() {
    const definition = stub();
    let reads = 0;
    definition.metadata.targets = [{
        firmware: "A", region: "Test",
        get revision() { return ++reads === 1 ? "R" : undefined; },
    }];
    const device = { ...indicator };
    delete device.revision;
    definition.identify = async () => device;
    definition.capabilities = async () => ({ indicators: 1 });
    return { definition, device };
}

test("a changing revision getter cannot make missing hardware evidence compatible", () => {
    const { definition, device } = changingRevision();
    const registry = createDriverRegistry();
    const driver = registry.register(definition);
    assert.throws(() => driver.verifyCompatibility(device), { code: "identity-mismatch" });
    assert.throws(() => registry.select(device), { code: "identity-mismatch" });
    assert.equal(registry.select(indicator), driver);
});

test("a changing revision getter cannot authorize publication through the controller", async () => {
    for (const operation of ["capabilities", "identify"]) {
        const driver = createDriverRegistry().register(changingRevision().definition);
        const { controller, publications } = await open();
        await driver.execute(controller, operation);
        assert.deepEqual(publications, []);
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.equal(controller.snapshot().operation.code, "identity-mismatch");
        assert.equal(controller.snapshot().state, "Closed");
    }
});

test("a changing handler getter retains the advertised callable operation", async () => {
    let reads = 0;
    const driver = createDriverRegistry().register({
        ...stub(),
        identify: async () => indicator,
        get capabilities() { return ++reads === 1 ? async () => ({ indicators: 1 }) : undefined; },
    });
    assert(driver.metadata.operations.includes("capabilities"));
    assert(!driver.unsupported.includes("capabilities"));
    const { controller, publications } = await open();
    assert.deepEqual(await driver.execute(controller, "capabilities"), { indicators: 1 });
    assert.equal(publications.length, 1);
    assert.equal(reads, 1);
    await controller.disconnect();
});

test("a changing array getter cannot insert a mutable object into registered limitations", () => {
    const definition = stub();
    const external = { name: "original" };
    let reads = 0;
    Object.defineProperty(definition.metadata.limitations, 0, {
        get() { return ++reads === 1 ? "Indicator only" : external; },
    });
    const driver = createDriverRegistry().register(definition);
    external.name = "mutated";
    assert.deepEqual(driver.metadata.limitations, ["Indicator only"]);
    assert.equal(reads, 1);
});

test("registration reads each metadata field, array element and handler once", async () => {
    const device = { ...indicator, type: "Light" };
    const definition = stub();
    definition.metadata.type = device.type;
    definition.identify = async () => device;
    definition.capabilities = async () => ({ indicators: 1 });
    const { metadata } = definition;
    for (const source of [metadata.targets[0], metadata.targets, metadata.operations, metadata.limitations,
        metadata, definition]) {
        for (const [key, value] of Object.entries(source)) {
            let read = false;
            Object.defineProperty(source, key, {
                get() {
                    assert(!read, `Repeated read of ${key}`);
                    read = true;
                    return value;
                },
            });
        }
    }
    const registry = createDriverRegistry();
    const driver = registry.register(definition);
    assert.equal(registry.select(device), driver);
    const { controller } = await open();
    assert.deepEqual(await driver.execute(controller, "identify"), device);
    assert.deepEqual(await driver.execute(controller, "capabilities"), { indicators: 1 });
    await controller.disconnect();
});

test("multiple exact targets and operations remain independent of their mutable sources", async () => {
    const definition = stub();
    const { metadata } = definition;
    const other = { ...indicator, firmware: "B", revision: "S", region: "Other" };
    metadata.targets.push({ firmware: "B", revision: "S", region: "Other" });
    definition.identify = async () => other;
    definition.capabilities = async () => ({ indicators: 2 });
    const registry = createDriverRegistry();
    const driver = registry.register(definition);
    metadata.model = "Changed";
    metadata.targets[0].firmware = "C";
    metadata.targets[1].revision = "T";
    metadata.targets[1].region = "Changed";
    metadata.targets.pop();
    metadata.limitations[0] = "Changed";
    metadata.operations[1] = "status";
    definition.identify = definition.capabilities = null;

    assert.equal(registry.select(indicator), driver);
    assert.equal(registry.select(other), driver);
    for (const field of ["firmware", "revision", "region"]) {
        const incomplete = { ...other };
        delete incomplete[field];
        const code = field === "firmware" ? "unsupported-firmware" : "identity-mismatch";
        assert.throws(() => registry.select(incomplete), { code });
        assert.throws(() => driver.verifyCompatibility(incomplete), { code });
    }
    const saved = driver.metadata;
    assert.deepEqual(saved.operations, ["identify", "capabilities"]);
    assert.deepEqual(saved.limitations, ["Indicator only"]);
    assert.throws(() => { saved.model = "Changed"; }, TypeError);
    assert.throws(() => { saved.targets[1].region = "Changed"; }, TypeError);
    assert.throws(() => saved.targets.pop(), TypeError);
    assert.throws(() => saved.operations.push("status"), TypeError);
    assert.throws(() => { saved.limitations[0] = "Changed"; }, TypeError);
    const { controller } = await open();
    assert.deepEqual(await driver.execute(controller, "identify"), other);
    assert.deepEqual(await driver.execute(controller, "capabilities"), { indicators: 2 });
    await controller.disconnect();
});

test("throwing getters abort registration without changing existing drivers or reserving the ID", () => {
    const failure = new Error("synthetic getter failure");
    for (const [source, key] of [
        [(d) => d.metadata, "id"], [(d) => d.metadata.targets[0], "region"],
        [(d) => d.metadata.operations, 1], [(d) => d, "capabilities"],
    ]) {
        const registry = createLabRegistry();
        const existing = registry.select(identity);
        const definition = stub();
        Object.defineProperty(source(definition), key, { get() { throw failure; } });
        assert.throws(() => registry.register(definition), (error) => error === failure);
        assert.throws(() => registry.get("test.indicator"), { code: "unknown-driver" });
        assert.throws(() => registry.select(indicator), { code: "unsupported-device" });
        assert.equal(registry.select(identity), existing);
        const valid = registry.register(stub());
        assert.equal(registry.select(indicator), valid);
    }
});

test("invalid first values and empty copied targets cannot publish a driver", () => {
    const registry = createDriverRegistry();
    const invalid = stub();
    let reads = 0;
    Object.defineProperty(invalid.metadata.targets[0], "revision", {
        get() { return ++reads === 1 ? undefined : "R"; },
    });
    const empty = stub();
    empty.metadata.targets[Symbol.iterator] = function* () {};
    for (const definition of [invalid, empty]) {
        assert.throws(() => registry.register(definition), { code: "invalid-driver" });
        assert.throws(() => registry.get("test.indicator"), { code: "unknown-driver" });
        assert.throws(() => registry.select(indicator), { code: "unsupported-device" });
    }
    assert.equal(reads, 1);
    const driver = registry.register(stub());
    assert.equal(registry.select(indicator), driver);
});

test("configuration support alone grants neither image access nor programming", async () => {
    const definition = stub();
    definition.metadata.configuration = true;
    const driver = createDriverRegistry().register(definition);
    assert.equal(driver.metadata.configuration, true);
    for (const operation of ["readConfiguration", "decodeConfiguration", "encodeConfiguration", "program"]) {
        assert(driver.unsupported.includes(operation));
        await assert.rejects(driver.execute(null, operation), { code: "unsupported-operation" });
    }
});

function imageDriver(readConfiguration) {
    const definition = stub("test.image");
    definition.metadata.configuration = true;
    definition.metadata.operations.push("readConfiguration");
    definition.identify = async () => indicator;
    definition.readConfiguration = readConfiguration;
    return createDriverRegistry().register(definition);
}

for (const scenario of ["changing bytes", "empty iterator", "changing summary"]) {
    test(`configuration snapshot preserves the validated response with ${scenario}`, async () => {
        const bytes = Uint8Array.of(41, 42);
        if (scenario === "empty iterator") bytes[Symbol.iterator] = function* () {};
        let byteReads = 0;
        let summaryReads = 0;
        const driver = imageDriver(async () => ({
            get bytes() {
                byteReads++;
                return scenario === "changing bytes" && byteReads > 2 ? new Uint8Array() : bytes;
            },
            get summary() {
                summaryReads++;
                return scenario === "changing summary" && summaryReads > 1 ? null : { size: 2 };
            },
        }));
        const { controller, publications } = await open();
        const result = await driver.execute(controller, "readConfiguration");
        const expected = { bytes: Uint8Array.of(41, 42), summary: { size: 2 } };
        assert.deepEqual(publications, [{ result: { operation: "readConfiguration", value: expected }, identity: indicator }]);
        assert.deepEqual(result, expected);
        assert.equal(byteReads, 1);
        assert.equal(summaryReads, 1);
        await controller.disconnect();
    });
}

test("configuration owns just the source view and nested summary for each read", async () => {
    const source = Uint8Array.of(9, 1, 2, 3, 8);
    const view = source.subarray(1, 4);
    view.slice = view.subarray = view[Symbol.iterator] = () => assert.fail("caller copy hook invoked");
    let sizes = 0;
    const names = ["original"];
    const summary = { get size() { sizes++; return 3; }, detail: { names } };
    const driver = imageDriver(async () => ({ bytes: view, summary }));
    const { controller, publications } = await open();
    const first = await driver.execute(controller, "readConfiguration");
    const second = await driver.execute(controller, "readConfiguration");
    assert.equal(sizes, 2);
    assert.equal(first.bytes.buffer.byteLength, 3);
    assert.notEqual(first.bytes.buffer, second.bytes.buffer);
    assert.notEqual(first.bytes.buffer, source.buffer);
    assert(!Object.isFrozen(summary));
    assert(!Object.isFrozen(summary.detail));
    source.fill(0);
    names[0] = "source changed";
    const expected = { bytes: Uint8Array.of(1, 2, 3), summary: { size: 3, detail: { names: ["original"] } } };
    assert.deepEqual(publications[0].result.value, expected);
    assert.deepEqual(first, expected);
    first.bytes.fill(5);
    first.summary.detail.names.push("first changed");
    assert.deepEqual(second, expected);
    assert.deepEqual(publications[1].result.value, expected);
    assert.deepEqual(names, ["source changed"]);
    await controller.disconnect();
});

test("configuration accepts a plain summary without size and rejects inconsistent captured sizes", async () => {
    const bytes = Uint8Array.of(1);
    const { controller, publications } = await open();
    let summary = { label: "sample" };
    const driver = imageDriver(async () => ({ bytes, summary }));
    assert.deepEqual(await driver.execute(controller, "readConfiguration"), { bytes, summary: { label: "sample" } });
    assert.deepEqual(controller.snapshot().verifiedIdentity, indicator);
    let reads = 0;
    summary = { get size() { return ++reads === 1 ? 2 : 1; } };
    assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
    assert.equal(reads, 1);
    assert.equal(publications.length, 1);
    assert.equal(controller.snapshot().operation.code, "invalid-image");
    assert.equal(controller.snapshot().verifiedIdentity, null);
    assert.equal(controller.snapshot().state, "Closed");
});

test("malformed configuration results close the session without partial publication", async () => {
    const bytes = Uint8Array.of(2);
    const detached = Uint8Array.of(1);
    structuredClone(detached, { transfer: [detached.buffer] });
    const { controller, publications } = await open();
    for (const value of [
        null, undefined, {}, { summary: {} }, { bytes },
        ...[null, new Uint8Array(), detached, [1], "1", bytes.buffer, new DataView(bytes.buffer),
            new Uint16Array(1), new Uint8ClampedArray(1)].map((image) => ({ bytes: image, summary: {} })),
        ...[null, [], 1, "ok", { fn() {} }, { size: undefined }, { size: "1" }, { size: 0 },
            { size: 2 }].map((summary) => ({ bytes, summary })),
    ]) {
        const driver = imageDriver(async () => value);
        assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
        const state = controller.snapshot();
        assert.equal(state.operation.code, "invalid-image");
        assert.equal(state.cleanup, null);
        assert.equal(state.verifiedIdentity, null);
        assert.equal(state.state, "Closed");
        assert.deepEqual(publications, []);
        await controller.connect();
    }
    await controller.disconnect();
});

test("throwing configuration getters retain the original cause separately from failed cleanup", async () => {
    for (const key of ["bytes", "summary", "size"]) {
        const cause = new Error("source failure");
        const failure = new Error(key, { cause });
        const cleanup = new Error("close failure");
        const response = { bytes: Uint8Array.of(3), summary: {} };
        Object.defineProperty(key === "size" ? response.summary : response, key, {
            enumerable: true, get() { throw failure; },
        });
        const driver = imageDriver(async () => response);
        const serial = createSimulator();
        const pick = serial.requestPort.bind(serial);
        serial.requestPort = async () => Object.assign(await pick(), { close() { throw cleanup; } });
        const { controller, publications } = await open({ serial });
        assert.equal(await driver.execute(controller, "readConfiguration"), undefined);
        const state = controller.snapshot();
        assert.equal(state.operation.code, "invalid-image");
        assert.equal(state.operation.error.cause, failure);
        assert.equal(state.operation.error.cause.cause, cause);
        assert.equal(state.cleanup.error, cleanup);
        assert.equal(state.verifiedIdentity, null);
        assert.deepEqual(publications, []);
        await controller.connect();
        assert.equal(controller.snapshot().state, "Faulted");
    }
});

test("selection and verification compare every target to a single identity snapshot", () => {
    const definition = stub();
    definition.metadata.targets.push({ firmware: "B", revision: "S", region: "Other" });
    const registry = createDriverRegistry();
    const driver = registry.register(definition);
    for (const check of [registry.select, driver.verifyCompatibility]) {
        let reads = 0;
        const supplied = { ...indicator, revision: "S", region: "Other",
            get firmware() { return ++reads === 1 ? "A" : "B"; } };
        assert.throws(() => check(supplied), { code: "identity-mismatch" });
        assert.equal(reads, 1);
    }
});

for (const operation of ["identify", "capabilities", "status"]) {
    test(`${operation} isolates nested response fields across publications`, async () => {
        const definition = stub();
        definition.identify = async () => indicator;
        if (operation === "status") definition.metadata.operations.push(operation);
        let reads = 0;
        const nested = { labels: ["first"], data: Uint8Array.of(7) };
        const response = {
            ...(operation === "identify" ? indicator : {}),
            get details() { reads++; return nested; },
        };
        definition[operation] = async () => response;
        const driver = createDriverRegistry().register(definition);
        const { controller, publications } = await open();
        const first = await driver.execute(controller, operation);
        nested.labels[0] = "second";
        nested.data[0] = 8;
        const second = await driver.execute(controller, operation);
        assert.equal(reads, 2);
        const original = { labels: ["first"], data: Uint8Array.of(7) };
        assert.deepEqual(first.details, original);
        assert.deepEqual(publications[0].result.value.details, original);
        assert.deepEqual(second.details, nested);
        second.details.labels.push("changed");
        assert.deepEqual(nested.labels, ["second"]);
        assert.deepEqual(first.details, original);
        await controller.disconnect();
    });
}

test("a malformed result from a registered implementation fails before publication", async () => {
    for (const [action, value, code] of [
        ["identify", null, "malformed"], ["capabilities", [], "malformed"],
        ["readConfiguration", { bytes: new Uint8Array(), summary: {} }, "invalid-image"],
        ["readConfiguration", { bytes: Uint8Array.of(1), summary: null }, "invalid-image"],
    ]) {
        const definition = stub();
        definition.identify = async () => indicator;
        if (action === "readConfiguration") {
            definition.metadata.configuration = true;
            definition.metadata.operations.push(action);
        }
        definition[action] = async () => value;
        const driver = createDriverRegistry().register(definition);
        const { controller, publications } = await open();
        await driver.execute(controller, action);
        assert.equal(controller.snapshot().operation.code, code);
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.deepEqual(publications, []);
    }
});

test("a second local driver uses the same controller with no analog or configuration assumptions", async () => {
    const registry = createLabRegistry();
    registry.register(stub());
    const driver = registry.select(indicator);
    let stream;
    const serial = {
        requestPort: () => Object.assign(new EventTarget(), {
            open() { this.readable = new ReadableStream({ start(value) { stream = value; } }); },
            simulate(name) { stream.enqueue(Uint8Array.of(name === "who" ? 7 : 1)); },
            close() { stream.close(); },
        }),
    };
    const { controller, calls, publications } = await open({ serial });
    assert.equal(driver.metadata.configuration, false);
    assert.deepEqual(await driver.execute(controller, "capabilities"), { indicators: 1 });
    assert.deepEqual(calls, [["who", undefined], ["features", undefined]]);
    assert.deepEqual(publications, [{ result: { operation: "capabilities", value: { indicators: 1 } }, identity: indicator }]);
    await assert.rejects(driver.execute(controller, "readConfiguration"), { code: "unsupported-operation" });
    assert.equal(calls.length, 2);
    await controller.disconnect();
});

test("unsupported operations never enter the controller, change state or use I/O", async () => {
    const { controller, calls, publications } = await open();
    const before = controller.snapshot();
    assert.deepEqual(labDriver.unsupported, [
        "decodeConfiguration", "encodeConfiguration", "program", "verifyReadback", "recover", "liveControl",
    ]);
    for (const operation of [...labDriver.unsupported, "reset", "unknown", "constructor"]) {
        await assert.rejects(labDriver.execute(controller, operation), { code: "unsupported-operation" });
    }
    assert.deepEqual(controller.snapshot(), before);
    assert.deepEqual(calls, []);
    assert.deepEqual(publications, []);
    await controller.disconnect();
});

test("the simulation driver verifies each request, returns independent images and separates fixture reset", async () => {
    const { controller, publications } = await open();
    assert.equal(labDriver.metadata.configuration, true);
    assert.deepEqual(await labDriver.execute(controller, "identify"), identity);
    assert.deepEqual(await labDriver.execute(controller, "capabilities"), { capacity: 128, modes: ["FM", "NFM"] });
    const first = await labDriver.execute(controller, "readConfiguration", "fragmented");
    assert.deepEqual(first.summary, { populated: 3, size: 3328, integrity: "Valid" });
    first.bytes.fill(0);
    first.summary.populated = 0;
    const next = await labDriver.execute(controller, "readConfiguration");
    assert.deepEqual(next.bytes, createVirtualRadio().snapshot());
    assert.equal(next.summary.populated, 3);
    assert.deepEqual(await labDriver.execute(controller, "status"), { original: true, integrity: true });
    assert.equal(publications.length, 5);
    assert.deepEqual(controller.snapshot().verifiedIdentity, identity);
    assert.deepEqual(await resetSimulation(controller), { original: true, integrity: true });
    assert.equal(controller.snapshot().verifiedIdentity, null);
    await assert.rejects(labDriver.execute(controller, "recover"), { code: "unsupported-operation" });
    await controller.disconnect();
});

for (const [action, reply] of [["capabilities", "capabilities"], ["readConfiguration", "memory"]]) {
    test(`${action} owns both replies and applies delay only to the requested reply`, async () => {
        const ready = Promise.withResolvers();
        const { controller, serial, calls, publications } = await open({
            intercept(name) { if (name === reply) ready.resolve(); },
        });
        const pending = labDriver.execute(controller, action, "delayed");
        await ready.promise;
        assert.equal(controller.snapshot().exchanging, true);
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.deepEqual(publications, []);
        await labDriver.execute(controller, "identify");
        await resetSimulation(controller);
        assert.deepEqual(calls, [["identify", undefined], [reply, "delayed"]]);
        serial.releaseResponse();
        const value = await pending;
        assert.deepEqual(publications, [{ result: { operation: action, value }, identity }]);
        await controller.disconnect();
        assert.equal(controller.snapshot().verifiedIdentity, null);
    });
}

test("a candidate cannot publish data when the connected device differs from the registration", async () => {
    for (const [patch, code] of [[{ model: "RL-OTHER" }, "invalid-identity"],
        [{ revision: "SIM-B" }, "invalid-identity"], [{ firmware: "SIM-1.1" }, "unsupported-firmware"]]) {
        const serial = createSimulator({ createDevice: () => createVirtualRadio(patch) });
        const { controller, calls, publications } = await open({ serial });
        assert.equal(await labDriver.execute(controller, "readConfiguration"), undefined);
        assert.deepEqual(calls, [["identify", undefined]]);
        assert.deepEqual(publications, []);
        assert.equal(controller.snapshot().operation.code, code);
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.equal(controller.snapshot().state, "Closed");
    }
});

test("registry compatibility is enforced even if the driver returns another well-formed identity", async () => {
    const driver = createDriverRegistry().register({ ...stub(), identify: async () => identity });
    const { controller, calls, publications } = await open();
    await driver.execute(controller, "capabilities");
    assert.equal(controller.snapshot().operation.code, "identity-mismatch");
    assert.deepEqual(publications, []);
    assert.deepEqual(calls, []);
});

test("failed re-identification invalidates prior verification and blocks the configuration request", async () => {
    const { controller, calls, publications } = await open();
    await labDriver.execute(controller, "identify");
    await labDriver.execute(controller, "readConfiguration", "unsupported-firmware");
    assert.deepEqual(calls, [["identify", undefined], ["identify", "unsupported-firmware"]]);
    assert.equal(publications.length, 1);
    assert.equal(controller.snapshot().verifiedIdentity, null);
    assert.equal(controller.snapshot().operation.code, "unsupported-firmware");
});

test("matching checksums cannot mask malformed settings, identity, header or mode in driver reads", async () => {
    for (const edit of [
        ...[10, 5, 4, 2, 3, 2].map((limit, index) => (image) => { image[128 + index] = limit; }),
        (image) => { image.copyWithin(59, 56, 63); image.set([0xef, 0xbb, 0xbf], 56); },
        (image) => { image[42] = 0; },
        (image) => { image[5] = 2; },
        (image) => { image[192] = 3; },
    ]) {
        const device = createVirtualRadio();
        const image = device.snapshot();
        edit(image);
        const hash = image.subarray(0, -4).reduce((h, byte) => Math.imul(h ^ byte, 16777619), 2166136261);
        new DataView(image.buffer).setUint32(image.length - 4, hash, true);
        const serial = createSimulator({ createDevice: () => ({ ...device, snapshot: () => image.slice() }) });
        const { controller, publications } = await open({ serial });
        assert.equal(await labDriver.execute(controller, "readConfiguration"), undefined);
        assert.deepEqual(publications, []);
        assert.equal(controller.snapshot().operation.code, "invalid-image");
        assert.equal(controller.snapshot().state, "Closed");
    }
});

for (const [action, fault, code] of [
    ["identify", "disconnect", "disconnected"], ["readConfiguration", "disconnect", "disconnected"],
    ["readConfiguration", "invalid-integrity", "invalid-integrity"],
    ["readConfiguration", "truncated", "disconnected"], ["capabilities", "malformed", "malformed"],
]) {
    test(`${action} / ${fault} discards all results until a clean reconnect`, async () => {
        const { controller, publications } = await open();
        await labDriver.execute(controller, action, fault);
        await new Promise(setImmediate);
        assert.equal(controller.snapshot().state, "Closed");
        assert.equal(controller.snapshot().operation.code, code);
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.deepEqual(publications, []);
        await controller.connect();
        assert.equal(controller.snapshot().verifiedIdentity, null);
        assert.deepEqual(await labDriver.execute(controller, "identify"), identity);
        await controller.disconnect();
    });
}

test("configuration deadline after internal identification retires the session and clears the timer", async () => {
    const timers = new Set();
    const clock = {
        setTimeout(fn) { timers.add(fn); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
    };
    const reading = Promise.withResolvers();
    const { controller, publications } = await open({
        clock, intercept(name) { if (name === "memory") reading.resolve(); },
    });
    const pending = labDriver.execute(controller, "readConfiguration", "missing");
    await reading.promise;
    assert.equal(timers.size, 1);
    const [expire] = timers;
    expire();
    await pending;
    assert.equal(timers.size, 0);
    assert.equal(controller.snapshot().state, "Closed");
    assert.equal(controller.snapshot().operation.code, "timeout");
    assert.deepEqual(publications, []);
});

test("disconnect between replies prevents a retired driver from sending or reading on a new session", async () => {
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const driver = createDriverRegistry().register({
        ...stub(),
        async identify() {
            started.resolve();
            await resume.promise;
            return indicator;
        },
    });
    const { controller, calls, publications, serial } = await open();
    const old = driver.execute(controller, "capabilities");
    await started.promise;
    await controller.disconnect();
    await controller.connect();
    const fresh = labDriver.execute(controller, "identify", "delayed");
    resume.resolve();
    await old;
    assert.deepEqual(calls, [["identify", "delayed"]]);
    assert.deepEqual(publications, []);
    assert.equal(controller.snapshot().exchanging, true);
    assert.equal(controller.snapshot().operation, null);
    serial.releaseResponse();
    assert.deepEqual(await fresh, identity);
    await controller.disconnect();
});

test("retired driver failures cannot replace a later diagnostic", async () => {
    const late = Promise.withResolvers();
    const driver = createDriverRegistry().register({ ...stub(), identify: () => late.promise });
    const { controller, publications } = await open();
    const old = driver.execute(controller, "identify");
    await controller.disconnect();
    await controller.connect();
    await labDriver.execute(controller, "identify", "invalid-identity");
    const diagnostic = controller.snapshot().operation;
    assert.equal(diagnostic.code, "invalid-identity");
    late.reject(new Error("old operation"));
    await old;
    assert.equal(controller.snapshot().operation, diagnostic);
    assert.deepEqual(publications, []);
});

test("driver errors retain their cause independently of a terminal cleanup failure", async () => {
    const cause = new Error("synthetic cause");
    const failure = new Error("synthetic reply failure", { cause });
    const cleanup = new Error("synthetic cleanup failure");
    const { controller, calls, publications } = await open({
        intercept(name, port) {
            if (name === "memory") {
                port.close = () => { throw cleanup; };
                throw failure;
            }
        },
    });
    await labDriver.execute(controller, "readConfiguration");
    const state = controller.snapshot();
    assert.equal(state.operation.error, failure);
    assert.equal(state.operation.error.cause, cause);
    assert.equal(state.cleanup.error, cleanup);
    assert.equal(state.state, "Faulted");
    await controller.connect();
    await controller.select();
    await labDriver.execute(controller, "identify");
    assert.equal(calls.length, 2);
    assert.deepEqual(publications, []);
});
