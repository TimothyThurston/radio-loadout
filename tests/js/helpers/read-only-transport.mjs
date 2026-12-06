const emptyBytes = new Uint8Array();

function sessionError(code, message) {
    return Object.assign(new Error(message), { code });
}

// open() supplies a fresh handle. Its read() yields a Uint8Array or null on disconnect.
// The clock follows the setTimeout/clearTimeout contract and can be driven by tests.
export function createReadSession(transport, {
    maxReadLength = 4096, timeoutMs = 1000, clock = globalThis,
} = {}) {
    if (!Number.isSafeInteger(maxReadLength) || maxReadLength < 1) {
        throw new RangeError("The read limit must be a positive safe integer.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2 ** 31 - 1) {
        throw new RangeError("The timeout must be a positive timer delay.");
    }
    let current = null;
    let closing = null;
    let cleanupFailure = null;

    async function open() {
        if (cleanupFailure) throw cleanupFailure.error;
        if (current) throw sessionError("already-open", "A session is already open or opening.");
        const state = { handle: null, buffered: emptyBytes, failRead: null };
        current = state;
        state.opened = Promise.resolve(closing).then(() => {
            if (cleanupFailure) throw cleanupFailure.error;
            if (current !== state) throw sessionError("closed", "The session closed while opening.");
            return transport.open();
        });
        try {
            state.handle = await state.opened;
            if (current !== state) throw sessionError("closed", "The session closed while opening.");
        } catch (error) {
            if (current === state) current = null;
            throw error;
        }
    }

    function retire(state, error) {
        if (current !== state) return;
        current = null;
        state.buffered = emptyBytes;
        state.failRead?.(error);
        // A retired read may never settle. Close the handle without waiting for that read.
        const cleanup = state.opened.then((handle) => handle.close(), () => {});
        closing = cleanup;
        const release = () => {
            if (closing === cleanup) closing = null;
        };
        cleanup.then(release, (error) => {
            // A failed close leaves the handle's state uncertain. Never reuse this session helper.
            cleanupFailure ??= { error };
            release();
        });
        return cleanup;
    }

    async function close() {
        await (current ? retire(current, sessionError("closed", "The session was closed.")) : closing);
        if (cleanupFailure) throw cleanupFailure.error;
    }

    async function readExactly(length, { signal } = {}) {
        if (!Number.isSafeInteger(length) || length < 1 || length > maxReadLength) {
            throw new RangeError(`Read length must be between 1 and ${maxReadLength} bytes.`);
        }
        const state = current;
        if (!state?.handle) throw sessionError("not-open", "Open a session before reading.");
        if (state.failRead) throw sessionError("read-in-progress", "A read is already in progress.");
        const cancelled = () => sessionError("cancelled", "The read was cancelled.");
        if (signal?.aborted) throw cancelled();
        const bytes = new Uint8Array(length);

        return new Promise((resolve, reject) => {
            const onAbort = () => retire(state, cancelled());
            const timer = clock.setTimeout(
                () => retire(state, sessionError("timeout", "The read deadline expired.")),
                timeoutMs,
            );
            function finish() {
                clock.clearTimeout(timer);
                signal?.removeEventListener("abort", onAbort);
                state.failRead = null;
            }
            state.failRead = (error) => {
                finish();
                reject(error);
            };
            signal?.addEventListener("abort", onAbort, { once: true });

            async function assemble() {
                let copied = 0;
                while (copied < bytes.length) {
                    if (!state.buffered.length) {
                        const chunk = await state.handle.read();
                        if (current !== state) return;
                        if (chunk === null) throw sessionError("disconnected", "The transport disconnected.");
                        if (!(chunk instanceof Uint8Array) || !chunk.length || chunk.length > maxReadLength) {
                            throw sessionError("invalid-chunk", "The transport returned an invalid or oversized byte chunk.");
                        }
                        state.buffered = Uint8Array.from(chunk);
                    }
                    const count = Math.min(bytes.length - copied, state.buffered.length);
                    bytes.set(state.buffered.subarray(0, count), copied);
                    copied += count;
                    state.buffered = state.buffered.subarray(count);
                }
            }
            assemble().then(
                () => {
                    if (current !== state) return;
                    finish();
                    resolve(bytes);
                },
                (error) => { retire(state, error); },
            );
        });
    }

    return { open, readExactly, close };
}

// Each open consumes a script of chunks, disconnects (null), or controlled read steps.
// Closing records cleanup while allowing a previously pending step to complete late.
export function scriptedTransport(scripts) {
    const connections = [];
    return {
        connections,
        open() {
            const script = scripts[connections.length];
            if (!script) throw new Error("No script for the next connection.");
            const stats = { reads: 0, closes: 0 };
            connections.push(stats);
            return {
                async read() {
                    if (stats.closes) throw new Error("The scripted connection is closed.");
                    if (stats.reads >= script.length) throw new Error("The scripted reads were exhausted.");
                    const step = script[stats.reads++];
                    return typeof step === "function" ? step() : step;
                },
                close() {
                    stats.closes += 1;
                },
            };
        },
    };
}
