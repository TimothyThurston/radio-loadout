import development from "./playwright.repeater.config.mjs";

export default {
    ...development,
    testMatch: ["**/serial-lab.pilot.mjs", "**/programming.pilot.mjs"],
    outputDir: "../../test-results/serial-lab",
    webServer: {
        ...development.webServer,
        url: `${development.use.baseURL}/dev/serial`,
        env: {
            ...development.webServer.env,
            RADIO_LOADOUT_ATLAS: "0",
            RADIO_LOADOUT_REPEATER_PILOT: "0",
            RADIO_LOADOUT_PROGRAMMING_SIM: "1",
            RADIO_LOADOUT_SERIAL_LAB: "1",
        },
    },
};
