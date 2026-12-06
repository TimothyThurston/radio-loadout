import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { createReadSession, scriptedTransport } from "./helpers/read-only-transport.mjs";

const bytes = (...values) => Uint8Array.of(...values);

function manualClock() {
    const pending = new Map();
    return {
        pending,
        setTimeout(callback, delay) {
            const timer = Symbol();
            pending.set(timer, { callback, delay });
            return timer;
        },
        clearTimeout(timer) {
            pending.delete(timer);
        },
        expireRead() {
            assert.equal(pending.size, 1);
            const [timer, { callback }] = pending.entries().next().value;
            pending.delete(timer);
            callback();
        },
    };
}

function harness(scripts, options) {
    const clock = manualClock();
    const transport = scriptedTransport(scripts);
    return { clock, transport, session: createReadSession(transport, { ...options, clock }) };
}

function pausedRead() {
    const started = Promise.withResolvers();
    const completion = Promise.withResolvers();
    return {
        started: started.promise,
        read() {
            started.resolve();
            return completion.promise;
        },
        resolve: completion.resolve,
        reject: completion.reject,
    };
}

test("exact reads assemble split chunks and reuse excess bytes in the same session", async () => {
    const { clock, transport, session } = harness([[bytes(11), bytes(12, 13, 14, 15), bytes(16)]]);
    await session.open();
    assert.deepEqual(await session.readExactly(3), bytes(11, 12, 13));
    assert.deepEqual(await session.readExactly(1), bytes(14));
    assert.equal(transport.connections[0].reads, 2);
    assert.deepEqual(await session.readExactly(2), bytes(15, 16));
    assert.equal(transport.connections[0].reads, 3);
    assert.equal(clock.pending.size, 0);
    await session.close();
    assert.equal(transport.connections[0].closes, 1);
});

test("invalid lengths and overlapping reads fail without disturbing an in-progress read", async () => {
    const pending = pausedRead();
    const { clock, transport, session } = harness([[pending.read]], { maxReadLength: 4 });
    await assert.rejects(session.readExactly(1), { code: "not-open" });
    await session.open();
    for (const length of [0, -1, 1.5, "2", NaN, Infinity, 5]) {
        await assert.rejects(session.readExactly(length), RangeError);
    }
    assert.equal(transport.connections[0].reads, 0);
    assert.equal(clock.pending.size, 0);
    const read = session.readExactly(4);
    await pending.started;
    await assert.rejects(session.readExactly(1), { code: "read-in-progress" });
    assert.equal(clock.pending.size, 1);
    pending.resolve(bytes(21, 22, 23, 24));
    assert.deepEqual(await read, bytes(21, 22, 23, 24));
    assert.equal(clock.pending.size, 0);
    await session.close();
});

test("malformed and oversized chunks invalidate the session without retaining bytes", async () => {
    for (const chunk of [[], bytes(), bytes(31, 32, 33)]) {
        const { clock, transport, session } = harness([[chunk]], { maxReadLength: 2 });
        await session.open();
        await assert.rejects(session.readExactly(1), { code: "invalid-chunk" });
        await assert.rejects(session.readExactly(1), { code: "not-open" });
        await session.close();
        assert.equal(clock.pending.size, 0);
        assert.equal(transport.connections[0].closes, 1);
    }
});

test("a deadline expires after partial data and late bytes cannot satisfy a reopened read", async () => {
    const old = pausedRead();
    const fresh = pausedRead();
    const { clock, transport, session } = harness([[bytes(41), old.read], [fresh.read]], { timeoutMs: 23 });
    await session.open();
    const expired = assert.rejects(session.readExactly(2), { code: "timeout" });
    await old.started;
    assert.deepEqual([...clock.pending.values()].map(({ delay }) => delay), [23]);
    clock.expireRead();
    await expired;
    await assert.rejects(session.readExactly(1), { code: "not-open" });
    assert.equal(clock.pending.size, 0);

    await session.open();
    assert.equal(transport.connections[0].closes, 1);
    const read = session.readExactly(2);
    await fresh.started;
    old.resolve(bytes(42, 43, 44));
    fresh.resolve(bytes(51, 52, 53));
    assert.deepEqual(await read, bytes(51, 52));
    assert.deepEqual(await session.readExactly(1), bytes(53));
    assert.equal(clock.pending.size, 0);
    await session.close();
});

test("pre-cancellation preserves the session while cancellation during a read retires it", async () => {
    const stalled = pausedRead();
    const { clock, transport, session } = harness([[bytes(61), stalled.read], [bytes(62)]]);
    await session.open();
    await assert.rejects(session.readExactly(2, { signal: AbortSignal.abort() }), { code: "cancelled" });
    assert.deepEqual(transport.connections[0], { reads: 0, closes: 0 });
    assert.equal(clock.pending.size, 0);

    const controller = new AbortController();
    const cancelled = assert.rejects(session.readExactly(2, { signal: controller.signal }), { code: "cancelled" });
    await stalled.started;
    controller.abort();
    await cancelled;
    assert.equal(clock.pending.size, 0);
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
    await assert.rejects(session.readExactly(1), { code: "not-open" });
    stalled.resolve(bytes(63));
    await session.open();
    assert.deepEqual(await session.readExactly(1), bytes(62));
    assert.equal(transport.connections[0].closes, 1);
    await session.close();
});

