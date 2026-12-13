import assert from "node:assert/strict";
import test from "node:test";
import { createSerialReadTransport } from "./helpers/mock-web-serial.mjs";
import { createReadSession, scriptedTransport } from "./helpers/read-only-transport.mjs";

const bytes = (...values) => Uint8Array.of(...values);

// Inject the same controlled steps at each adapter's native boundary. The fake
// reader can deliberately finish after cancellation to exercise stale callbacks.
function scripted({ open, read, close }) {
    return scriptedTransport([[read], [read]], { onOpen: open, onClose: close });
}

function serial({ open, read, close }) {
    return createSerialReadTransport({
        open, close,
        readable: {
            getReader() {
                return {
                    async read() {
                        const value = await read();
                        return { done: value === null, value };
                    },
                    cancel() {},
                    releaseLock() {},
                };
            },
        },
    }, { baudRate: 12345 });
}

function fixture(factory, hooks = {}) {
    const calls = { opens: 0, closes: 0 };
    const transport = factory({
        open() {
            calls.opens++;
            return hooks.open?.();
        },
        read: hooks.read ?? (() => bytes(17)),
        close() {
            calls.closes++;
            return hooks.close?.();
        },
    });
    return { calls, transport, session: createReadSession(transport) };
}

function checkState(owner, state, readPending = false) {
    assert.equal(owner.state, state);
    assert.equal(owner.readPending, readPending);
}

