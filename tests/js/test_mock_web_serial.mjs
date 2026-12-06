import assert from "node:assert/strict";
import test from "node:test";
import { pickSerialPort, createSerialReadTransport } from "./helpers/mock-web-serial.mjs";
import { createReadSession } from "./helpers/read-only-transport.mjs";

const bytes = (...values) => Uint8Array.of(...values);
// Arbitrary fixture value for fake ports only.
const portOptions = Object.freeze({ baudRate: 12345 });

function fakePort({ readable = null, open = () => {}, close = () => {} } = {}) {
    const calls = [];
    const port = {
        readable,
        open(options) {
            calls.push(["open", options]);
            return open();
        },
        close() {
            calls.push(["close"]);
            return close();
        },
        get writable() {
            assert.fail("The read-only adapter must never access the writable stream.");
        },
    };
    return { port, calls };
}

test("explicit picker reports an unavailable injected API without a port", async () => {
    for (const api of [undefined, null, {}]) {
        await assert.rejects(pickSerialPort(api), /selection is unavailable/);
    }
});

test("picker runs immediately with caller options and propagates cancellation", async () => {
    const { port, calls } = fakePort();
    const pickerOptions = { filters: [{ usbVendorId: 0x1234 }] };
    let requests = 0;
    const serial = {
        requestPort(options) {
            assert.strictEqual(this, serial);
            assert.strictEqual(options, pickerOptions);
            requests += 1;
            return Promise.resolve(port);
        },
    };
    const selection = pickSerialPort(serial, pickerOptions);
    assert.equal(requests, 1);
    assert.strictEqual(await selection, port);
    createSerialReadTransport(port, portOptions);
    assert.deepEqual(calls, []);

    const cancelled = new DOMException("No port selected.", "NotFoundError");
    await assert.rejects(pickSerialPort({ requestPort: () => Promise.reject(cancelled) }),
        (error) => error === cancelled);
});

test("open requires explicit options and propagates the original open failure", async () => {
    const failure = new Error("Mock port open failed.");
    const { port, calls } = fakePort({ open: () => Promise.reject(failure) });
    assert.throws(() => createSerialReadTransport(port), /explicit port options/i);
    const adapter = createSerialReadTransport(port, portOptions);
    assert.deepEqual(calls, []);
    await assert.rejects(adapter.open(), (error) => error === failure);
    assert.deepEqual(calls, [["open", portOptions]]);
    assert.strictEqual(calls[0][1], portOptions);
});

test("an open port without a readable stream is closed during rollback", async () => {
    const { port, calls } = fakePort();
    const adapter = createSerialReadTransport(port, portOptions);
    await assert.rejects(adapter.open(), /no readable stream/);
    assert.deepEqual(calls, [["open", portOptions], ["close"]]);
});

test("fragmented serial chunks and leftovers pass through the existing session helper", async () => {
    const stream = new ReadableStream({
        start(controller) {
            controller.enqueue(bytes(11));
            controller.enqueue(bytes(12, 13, 14));
        },
    });
    const { port, calls } = fakePort({
        readable: stream,
        close: () => assert.equal(stream.locked, false),
    });
    const session = createReadSession(createSerialReadTransport(port, portOptions));
    await session.open();
    assert.equal(stream.locked, true);
    assert.deepEqual(await session.readExactly(3), bytes(11, 12, 13));
    assert.deepEqual(await session.readExactly(1), bytes(14));
    await session.close();
    assert.deepEqual(calls, [["open", portOptions], ["close"]]);
});

test("stream end terminates the session and a stream error keeps its original identity", async () => {
    const failure = new Error("Mock stream failed.");
    for (const ended of [true, false]) {
        let controller;
        const stream = new ReadableStream({ start(value) { controller = value; } });
        const { port, calls } = fakePort({
            readable: stream,
            close: () => assert.equal(stream.locked, false),
        });
        const session = createReadSession(createSerialReadTransport(port, portOptions));
        await session.open();
        const result = assert.rejects(session.readExactly(1), ended
            ? { code: "disconnected" }
            : (error) => error === failure);
        if (ended) controller.close();
        else controller.error(failure);
        await result;
        await assert.rejects(session.readExactly(1), { code: "not-open" });
        await session.close();
        assert.deepEqual(calls, [["open", portOptions], ["close"]]);
    }
});

