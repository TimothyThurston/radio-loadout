import { transportError } from "../helpers/byte-transport.mjs";

// No browser permission or device discovery. The scenario is fixed at selection.
export function createSimulator() {
    let selected = null;
    let finishOpen = null;
    return {
        scenario: "normal",
        async requestPort() {
            selected = null;
            const scenario = this.scenario;
            if (scenario === "cancel") throw new DOMException("Cancelled", "NotFoundError");
            if (scenario === "denied") throw new DOMException("Permission denied", "NotAllowedError");
            selected = Object.assign(new EventTarget(), {
                async open() {
                    if (scenario === "unavailable") throw transportError("unavailable", "Device unavailable.");
                    if (scenario === "open-failure") throw new Error("Simulated open failure.");
                    if (scenario === "delayed") {
                        await new Promise((resolve) => { finishOpen = resolve; });
                    }
                    this.readable = new ReadableStream();
                },
                close() {
                    if (scenario === "cleanup-failure") throw new Error("Simulated cleanup failure.");
                    this.readable = null;
                },
            });
            return selected;
        },
        finishOpen() {
            finishOpen?.();
            finishOpen = null;
        },
        unplug() {
            selected?.dispatchEvent(new Event("disconnect"));
        },
    };
}