for (const factory of [scripted, serial]) {
    const name = factory.name;

    test(`${name}: one owner, one read, and one cleanup per handle`, async () => {
        const opening = Promise.withResolvers();
        const reading = Promise.withResolvers();
        const closing = Promise.withResolvers();
        const { calls, transport } = fixture(factory, {
            open: () => opening.promise, read: () => reading.promise, close: () => closing.promise,
        });
        checkState(transport, "Closed");
        assert.throws(() => { transport.state = "Open"; }, TypeError);
        const first = transport.open();
        checkState(transport, "Opening");
        await assert.rejects(transport.open(), { code: "already-open" });
        opening.resolve();
        const handle = await first;
        checkState(transport, "Open");
        await assert.rejects(transport.open(), { code: "already-open" });
        const read = handle.read();
        checkState(transport, "Open", true);
        await assert.rejects(handle.read(), { code: "read-in-progress" });
        reading.resolve(bytes(1, 2));
        assert.deepEqual(await read, bytes(1, 2));
        checkState(transport, "Open");
        const closed = handle.close();
        assert.strictEqual(handle.close(), closed);
        checkState(transport, "Closing");
        await assert.rejects(handle.read(), { code: "closed" });
        await assert.rejects(transport.open(), { code: "already-open" });
        assert.deepEqual(calls, { opens: 1, closes: 1 });
        closing.resolve();
        await closed;
        checkState(transport, "Closed");
        const second = await transport.open();
        assert.notEqual(second, handle);
        await assert.rejects(handle.read(), { code: "closed" });
        assert.strictEqual(handle.close(), closed);
        checkState(transport, "Open");
        await second.close();
        assert.deepEqual(calls, { opens: 2, closes: 2 });
    });

    test(`${name}: failed acquisition preserves the exception and permits explicit retry`, async () => {
        const cause = new Error("Synthetic cause");
        const failure = Object.freeze(Object.assign(new Error("Open rejected", { cause }), { code: 7 }));
        let fail = true;
        const { calls, transport, session } = fixture(factory, {
            open() { if (fail) throw failure; },
        });
        await assert.rejects(session.open(), (error) => error === failure && error.cause === cause);
        for (const owner of [session, transport]) {
            checkState(owner, "Closed");
            assert.equal(owner.diagnostics.operation.code, "open-failed");
            assert.equal(owner.diagnostics.operation.error, failure);
            assert.equal(owner.diagnostics.cleanup, null);
            assert.ok(Object.isFrozen(owner.diagnostics.operation));
        }
        assert.deepEqual(calls, { opens: 1, closes: 0 });
        fail = false;
        await session.open();
        assert.equal(session.diagnostics.operation, null);
        await session.close();
    });

    test(`${name}: closing while opening waits for the acquired handle to be released`, async () => {
        const started = Promise.withResolvers();
        const opening = Promise.withResolvers();
        const { calls, session } = fixture(factory, {
            open() {
                started.resolve();
                return opening.promise;
            },
        });
        const opened = assert.rejects(session.open(), { code: "closed" });
        checkState(session, "Opening");
        await started.promise;
        await assert.rejects(session.open(), { code: "already-open" });
        await assert.rejects(session.readExactly(1), { code: "not-open" });
        const closing = session.close();
        checkState(session, "Closing");
        opening.resolve();
        await Promise.all([opened, closing]);
        checkState(session, "Closed");
        assert.deepEqual(calls, { opens: 1, closes: 1 });
    });

    test(`${name}: only a successful close releases a waiting session open`, async () => {
        const cleanup = Promise.withResolvers();
        const { calls, session } = fixture(factory, { close: () => cleanup.promise });
        await session.open();
        const closing = session.close();
        assert.strictEqual(session.close(), closing);
        const reopening = session.open();
        await assert.rejects(session.open(), { code: "already-open" });
        checkState(session, "Closing");
        assert.equal(calls.opens, 1);
        cleanup.resolve();
        await Promise.all([closing, reopening]);
        checkState(session, "Open");
        assert.deepEqual(await session.readExactly(1), bytes(17));
        await session.close();
    });

    test(`${name}: timeout and cancellation keep their codes if queued reopen fails cleanup`, async () => {
        for (const code of ["timeout", "cancelled"]) {
            const cleanup = Promise.withResolvers();
            const failure = new Error("Cleanup rejected");
            const controller = new AbortController();
            const { transport, calls } = fixture(factory, {
                read: () => new Promise(() => {}),
                close: () => cleanup.promise,
            });
            let expire;
            const clock = {
                setTimeout(callback) { expire = callback; },
                clearTimeout() { expire = null; },
            };
            const session = createReadSession(transport, { clock });
            await session.open();
            const pending = assert.rejects(session.readExactly(1, { signal: controller.signal }), { code });
            if (code === "timeout") expire();
            else controller.abort();
            await pending;
            assert.equal(expire, null);
            checkState(session, "Closing");
            const waiting = assert.rejects(session.open(), (error) => error === failure);
            cleanup.reject(failure);
            await waiting;
            checkState(session, "Faulted");
            assert.equal(session.diagnostics.operation.code, code);
            assert.equal(session.diagnostics.cleanup.error, failure);
            assert.deepEqual(calls, { opens: 1, closes: 1 });
        }
    });

    test(`${name}: EOF and malformed chunks retire reads with distinct codes`, async () => {
        for (const [chunk, code] of [[null, "disconnected"], [[], "invalid-chunk"], [bytes(), "invalid-chunk"]]) {
            const { session, calls } = fixture(factory, { read: () => chunk });
            await session.open();
            await assert.rejects(session.readExactly(0), { code: "invalid-length" });
            await assert.rejects(session.readExactly(1), { code });
            await session.close();
            checkState(session, "Closed");
            assert.equal(session.diagnostics.operation.code, code);
            assert.equal(session.diagnostics.cleanup, null);
            assert.deepEqual(calls, { opens: 1, closes: 1 });
        }
    });

    test(`${name}: end of stream stops chunk reads but the owner must still close`, async () => {
        const { transport, calls } = fixture(factory, { read: () => null });
        const handle = await transport.open();
        assert.equal(await handle.read(), null);
        await assert.rejects(handle.read(), { code: "closed" });
        await assert.rejects(transport.open(), { code: "already-open" });
        assert.equal(calls.closes, 0);
        await handle.close();
        checkState(transport, "Closed");
        assert.equal(calls.closes, 1);
    });

    test(`${name}: late bytes and failures cannot disturb a new pending read`, async () => {
        for (const reject of [false, true]) {
            const old = Promise.withResolvers();
            const fresh = Promise.withResolvers();
            let step = old;
            const { transport, session } = fixture(factory, { read: () => step.promise });
            await session.open();
            const retired = assert.rejects(session.readExactly(1), { code: "closed" });
            checkState(session, "Open", true);
            await session.close();
            await retired;
            step = fresh;
            await session.open();
            const pending = session.readExactly(1);
            if (reject) old.reject(new Error("Retired failure"));
            else old.resolve(bytes(88));
            // Drain the retired reader's promise chain before inspecting the new owner.
            await new Promise(setImmediate);
            for (const owner of [session, transport]) {
                checkState(owner, "Open", true);
                assert.equal(owner.diagnostics.operation, null);
            }
            await assert.rejects(session.readExactly(1), { code: "read-in-progress" });
            fresh.resolve(bytes(99));
            assert.deepEqual(await pending, bytes(99));
            await session.close();
        }
    });

    test(`${name}: cleanup failure is terminal and preserves the separate read failure`, async () => {
        const failure = new Error("Synthetic read failure", { cause: new Error("Stream error") });
        const cleanup = Promise.withResolvers();
        const closeFailure = new Error("Synthetic close failure");
        const { calls, session, transport } = fixture(factory, {
            read() { throw failure; },
            close: () => cleanup.promise,
        });
        await session.open();
        await assert.rejects(session.readExactly(1), (error) => error === failure);
        checkState(session, "Closing");
        const waiting = assert.rejects(session.open(), (error) => error === closeFailure);
        cleanup.reject(closeFailure);
        await waiting;
        for (const owner of [session, transport]) {
            checkState(owner, "Faulted");
            assert.equal(owner.diagnostics.operation.code, "read-failed");
            assert.equal(owner.diagnostics.operation.error, failure);
            assert.equal(owner.diagnostics.cleanup.code, "cleanup-failed");
            assert.equal(owner.diagnostics.cleanup.error, closeFailure);
            await assert.rejects(owner.open(), (error) => error === closeFailure);
        }
        await assert.rejects(session.close(), (error) => error === closeFailure);
        assert.deepEqual(calls, { opens: 1, closes: 1 });
    });
}

