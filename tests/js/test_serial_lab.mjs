import assert from "node:assert/strict";
import test from "node:test";
import { capabilities, createConnectionController } from "./serial-lab/controller.mjs";
import { createSimulator } from "./serial-lab/simulator.mjs";

const options = Object.freeze({ baudRate: 12345 });

function laboratory(serial = createSimulator()) {
    const changes = [];
    const controller = createConnectionController(serial, options, (snapshot) => changes.push(snapshot));
    return { serial, controller, changes };
}

test("capability checks handle missing, incomplete and restricted APIs without invoking a picker", () => {
    const requestPort = () => assert.fail("Unexpected picker call");
    assert.deepEqual(capabilities({}), { secure: false, api: "Unavailable" });
    assert.deepEqual(capabilities({ isSecureContext: true, navigator: { serial: {} } }),
        { secure: true, api: "Unavailable" });
    assert.deepEqual(capabilities({ isSecureContext: false, navigator: { serial: { requestPort } } }),
        { secure: false, api: "Available" });
    const navigator = { get serial() { throw new DOMException("Restricted", "SecurityError"); } };
    assert.deepEqual(capabilities({ isSecureContext: true, navigator }), { secure: true, api: "Access restricted" });
});

test("selection is immediate and exclusive, with no implicit connection", async () => {
    const pending = Promise.withResolvers();
    let calls = 0;
    const { controller } = laboratory({
        requestPort() {
            calls++;
            return pending.promise;
        },
    });
    await controller.connect();
    assert.equal(calls, 0);
    const selecting = controller.select();
    assert.equal(calls, 1);
    await controller.select();
    await controller.connect();
    assert.equal(controller.snapshot().selecting, true);
    assert.equal(calls, 1);
    pending.resolve(await createSimulator().requestPort());
    await selecting;
    assert.equal(controller.snapshot().state, "Closed");
    assert.equal(controller.snapshot().selected, true);
});

test("selection failures remove a prior selection and distinguish cancellation and permission", async () => {
    const { controller, serial } = laboratory();
    for (const [scenario, code] of [["cancel", "cancelled"], ["denied", "permission-denied"]]) {
        serial.scenario = "normal";
        await controller.select();
        serial.scenario = scenario;
        await controller.select();
        await controller.connect();
        const snapshot = controller.snapshot();
        assert.equal(snapshot.state, "Closed");
        assert.equal(snapshot.selected, false);
        assert.equal(snapshot.operation.code, code);
        assert.equal(snapshot.cleanup, null);
    }
});

test("unsupported picker and missing port functionality fail without acquiring a session", async () => {
    for (const serial of [{}, { requestPort: () => ({}) }]) {
        const { controller } = laboratory(serial);
        await controller.select();
        assert.equal(controller.snapshot().selected, false);
        assert.ok(controller.snapshot().operation);
    }
});

test("device absence and failed opens leave selection available for explicit recovery", async () => {
    const { serial, controller } = laboratory();
    for (const [mode, code] of [["unavailable", "unavailable"], ["open-failure", "open-failed"]]) {
        serial.scenario = mode;
        await controller.select();
        await controller.connect();
        assert.equal(controller.snapshot().operation.code, code);
        assert.equal(controller.snapshot().state, "Closed");
        assert.equal(controller.snapshot().cleanup, null);
    }
    serial.scenario = "normal";
    await controller.select();
    await controller.connect();
    assert.equal(controller.snapshot().state, "Open");
    await controller.disconnect();
});

test("delayed opening blocks overlap, and close retires the attempt before its completion", async () => {
    const { controller, changes, serial } = laboratory();
    serial.scenario = "delayed";
    await controller.select();
    const opening = controller.connect();
    await controller.connect();
    await controller.select();
    const closing = controller.disconnect();
    await controller.connect();
    assert.equal(controller.snapshot().state, "Closing");
    serial.finishOpen();
    await Promise.all([opening, closing]);
    assert.deepEqual(changes.map(({ state }) => state), ["Closed", "Closed", "Opening", "Closing", "Closed"]);
    assert.equal(controller.snapshot().operation, null);
});

test("unexpected disconnect waits for cleanup and ignores a retired listener after reconnect", async () => {
    const cleanup = Promise.withResolvers();
    const started = Promise.withResolvers();
    let closes = 0;
    let current;
    const port = {
        addEventListener(type, listener) { current = listener; },
        removeEventListener(type, listener) { assert.equal(current, listener); },
        open(value) {
            assert.equal(value, options);
            this.readable = new ReadableStream();
        },
        close() {
            closes++;
            started.resolve();
            return cleanup.promise;
        },
    };
    const { controller, changes } = laboratory({ requestPort: () => port });
    await controller.select();
    await controller.connect();
    const retired = current;
    retired();
    await started.promise;
    assert.equal(controller.snapshot().state, "Closing");
    await controller.connect();
    await controller.disconnect();
    assert.equal(closes, 1);
    cleanup.resolve();
    await new Promise(setImmediate);
    assert.equal(controller.snapshot().state, "Closed");
    assert.equal(controller.snapshot().operation.code, "disconnected");
    await controller.connect();
    const count = changes.length;
    retired();
    assert.equal(changes.length, count);
    assert.equal(controller.snapshot().state, "Open");
    assert.equal(controller.snapshot().operation, null);
    await controller.disconnect();
});

test("failed cleanup is terminal for both explicit and unexpected disconnects", async () => {
    for (const unexpected of [false, true]) {
        const { controller, serial } = laboratory();
        serial.scenario = "cleanup-failure";
        await controller.select();
        await controller.connect();
        if (unexpected) serial.unplug();
        else await controller.disconnect();
        await new Promise(setImmediate);
        const fault = controller.snapshot();
        assert.equal(fault.state, "Faulted");
        assert.equal(fault.operation?.code, unexpected ? "disconnected" : undefined);
        assert.equal(fault.cleanup.code, "cleanup-failed");
        controller.resetSelection();
        await controller.select();
        await controller.connect();
        await controller.disconnect();
        assert.strictEqual(controller.snapshot().cleanup.error, fault.cleanup.error);
        assert.equal(controller.snapshot().state, "Faulted");
    }
});

test("interrupted acquisition preserves both reader and rollback errors", async () => {
    const started = Promise.withResolvers();
    const opening = Promise.withResolvers();
    const setup = new Error("Synthetic setup failure");
    const rollback = new Error("Synthetic cleanup failure");
    const port = Object.assign(new EventTarget(), {
        open() {
            started.resolve();
            return opening.promise;
        },
        readable: { getReader() { throw setup; } },
        close() { throw rollback; },
    });
    const { controller } = laboratory({ requestPort: () => port });
    await controller.select();
    const connected = controller.connect();
    await started.promise;
    const disconnected = controller.disconnect();
    opening.resolve();
    await Promise.all([connected, disconnected]);
    assert.equal(controller.snapshot().state, "Faulted");
    assert.strictEqual(controller.snapshot().operation.error, setup);
    assert.strictEqual(controller.snapshot().cleanup.error, rollback);
});
