import { createByteTransport, diagnostic, requireByteChunk, transportError } from "./byte-transport.mjs";

const emptyBytes = new Uint8Array();

// open() supplies a fresh handle. Its read() yields a Uint8Array or null on disconnect.
// The clock follows the setTimeout/clearTimeout contract and can be driven by tests.
export function createReadSession(transport, {
    maxReadLength = 4096, timeoutMs = 1000, clock = globalThis,
} = {}) {
    if (!Number.isSafeInteger(maxReadLength) || maxReadLength < 1) {
        throw transportError("invalid-limit", "The read limit must be a positive safe integer.", RangeError);
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2 ** 31 - 1) {
        throw transportError("invalid-timeout", "The timeout must be a positive timer delay.", RangeError);
    }
    let current = null;
    let closing = null;
    let operation = null;
    let cleanupFailure = null;

    async function open() {
        if (cleanupFailure) throw cleanupFailure.error;
        if (current) throw transportError("already-open", "A session is already open or opening.");
        const state = { handle: null, buffered: emptyBytes, failRead: null };
        current = state;
        state.opened = Promise.resolve(closing).then(async () => {
            if (cleanupFailure) throw cleanupFailure.error;
            if (current !== state) throw transportError("closed", "The session closed while opening.");
            operation = null;
            try {
                return await transport.open();
            } catch (error) {
                // Close can retire this owner, but a new acquisition must wait for state.opened.
                if (transport.state === "Faulted") {
                    operation = transport.diagnostics.operation;
                    cleanupFailure = transport.diagnostics.cleanup;
                } else {
                    operation = diagnostic(error, "open-failed");
                }
                throw error;
            }
        });
        try {
            state.handle = await state.opened;
            if (current !== state) throw transportError("closed", "The session closed while opening.");
        } catch (error) {
            if (current === state) current = null;
            throw error;
        }
    }

    function retire(state, error) {
        if (current !== state) return;
        current = null;
        state.buffered = emptyBytes;
        if (state.failRead) operation = diagnostic(error, "read-failed");
        state.failRead?.(error);
        // A retired read may never settle. Close the handle without waiting for that read.
        const cleanup = state.opened.then((handle) => handle.close(), () => {
            if (cleanupFailure) throw cleanupFailure.error;
        });
        closing = cleanup;
        const release = () => {
            if (closing === cleanup) closing = null;
        };
        cleanup.then(release, (error) => {
            // A failed close leaves the handle's state uncertain. Never reuse this session helper.
            cleanupFailure ??= diagnostic(error, "cleanup-failed");
            release();
        });
        return cleanup;
    }

    function close() {
        if (current) return retire(current, transportError("closed", "The session was closed."));
        if (cleanupFailure) return Promise.reject(cleanupFailure.error);
        return closing ?? Promise.resolve();
    }

    async function readExactly(length, { signal } = {}) {
        if (!Number.isSafeInteger(length) || length < 1 || length > maxReadLength) {
            throw transportError("invalid-length", `Read length must be between 1 and ${maxReadLength} bytes.`, RangeError);
        }
        const state = current;
        if (!state?.handle) throw transportError("not-open", "Open a session before reading.");
        if (state.failRead) throw transportError("read-in-progress", "A read is already in progress.");
        const cancelled = () => transportError("cancelled", "The read was cancelled.");
        if (signal?.aborted) throw cancelled();
        const bytes = new Uint8Array(length);

        return new Promise((resolve, reject) => {
            // EventTarget observes rejected listener promises. The session owns cleanup.
            const onAbort = () => { retire(state, cancelled()); };
            const timer = clock.setTimeout(
                () => retire(state, transportError("timeout", "The read deadline expired.")),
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
                        if (chunk === null) throw transportError("disconnected", "The transport disconnected.");
                        state.buffered = Uint8Array.from(requireByteChunk(chunk, maxReadLength));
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

    return {
        open, readExactly, close,
        get state() {
            if (cleanupFailure) return "Faulted";
            if (closing) return "Closing";
            if (!current) return "Closed";
            if (current.handle) return "Open";
            return transport.state === "Closing" ? "Closing" : "Opening";
        },
        get readPending() { return Boolean(current?.failRead); },
        get diagnostics() { return Object.freeze({ operation, cleanup: cleanupFailure }); },
    };
}

// Each open consumes a script of chunks, disconnects (null), or controlled read steps.
// Closing records cleanup while allowing a previously pending step to complete late.
export function scriptedTransport(scripts, { onOpen, onClose } = {}) {
    const connections = [];
    function acquire() {
        const script = scripts[connections.length];
        if (!script) throw transportError("script-exhausted", "No script for the next connection.");
        const stats = { reads: 0, closes: 0 };
        connections.push(stats);
        return {
            read() {
                if (stats.reads >= script.length) {
                    throw transportError("script-exhausted", "The scripted reads were exhausted.");
                }
                const step = script[stats.reads++];
                return typeof step === "function" ? step() : step;
            },
            close() {
                stats.closes += 1;
                return onClose?.();
            },
        };
    }
    const transport = createByteTransport(onOpen ? async () => {
        await onOpen();
        return acquire();
    } : acquire);
    return Object.assign(transport, { connections });
}