test("a failed reader unlock leaves cleanup uncertain and blocks reuse", async () => {
    const failure = new Error("Reader lock retained");
    let releases = 0;
    const transport = createSerialReadTransport({
        open() {},
        readable: {
            getReader() {
                return {
                    releaseLock() {
                        releases++;
                        throw failure;
                    },
                };
            },
        },
        close() { assert.fail("The reader still holds the lock."); },
    }, { baudRate: 12345 });
    const handle = await transport.open();
    const closing = handle.close();
    await assert.rejects(closing, (error) => error === failure);
    assert.strictEqual(handle.close(), closing);
    checkState(transport, "Faulted");
    await assert.rejects(transport.open(), (error) => error === failure);
    assert.equal(releases, 1);
});

test("reader setup and rollback failures stay separate even when close interrupts open", async () => {
    const failed = new Error("Reader setup failed");
    const rollback = new Error("Port close failed");
    const started = Promise.withResolvers();
    const pending = Promise.withResolvers();
    const transport = createSerialReadTransport({
        open() {},
        readable: { getReader() { throw failed; } },
        close() {
            started.resolve();
            return pending.promise;
        },
    }, { baudRate: 12345 });
    const session = createReadSession(transport);
    const opening = assert.rejects(session.open(), (error) => error === rollback);
    await started.promise;
    checkState(session, "Closing");
    const closing = assert.rejects(session.close(), (error) => error === rollback);
    pending.reject(rollback);
    await Promise.all([opening, closing]);
    for (const owner of [session, transport]) {
        checkState(owner, "Faulted");
        assert.equal(owner.diagnostics.operation.error, failed);
        assert.equal(owner.diagnostics.cleanup.error, rollback);
        await assert.rejects(owner.open(), (error) => error === rollback);
    }
});

function checkFailure(record, code, error) {
    assert.equal(record?.code, code);
    assert.strictEqual(record.error, error);
    assert.strictEqual(record.error.cause, error.cause);
}

