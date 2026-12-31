import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const source = ["logic", "geo", "radio", "terrain", "terrain-render"]
    .map(name => readFileSync(new URL(name + ".js", root), "utf8")).join("\n");
const api = runInNewContext(source + `
    ({radioDefaults,position,txModel,pathModel,terrainMesh,terrainSample,terrainCells,terrainCamera,terrainSurface})
`, { clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)) });
const site = { latitude: 32.76, longitude: -97.05, output_hz: 440e6, input_hz: 146e6 };
const rx = api.position(32.75, -96.8);
const tx = api.txModel(site, { height: (x, y) => 100 + Math.sin(x) + 20 * Math.cos(y) }, api.radioDefaults);
const path = api.pathModel(tx, ...rx, true);
const mesh = api.terrainMesh(tx, rx, path);
const view = { yaw: 0, tilt: 30, relief: 40, zoom: 1, panX: 0, panY: 0, opacity: 1 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + " vs " + b);

test("link mesh follows every curved Earth profile sample and both endpoint coordinates", () => {
    const origin = mesh.half * mesh.width + mesh.pad;
    for (const [i, a] of path.points.entries()) {
        const k = origin + i * mesh.sub;
        close(mesh.vertices[k * 3], a.d);
        close(mesh.vertices[k * 3 + 1], 0);
        close(mesh.vertices[k * 3 + 2], a.h + a.b);
        close(tx.grid.height(mesh.map[k * 2], mesh.map[k * 2 + 1]), a.h);
    }
    const end = origin + (path.points.length - 1) * mesh.sub;
    close(mesh.map[origin * 2], tx.x);
    close(mesh.map[origin * 2 + 1], tx.y);
    close(mesh.map[end * 2], rx[0]);
    close(mesh.map[end * 2 + 1], rx[1]);
    close(api.terrainSample(path, 0).gap, api.radioDefaults.tx);
    close(api.terrainSample(path, path.points.length - 1).gap, api.radioDefaults.rx);
});

test("Fresnel geometry uses each carrier and distinguishes marginal, clear and obstructed points", () => {
    const i = path.edge;
    const a = api.terrainSample(path, i), b = api.terrainSample(path, i, true);
    close(a.gap / a.radius, path.zone);
    close(b.gap / b.radius, path.upZone);
    close(b.radius / a.radius, Math.sqrt(site.output_hz / site.input_hz));
    for (const [gap, expected] of [[6, "Clear"], [5.99, "Fresnel intrusion"], [0, "Blocked"], [-1, "Blocked"]]) {
        const s = api.terrainSample({ points: [{ line: 102 + gap, h: 100, b: 2, r: 10 }] }, 0);
        assert.equal(s.state, expected);
        close(s.clearance, gap - 6);
    }
});

test("RF overlay samples the correct cell with no wrap, clamping or classification of missing links", () => {
    const m = { map: [-1, -1, 0, -0.1, -1, 0, 0, 0, 1, -0.5, -1.01, 0.5], width: 6, rows: 1 };
    const grid = { x: 0, y: 0, span: 1, size: 2, loss: [100, 100, 100, NaN],
        upLoss: [100, 100, 100, 100], zone: [1, 1, 0, 1], upZone: [1, .5, 1, 1] };
    assert.deepEqual([...api.terrainCells(m, grid, "zone")], [0, 1, 2, -1, -1, -1]);
    assert.deepEqual([...api.terrainCells(m, grid, "two", api.radioDefaults)], [0, 0, 0, -1, -1, -1]);
});

test("orbit flips the visible cut face, top view preserves the map and profile scales height only", () => {
    const camera = changes => api.terrainCamera(mesh, { ...view, ...changes }, 500, 350);
    assert.equal(camera({}).nearSide, 1);
    assert.equal(camera({ yaw: 180 }).nearSide, -1);
    const top = camera({ tilt: 90 }), side = camera({ tilt: 0 });
    close(top.project(0, 0, 200)[1], top.project(0, 0, 100)[1]);
    close(side.project(0, 0, 100)[1] - side.project(0, 0, 101)[1], view.relief * side.scale);
    close(side.project(1, 0, 100)[0] - side.project(0, 0, 100)[0], side.scale);
});

test("short links beside missing data retain a finite mesh and a visible cutaway", () => {
    const shortTx = api.txModel(site, { height: (x, y) => y < -.01 ? NaN : 125 }, api.radioDefaults);
    const target = [.08, 0], p = api.pathModel(shortTx, ...target, true);
    const m = api.terrainMesh(shortTx, target, p);
    assert.ok(m.sub > 1 && m.vertices.some(Number.isNaN));
    assert.equal(m.min, 125);
    const draw = api.terrainSurface(m);
    let data;
    const ctx = { canvas: { width: 220, height: 160 },
        createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: image => { data = image.data; } };
    const paint = cut => {
        const v = { ...view, cut, tilt: 90, relief: m.relief };
        draw(ctx, api.terrainCamera(m, v, 220, 160), v, new Int8Array(m.width * m.rows), [[255, 0, 0]]);
        return data.filter((x, i) => i % 4 === 0 && x === 255).length;
    };
    const full = paint(false), half = paint(true);
    assert.ok(full > half && half > 0);
});
