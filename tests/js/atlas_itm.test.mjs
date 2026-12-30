import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const module = new WebAssembly.Module(readFileSync(new URL("itm.wasm", root)));
const wasm = new WebAssembly.Instance(module, {env: Math}).exports;
const source = ["logic", "geo", "radio", "network", "itm"]
    .map(n => readFileSync(new URL(n + ".js", root), "utf8")).join("\n");
const api = runInNewContext(source + `
    itmRuntime=itmEngine(wasm);
    ({itmSettings,itmDefaults,itmRuntime,radioDefaults,position,txModel,pathModel,linkReadings,networkTrace})
`, {wasm});
const {itmSettings, itmDefaults, itmRuntime} = api;
const csv = name => readFileSync(new URL("fixtures/itm/" + name + ".csv", import.meta.url), "utf8")
    .trim().split("\n").map(row => row.split(",").map(Number));

test("NTIA point-to-point examples match published losses including scatter and diffraction", () => {
    const profiles = csv("pfls"), inputs = csv("p2p").slice(1);
    assert.equal(inputs.length, 5);
    const modes = new Set();
    inputs.forEach(([tx, rx, epsilon, sigma, n0, mhz, polarization, climate, reliability,
        location, confidence, mdvar, expected], i) => {
        // mdvar 12 eliminates location variability. CR maps time and situation to R and C.
        assert.equal(mdvar, 12);
        const [n, step, ...heights] = profiles[i];
        assert.equal(n + 1, heights.length);
        itmRuntime.samples.set(heights);
        const settings = itmSettings({epsilon, sigma, n0, polarization, climate, reliability, confidence});
        const result = itmRuntime.run(n, step, tx, rx, mhz, settings);
        assert.ok(Math.abs(result.loss - expected) < 0.005, "NTIA example " + (i + 1));
        modes.add(result.mode);
        if (i === 1) assert.equal(result.flags, 1024);
    });
    assert.deepEqual(modes, new Set(["Line of sight", "Diffraction", "Troposcatter"]));
});

test("ITM accepts only valid project settings and bounds its fixed terrain buffer", () => {
    for (const change of [{climate: 8}, {climate: 1.5}, {polarization: true}, {n0: 401},
        {epsilon: 0}, {sigma: 0}, {confidence: NaN}, {reliability: 100}, {extra: 1}]) {
        assert.throws(() => itmSettings({...itmDefaults, ...change}));
    }
    assert.equal(itmRuntime.run(8193, 100, 10, 5, 144, itmDefaults), null);
    assert.equal(itmRuntime.run(1, 100, 10, 5, 144, itmDefaults), null);
    assert.equal(itmRuntime.run(100, 100, 10, 5, 10, itmDefaults), null);
});

const site = {latitude:32.7, longitude:-97, output_hz:146500000, input_hz:145900000};
const [x0] = api.position(site.latitude, site.longitude);
const grid = {height:x => 135 + x + 92 * Math.exp(-((x - x0 - 4) ** 2))};
const xy = api.position(32.72,-96.73);
const model = (itm, terrain = grid) => api.txModel(site, terrain, {...api.radioDefaults,itm});

test("ITM traces raw elevations in both directions and replaces the complete classic path loss once", () => {
    const tx = model(itmDefaults);
    const r = api.pathModel(tx, ...xy, true);
    const classic = api.pathModel(model(null), ...xy);
    assert.equal(r.classic, classic.loss);
    assert.equal(r.upClassic, classic.upLoss);
    const heights = r.points.map(p => p.h);
    const step = r.points[1].d;
    itmRuntime.samples.set(heights);
    assert.equal(itmRuntime.run(heights.length-1, step, 45, 1.5, 146.5, itmDefaults).loss, r.loss);
    itmRuntime.samples.set(heights.reverse());
    assert.equal(itmRuntime.run(heights.length-1, step, 1.5, 45, 145.9, itmDefaults).loss, r.upLoss);
    const a = api.networkTrace(tx, ...xy), b = api.networkTrace(model(null), ...xy);
    assert.ok(Math.abs(a.classicScore - b.score) < 1e-9);
    assert.ok(Math.abs(a.down - b.down + r.loss - classic.loss) < 1e-9);
    assert.ok(Math.abs(a.up - b.up + r.upLoss - classic.upLoss) < 1e-9);
    assert.ok(r.itm.down.deltaH > 0);
});

test("short and incomplete ITM paths stay unknown, with no silent switch to Atlas", () => {
    const near = api.position(32.704,-97);
    assert.equal(api.networkTrace(model(itmDefaults), ...near), null);
    assert.ok(api.networkTrace(model(null), ...near));
    const hole = {height:x => x > x0+2 && x < x0+3 ? NaN : 150};
    assert.equal(api.networkTrace(model(itmDefaults, hole), ...xy), null);
});

test("reliability, confidence, climate, ground and refractivity change the same link", () => {
    const base = api.networkTrace(model(itmDefaults), ...xy);
    for (const change of [{reliability:90},{confidence:90},{climate:1},{n0:340},{sigma:0.02}]) {
        const link = api.networkTrace(model({...itmDefaults,...change}), ...xy);
        assert.notEqual(link.score, base.score);
        assert.ok(Math.abs(link.classicScore-base.classicScore)<1e-9);
    }
});
