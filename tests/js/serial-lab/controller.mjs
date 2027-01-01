import { diagnostic, transportError } from "../helpers/byte-transport.mjs";
import { createSerialReadTransport, pickSerialPort } from "../helpers/mock-web-serial.mjs";
import { createReadSession } from "../helpers/read-only-transport.mjs";
import { isSimulatedPort } from "./simulator.mjs";

// Track every configuration read for capture ownership. Only a simulator
// port can supply preflight evidence. Starting another action retires both.
const reads = new WeakMap();
export const isCurrentRead = (controller, read) => Boolean(read) && reads.get(controller) === read;
export function currentSimulationRead(controller) {
    const read = reads.get(controller);
    return read?.simulated ? read : undefined;
}

export function capabilities(environment) {
    const secure = environment.isSecureContext === true;
    try {
        const available = typeof environment.navigator?.serial?.requestPort === "function";
        return { secure, api: available ? "Available" : "Unavailable" };
    } catch {
        return { secure, api: "Access restricted" };
    }
}

function selectionFailure(error) {
    if (error?.name === "NotFoundError") return diagnostic(error, "cancelled");
    if (error?.name === "SecurityError" || error?.name === "NotAllowedError") {
        return diagnostic(error, "permission-denied");
    }
    return diagnostic(error, "selection-failed");
}

// The injected picker is used only by select(). Each selected port gets one
// session, including across successful close/reopen cycles.
export function createConnectionController(serial, portOptions, onChange, readOptions) {
    let port = null;
    let session = null;
    let selecting = false;
    let listener = null;
    let notice = null;
    let active = null;
    let verifiedIdentity = null;

    function snapshot() {
        const state = session?.state ?? "Closed";
        const diagnostics = session?.diagnostics;
        return {
            state, selecting, selected: Boolean(port), exchanging: Boolean(active), verifiedIdentity,
            operation: state === "Opening" ? null : notice ?? diagnostics?.operation ?? null,
            cleanup: diagnostics?.cleanup ?? null,
        };
    }

    function publish(result) {
        onChange(snapshot(), result);
    }

    function clearSelection() {
        if (selecting || listener || snapshot().state !== "Closed") return false;
        port = null;
        session = null;
        notice = null;
        return true;
    }

    async function select() {
        if (!clearSelection()) return;
        selecting = true;
        publish();
        try {
            const selected = await pickSerialPort(serial);
            if (typeof selected?.addEventListener !== "function" ||
                typeof selected.removeEventListener !== "function" || typeof selected.open !== "function" ||
                typeof selected.close !== "function") {
                throw new TypeError("The selected device lacks connection support.");
            }
            session = createReadSession(createSerialReadTransport(selected, portOptions), readOptions);
            port = selected;
        } catch (error) {
            notice = selectionFailure(error);
        } finally {
            selecting = false;
            publish();
        }
    }

    function detach() {
        port.removeEventListener("disconnect", listener);
        listener = null;
    }

    async function disconnect(unexpected = false) {
        if (!listener) return;
        reads.delete(controller);
        detach();
        active = null;
        verifiedIdentity = null;
        if (unexpected) {
            notice = diagnostic(new Error("Device disconnected."), "disconnected");
        }
        const closed = session.close();
        publish();
        try {
            await closed;
        } catch {
            // The session latches the original cleanup failure for the final snapshot.
        }
        publish();
    }

    async function connect() {
        if (!session || session.state !== "Closed" || listener) return;
        notice = null;
        const onDisconnect = () => {
            if (listener === onDisconnect) void disconnect(true);
        };
        listener = onDisconnect;
        port.addEventListener("disconnect", onDisconnect);
        const opened = session.open();
        publish();
        try {
            await opened;
        } catch {
            if (listener !== onDisconnect) return;
            detach();
            publish();
            return;
        }
        if (listener === onDisconnect) publish();
    }

    // One user action may need several sequential replies. Retire its access to
    // the simulator and reader together, even between identification and a read.
    async function run(operation, work, { signal, prepare } = {}) {
        if (session?.state !== "Open" || !listener || active || signal?.aborted) return;
        reads.delete(controller);
        const owner = Symbol();
        active = owner;
        const current = () => owner === active && !signal?.aborted;
        function retire() {
            if (owner !== active) return;
            active = null;
            publish();
        }
        publish();
        let pending = false;
        async function request(name, decode, fault) {
            if (owner !== active) throw transportError("closed", "Retired simulation.");
            if (pending) throw transportError("read-in-progress", "A reply is already pending.");
            pending = true;
            try {
                port.simulate(name, fault);
                return await decode(name, (length) => {
                    if (owner !== active) throw transportError("closed", "Retired simulation.");
                    return session.readExactly(length);
                });
            } finally {
                pending = false;
            }
        }
        // Logical cancellation must not abandon part of a frame. Let the decoder
        // finish under exclusive ownership. A framing/read failure still closes
        // the session, even if nobody wants the result anymore.
        let result, identity, read;
        try {
            if (!current()) return retire();
            result = await work(request, current);
            if (!current()) return retire();
            // Give preparation the originating record before any completion
            // observer can start a new operation with the same identity.
            identity = result.identity ?? null;
            if (operation === "readConfiguration" && identity) {
                read = Object.freeze({ identity, simulated: isSimulatedPort(port) });
            }
            // There is no outstanding I/O during local preparation. Cancellation
            // can now release this operation without waiting for a hash or dialog.
            if (prepare) {
                signal.addEventListener("abort", retire, { once: true });
                if (!await prepare(result, current, read)) return retire();
            }
        } catch (error) {
            if (owner !== active) return;
            notice = diagnostic(error, "response-failed");
            await disconnect();
            return;
        } finally {
            signal?.removeEventListener("abort", retire);
        }
        if (!current()) return retire();
        active = null;
        verifiedIdentity = identity;
        if (read) reads.set(controller, read);
        publish({ operation, value: result.value });
        return result.value;
    }

    // The simulation reset and protocol tests use a single raw exchange.
    function exchange(operation, decode, fault) {
        return run(operation, async (request) => ({ value: await request(operation, decode, fault) }));
    }

    const controller = Object.freeze({
        snapshot, select, connect, run, exchange,
        disconnect: () => disconnect(),
        resetSelection() { if (clearSelection()) publish(); },
    });
    return controller;
}
