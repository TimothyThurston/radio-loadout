// Only classify codes we create. A foreign exception can have its own code and cause.
const generated = new WeakSet();

export function transportError(code, message, ErrorType = Error) {
    const error = Object.assign(new ErrorType(message), { code });
    generated.add(error);
    return error;
}

export function diagnostic(error, fallback) {
    return Object.freeze({ code: generated.has(error) ? error.code : fallback, error });
}

export function requireByteChunk(chunk, limit = Infinity) {
    if (!(chunk instanceof Uint8Array) || !chunk.length || chunk.length > limit) {
        throw transportError("invalid-chunk", "Expected a nonempty byte chunk within the read limit.", TypeError);
    }
    return chunk;
}

// acquire() returns a fresh resource or a promise for one. Once acquired, even a
// failed synchronous setup must be paired with close(). One owner reads until
// null (EOF), failure or explicit close, then awaits cleanup before reuse.
export function createByteTransport(acquire) {
    let state = "Closed";
    let readPending = false;
    let operation = null;
    let cleanup = null;

    function openFailed(error) {
        operation = diagnostic(error, "open-failed");
        state = "Closed";
        return Promise.reject(error);
    }

    function bind(resource) {
        let closing = null;
        let ended = false;

        function close() {
            if (closing) return closing;
            state = "Closing";
            const cancelRead = readPending;
            readPending = false;
            closing = Promise.resolve().then(async () => {
                try {
                    await resource.close(cancelRead);
                    state = "Closed";
                } catch (error) {
                    cleanup = diagnostic(error, "cleanup-failed");
                    state = "Faulted";
                    throw error;
                }
            });
            return closing;
        }

        async function read() {
            if (closing || ended) throw transportError("closed", "This handle has retired.");
            if (readPending) throw transportError("read-in-progress", "A read is already in progress.");
            readPending = true;
            try {
                const chunk = await resource.read();
                if (closing) return null;
                if (chunk === null) {
                    ended = true;
                    return null;
                }
                return requireByteChunk(chunk);
            } catch (error) {
                if (!closing) {
                    ended = true;
                    operation = diagnostic(error, "read-failed");
                }
                throw error;
            } finally {
                // Retired completions cannot clear a new handle's pending read.
                if (!closing) readPending = false;
            }
        }

        try {
            resource.setup?.();
        } catch (error) {
            operation = diagnostic(error, "open-failed");
            return close().then(() => { throw error; });
        }
        state = "Open";
        return { read, close };
    }

    function open() {
        if (cleanup) return Promise.reject(cleanup.error);
        if (state !== "Closed") {
            return Promise.reject(transportError("already-open", "The transport is already open or changing state."));
        }
        state = "Opening";
        operation = null;
        // Preserve the scripted fixture's synchronous handle when acquisition is immediate.
        let resource;
        try {
            resource = acquire();
        } catch (error) {
            return openFailed(error);
        }
        return resource?.then ? resource.then(bind, openFailed) : bind(resource);
    }

    return {
        open,
        get state() { return state; },
        get readPending() { return readPending; },
        get diagnostics() { return Object.freeze({ operation, cleanup }); },
    };
}