for (const factory of [scripted, serial]) {
    test(`${factory.name}: interrupted acquisition failure remains visible after close`, async () => {
        const started = Promise.withResolvers();
        const acquisition = Promise.withResolvers();
        const failure = new Error("Acquire failed", { cause: new Error("Endpoint unavailable") });
        const { session, transport, calls } = fixture(factory, {
            open() {
                started.resolve();
                return acquisition.promise;
            },
        });
        const opening = assert.rejects(session.open(), (error) => error === failure);
        await started.promise;
        const closing = session.close();
        checkState(session, "Closing");
        acquisition.reject(failure);
        await Promise.all([opening, closing]);
        assert.deepEqual(calls, { opens: 1, closes: 0 });
        for (const owner of [transport, session]) {
            checkState(owner, "Closed");
            assert.equal(owner.diagnostics.cleanup, null);
            checkFailure(owner.diagnostics.operation, "open-failed", failure);
        }
    });

    test(`${factory.name}: closing a successful acquisition records no operation failure`, async () => {
        const started = Promise.withResolvers();
        const acquisition = Promise.withResolvers();
        const { session, transport, calls } = fixture(factory, {
            open() {
                started.resolve();
                return acquisition.promise;
            },
        });
        const opening = assert.rejects(session.open(), { code: "closed" });
        await started.promise;
        const closing = session.close();
        acquisition.resolve();
        await Promise.all([opening, closing]);
        assert.deepEqual(calls, { opens: 1, closes: 1 });
        for (const owner of [transport, session]) {
            checkState(owner, "Closed");
            assert.deepEqual(owner.diagnostics, { operation: null, cleanup: null });
        }
    });

    test(`${factory.name}: retired read completions preserve a newer open diagnostic`, async () => {
        for (const reject of [true, false]) {
            const old = Promise.withResolvers();
            const failure = new Error("New acquisition failed", { cause: new Error("Unavailable") });
            const { session, transport, calls } = fixture(factory, {
                open() { if (calls.opens === 2) throw failure; },
                read: () => old.promise,
            });
            await session.open();
            const read = assert.rejects(session.readExactly(1), { code: "closed" });
            await session.close();
            await read;
            await assert.rejects(session.open(), (error) => error === failure);
            if (reject) old.reject(new Error("Retired read failed"));
            else old.resolve(bytes(55));
            await new Promise(setImmediate);
            for (const owner of [transport, session]) {
                checkState(owner, "Closed");
                checkFailure(owner.diagnostics.operation, "open-failed", failure);
                assert.equal(owner.diagnostics.cleanup, null);
            }
        }
    });
}

for (const failRollback of [false, true]) {
    const outcome = failRollback ? "failed" : "successful";
    test(`serial: interrupted reader setup failure survives ${outcome} rollback`, async () => {
        const setup = new Error("Reader setup failed", { cause: new Error("Stream unavailable") });
        const rollback = new Error("Rollback failed", { cause: new Error("Port still busy") });
        const started = Promise.withResolvers();
        const cleanup = Promise.withResolvers();
        let closes = 0;
        const transport = createSerialReadTransport({
            open() {},
            readable: { getReader() { throw setup; } },
            close() {
                closes++;
                started.resolve();
                return cleanup.promise;
            },
        }, { baudRate: 12345 });
        const session = createReadSession(transport);
        const expected = failRollback ? rollback : setup;
        const opening = assert.rejects(session.open(), (error) => error === expected);
        await started.promise;
        const closing = session.close();
        assert.strictEqual(session.close(), closing);
        if (failRollback) {
            const rejected = assert.rejects(closing, (error) => error === rollback);
            const queued = assert.rejects(session.open(), (error) => error === rollback);
            cleanup.reject(rollback);
            await Promise.all([rejected, queued]);
        } else {
            cleanup.resolve();
            await closing;
        }
        await opening;
        for (const owner of [transport, session]) {
            checkState(owner, failRollback ? "Faulted" : "Closed");
            checkFailure(owner.diagnostics.operation, "open-failed", setup);
            if (failRollback) checkFailure(owner.diagnostics.cleanup, "cleanup-failed", rollback);
            else assert.equal(owner.diagnostics.cleanup, null);
        }
        assert.equal(closes, 1);
    });
}
