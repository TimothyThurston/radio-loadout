import { createDriverRegistry } from "./driver.mjs";
import { readRadioResponse } from "./radio-link.mjs";
import { summarizeMemory } from "./virtual-radio.mjs";
import { interpretSim01 } from "./rl-sim-01-decoder.mjs";
import { sim01Encoding } from "./rl-sim-01-encoder.mjs";

// Local registrations only. The driver sees the controller's scoped exchange,
// never the virtual device, port or an image mutation hook.
const rlSim01 = {
    metadata: {
        id: "rl-sim-01",
        interfaceVersion: 1,
        manufacturer: "Radio Loadout Simulation",
        model: "RL-SIM-01",
        type: "Virtual analog handheld",
        targets: [{ firmware: "SIM-1.0", revision: "SIM-A" }],
        classification: "Simulation only",
        configuration: true,
        operations: ["identify", "capabilities", "readConfiguration", "status"],
        limitations: ["Offline working images only", "No physical radio support"],
    },
    image: {
        version: 1, validate: (bytes) => summarizeMemory(bytes).integrity === "Valid",
        decode: interpretSim01, encoding: sim01Encoding,
    },
    identify(exchange, fault, requested) {
        // An implicit identity check must not take a delay, truncation or other
        // delivery fault intended for the user's requested response.
        const identityFault = fault === "invalid-identity" || fault === "unsupported-firmware";
        return exchange("identify", readRadioResponse, requested === "identify" || identityFault ? fault : undefined);
    },
    capabilities: (exchange, fault) => exchange("capabilities", readRadioResponse, fault),
    status: (exchange, fault) => exchange("status", readRadioResponse, fault),
    async readConfiguration(exchange, fault) {
        const { bytes, ...summary } = await exchange("memory", readRadioResponse, fault);
        return { bytes, summary };
    },
};

export function createLabRegistry() {
    const registry = createDriverRegistry();
    registry.register(rlSim01);
    return registry;
}

export const labRegistry = createLabRegistry();
export const labDriver = labRegistry.get("rl-sim-01");