test("disconnect discards a partial read and requires an explicit reopen", async () => {
    const { clock, transport, session } = harness([[bytes(71), null], [bytes(72, 73)]]);
    await session.open();
    await assert.rejects(session.readExactly(2), { code: "disconnected" });
    assert.equal(clock.pending.size, 0);
    await assert.rejects(session.readExactly(1), { code: "not-open" });
    await session.open();
    assert.deepEqual(transport.connections[0], { reads: 2, closes: 1 });
    assert.deepEqual(await session.readExactly(2), bytes(72, 73));
    await session.close();
});

test("close rejects pending reads, clears their timers and ignores late failures", async () => {
    const old = pausedRead();
    const fresh = pausedRead();
    const { clock, transport, session } = harness([[old.read], [fresh.read]]);
    const controller = new AbortController();
    await session.open();
    const closed = assert.rejects(session.readExactly(1, { signal: controller.signal }), { code: "closed" });
    await old.started;
    await session.close();
    await closed;
    await session.close();
    assert.equal(clock.pending.size, 0);
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
    assert.equal(transport.connections[0].closes, 1);
    await session.open();
    const read = session.readExactly(1);
    await fresh.started;
    old.reject(new Error("Late failure on closed handle."));
    fresh.resolve(bytes(81));
    assert.deepEqual(await read, bytes(81));
    await session.close();
});

test("close also releases a handle returned by an in-progress open", async () => {
    const opening = pausedRead();
    const fake = scriptedTransport([[bytes(91)], [bytes(92)]]);
    const session = createReadSession({ open: opening.read });
    const closed = assert.rejects(session.open(), { code: "closed" });
    await opening.started;
    await assert.rejects(session.open(), { code: "already-open" });
    const closing = session.close();
    opening.resolve(fake.open());
    await closing;
    await closed;
    assert.deepEqual(fake.connections[0], { reads: 0, closes: 1 });
    await assert.rejects(session.readExactly(1), { code: "not-open" });
});

function failingCloseSession(scripts) {
    const clock = manualClock();
    const fake = scriptedTransport(scripts);
    const cleanup = Promise.withResolvers();
    const session = createReadSession({
        open() {
            const handle = fake.open();
            if (fake.connections.length !== 1) return handle;
            return {
                read: handle.read,
                close() {
                    handle.close();
                    return cleanup.promise;
                },
            };
        },
    }, { clock });
    return { session, clock, connections: fake.connections, failCleanup: cleanup.reject };
}

test("a failed explicit close permanently refuses reopen with the original cleanup error", async () => {
    const { session, connections, failCleanup } = failingCloseSession([[bytes(101)], [bytes(102)]]);
    const failure = new Error("Explicit cleanup rejected.");
    await session.open();
    const closed = assert.rejects(session.close(), (error) => error === failure);
    failCleanup(failure);
    await closed;

    const reopenError = await session.open().catch((error) => error);
    assert.equal(connections.length, 1, "reopen must not acquire a second handle");
    assert.equal(reopenError, failure);
    await assert.rejects(session.close(), (error) => error === failure);
    assert.deepEqual(connections, [{ reads: 0, closes: 1 }]);
});

test("cleanup failure after a timeout preserves both errors and prevents a later reopen", async () => {
    const stalled = pausedRead();
    const { session, clock, connections, failCleanup } = failingCloseSession([
        [bytes(111), stalled.read], [bytes(112)],
    ]);
    const failure = new Error("Timeout cleanup rejected.");
    await session.open();
    const expired = assert.rejects(session.readExactly(2), { code: "timeout" });
    await stalled.started;
    clock.expireRead();
    await expired;
    assert.equal(clock.pending.size, 0);

    const closed = assert.rejects(session.close(), (error) => error === failure);
    failCleanup(failure);
    await closed;
    stalled.resolve(bytes(113));
    const reopenError = await session.open().catch((error) => error);
    assert.equal(connections.length, 1, "reopen must not acquire a second handle");
    assert.equal(reopenError, failure);
    await assert.rejects(session.readExactly(1), { code: "not-open" });
    assert.deepEqual(connections, [{ reads: 2, closes: 1 }]);
});

test("overlapping reopen and close calls cannot clear a pending cleanup failure", async () => {
    const { session, connections, failCleanup } = failingCloseSession([[bytes(121)], [bytes(122)]]);
    const failure = new Error("Pending cleanup rejected.");
    const sameFailure = (error) => error === failure;
    await session.open();
    const closed = assert.rejects(session.close(), sameFailure);
    const waiting = assert.rejects(session.open(), sameFailure);
    const interrupted = assert.rejects(session.close(), sameFailure);
    const reopened = assert.rejects(session.open(), sameFailure);
    failCleanup(failure);
    await Promise.all([closed, waiting, interrupted, reopened]);
    assert.deepEqual(connections, [{ reads: 0, closes: 1 }]);
});
