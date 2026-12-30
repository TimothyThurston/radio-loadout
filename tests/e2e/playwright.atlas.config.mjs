import { existsSync } from "node:fs";
import { join } from "node:path";
import config from "../../playwright.config.mjs";

const { cwd, env } = config.webServer;
const venvPython = join(cwd, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const python = process.env.PLAYWRIGHT_PYTHON || (existsSync(venvPython) ? venvPython : "python");

export default {
    ...config,
    timeout: 120_000,
    // Keep the raster-heavy pilot runs from competing for browser resources.
    workers: 1,
    use: { ...config.use, actionTimeout: 30_000 },
    testDir: ".",
    testMatch: ["**/atlas.pilot.mjs", "**/offline.atlas.mjs", "**/tracking.atlas.mjs", "**/switching.atlas.mjs", "**/dmr.atlas.mjs", "**/itm.atlas.mjs", "**/terrain.atlas.mjs", "**/orbit.atlas.mjs", "**/hf.atlas.mjs", "**/emergency.atlas.mjs"],
    outputDir: "../../test-results/atlas",
    webServer: {
        ...config.webServer,
        command: `"${python}" -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --port ${env.PORT} --no-proxy-headers`,
        env: { ...env, RADIO_LOADOUT_REPEATER_PILOT: "0", RADIO_LOADOUT_ATLAS: "1",
            RADIO_LOADOUT_ATLAS_CATALOG_PATH: join(cwd, "tests/e2e/fixtures/atlas-directory.json") },
    },
};