test("close cancels a pending read, releases the lock, then closes once while picker stays immediate", async () => {
    const events = [];
    const cancelling = Promise.withResolvers();
    const cancelResult = Promise.withResolvers();
    const stream = new ReadableStream({
        cancel() {
            events.push("cancel");
            cancelling.resolve();
            return cancelResult.promise;
        },
    });
    const { port, calls } = fakePort({
        readable: {
            getReader() {
                const reader = stream.getReader();
                return {
                    read: () => reader.read(),
                    cancel: () => reader.cancel(),
                    releaseLock() {
                        events.push("release");
                        reader.releaseLock();
                    },
                };
            },
        },
        close() {
            assert.equal(stream.locked, false);
            events.push("close");
        },
    });
    const adapter = createSerialReadTransport(port, portOptions);
    const handle = await adapter.open();
    const pendingRead = handle.read();
    const closed = handle.close();
    assert.strictEqual(handle.close(), closed);
    await cancelling.promise;
    assert.deepEqual(events, ["cancel"]);
    assert.equal(await pendingRead, null);
    const selection = pickSerialPort({
        requestPort() {
            events.push("pick");
            return Promise.resolve(port);
        },
    });
    assert.deepEqual(events, ["cancel", "pick"]);
    assert.strictEqual(await selection, port);
    await assert.rejects(adapter.open(), /already open or changing state/);
    cancelResult.resolve();
    await closed;
    assert.strictEqual(handle.close(), closed);
    assert.deepEqual(events, ["cancel", "pick", "release", "close"]);
    assert.deepEqual(calls, [["open", portOptions], ["close"]]);
});

test("port close rejection blocks both adapter and session reopen without retry", async () => {
    const failure = new Error("Mock port close failed.");
    const stream = new ReadableStream();
    const { port, calls } = fakePort({
        readable: stream,
        close() {
            assert.equal(stream.locked, false);
            return Promise.reject(failure);
        },
    });
    const adapter = createSerialReadTransport(port, portOptions);
    const session = createReadSession(adapter);
    await session.open();
    for (const operation of [session.close, session.open, adapter.open, session.close]) {
        await assert.rejects(operation(), (error) => error === failure);
    }
    assert.deepEqual(calls, [["open", portOptions], ["close"]]);
});

test("failed cancellation retains the first cleanup error even if port close also fails", async () => {
    const failure = new Error("Mock reader cancellation failed.");
    const stream = new ReadableStream({ cancel: () => Promise.reject(failure) });
    const { port, calls } = fakePort({
        readable: stream,
        close() {
            assert.equal(stream.locked, false);
            throw new Error("Later mock port close failure.");
        },
    });
    const adapter = createSerialReadTransport(port, portOptions);
    const handle = await adapter.open();
    const pendingRead = handle.read();
    const closed = handle.close();
    assert.strictEqual(handle.close(), closed);
    await assert.rejects(closed, (error) => error === failure);
    assert.equal(await pendingRead, null);
    await assert.rejects(adapter.open(), (error) => error === failure);
    assert.deepEqual(calls, [["open", portOptions], ["close"]]);
});

test("failed rollback after opening without a stream also prevents reopen", async () => {
    const failure = new Error("Mock port rollback failed.");
    const { port, calls } = fakePort({ close: () => Promise.reject(failure) });
    const adapter = createSerialReadTransport(port, portOptions);
    await assert.rejects(adapter.open(), (error) => error === failure);
    await assert.rejects(adapter.open(), (error) => error === failure);
    assert.deepEqual(calls, [["open", portOptions], ["close"]]);
});
