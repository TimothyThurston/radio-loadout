import { existsSync } from "node:fs";
import { join } from "node:path";
import config from "../../playwright.config.mjs";

const { cwd, env } = config.webServer;
const venvPython = join(cwd, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const python = process.env.PLAYWRIGHT_PYTHON || (existsSync(venvPython) ? venvPython : "python");

export default {
    ...config,
    testDir: ".",
    testMatch: "**/repeater-pilot.pilot.mjs",
    outputDir: "../../test-results/repeater-pilot",
    webServer: {
        ...config.webServer,
        command: `"${python}" -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --port ${env.PORT} --no-proxy-headers`,
        env: { ...env, RADIO_LOADOUT_REPEATER_PILOT: "1" },
    },
};
