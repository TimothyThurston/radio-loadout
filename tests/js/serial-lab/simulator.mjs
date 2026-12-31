import { transportError } from "../helpers/byte-transport.mjs";
import { createVirtualRadio } from "./virtual-radio.mjs";
import { createRadioStream, readRadioResponse } from "./radio-link.mjs";

const simulatedPorts = new WeakSet();
export const isSimulatedPort = (port) => simulatedPorts.has(port);

// Fixture reset is a simulator control, independent of driver recovery support.
export function resetSimulation(controller, fault) {
    return controller.exchange("reset", readRadioResponse, fault);
}

// No browser permission or device discovery. The scenario is fixed at selection.
export function createSimulator({ createDevice = createVirtualRadio } = {}) {
    let selected = null;
    let finishOpen = null;
    return {
        scenario: "normal",
        async requestPort() {
            selected = null;
            const scenario = this.scenario;
            if (scenario === "cancel") throw new DOMException("Cancelled", "NotFoundError");
            if (scenario === "denied") throw new DOMException("Permission denied", "NotAllowedError");
            let link;
            let failCleanup = false;
            selected = Object.assign(new EventTarget(), {
                async open() {
                    if (scenario === "unavailable") throw transportError("unavailable", "Device unavailable.");
                    if (scenario === "open-failure") throw new Error("Simulated open failure.");
                    if (scenario === "delayed") {
                        await new Promise((resolve) => { finishOpen = resolve; });
                    }
                    if (scenario === "radio") {
                        link = createRadioStream(createDevice(), () => {
                            this.dispatchEvent(new Event("disconnect"));
                        });
                    }
                    this.readable = link?.readable ?? new ReadableStream();
                },
                simulate(operation, fault) {
                    if (!link) throw transportError("unavailable", "No virtual radio connected.");
                    if (fault === "cleanup-failure") failCleanup = true;
                    link.request(operation, fault);
                },
                releaseResponse() { link?.release(); },
                close() {
                    link?.retire();
                    link = null;
                    if (scenario === "cleanup-failure" || failCleanup) throw new Error("Simulated cleanup failure.");
                    this.readable = null;
                },
            });
            simulatedPorts.add(selected);
            return selected;
        },
        releaseResponse() { selected?.releaseResponse(); },
        finishOpen() {
            finishOpen?.();
            finishOpen = null;
        },
        unplug() {
            selected?.dispatchEvent(new Event("disconnect"));
        },
    };
}
