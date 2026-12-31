import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const scripts = ["field", "logic", "geo", "radio", "region", "road", "route", "offline"].map(name =>
    readFileSync(new URL(name + ".js", root), "utf8")).join("\n");
const { offlinePlan, offlineIndex, offlineAncestor, tripGeometry, position, regionKey, regionSheets, zScale } =
    runInNewContext(scripts + "\n;({offlinePlan,offlineIndex,offlineAncestor,tripGeometry,position,regionKey,regionSheets,zScale})",
        { sites: [], embedded: {} });
const geometry = tripGeometry([[29.77, -95.34], [29.78, -95.33]]);
const plan = (options = {}, base = new Map(), session = new Map(), saved = new Map()) =>
    offlinePlan({ route: true, geometry, paths: { jobs: new Map() }, width: 1, terrain: true, layer: "streets",
        zoom: 11, ...options }, base, session, saved);

test("route downloads extend to RF paths, deduplicate map requests and exclude satellite", () => {
    const x = 489, y = 848, tile = regionKey(x, y);
    const paths = { jobs: new Map([[tile, { tile, x, y, cover: false }]]) };
    const p = plan({ paths });
    assert.ok(p.files.has("h-" + tile));
    assert.equal(p.files.has("c-" + tile), false);
    const urls = [...p.files.values()].flatMap(f => f.urls);
    assert.equal(new Set(urls).size, p.requests);
    assert.ok(urls.some(url => url.includes("USGSTopo")));
    assert.ok(urls.every(url => !url.includes("eox.at")));
    assert.throws(() => plan({ layer: "sat" }), /USGS/);
    assert.throws(() => plan({ paths: { tooLarge: true } }), /too large/);
    assert.ok(plan({ width: 10 }).files.size > p.files.size);
});

test("view limits block oversized requests and DFW is already available for RF", () => {
    const [x, y] = position(32.76, -97.05);
    const viewport = { x, y, w: 960, h: 520, scale: zScale(12) };
    assert.equal(plan({ route: false, viewport, layer: "none" }).files.size, 0);
    assert.ok(plan({ route: false, viewport, layer: "aerial" }).mapCount > 0);
    assert.throws(() => plan({ route: false, viewport: { ...viewport, scale: zScale(6) } }), /too large/);
    assert.throws(() => plan({ route: false, terrain: false, viewport: { ...viewport, scale: zScale(6) } }), /too large/);
});

test("bundled, temporary and persistent data have separate costs", () => {
    const p = plan({ layer: "none" });
    const complete = new Map();
    for (const file of p.files.values()) {
        complete.set(file.tile, { h: new Int16Array(65536), c: new Uint8Array(65536),
            sheets: new Set(regionSheets(file.x, file.y)) });
    }
    assert.equal(plan({ layer: "none" }, complete).files.size, 0);
    const temp = plan({ layer: "none" }, new Map(), complete);
    assert.equal(temp.requests, 0);
    assert.equal(temp.estimate, complete.size * 196608);
    const pack = { files: [...p.files.values()].map(f => [f.key, f.bytes]) };
    const index = offlineIndex([pack, pack]);
    assert.equal(index.bytes, temp.estimate);
    const duplicate = plan({ layer: "none" }, new Map(), new Map(), index.keys);
    assert.equal(duplicate.requests, 0);
    assert.equal(duplicate.estimate, 0);
    assert.equal(duplicate.reused, p.files.size);
});

test("overzoom repositions the saved ancestor and isolates layers", () => {
    const t = { x: 963, y: 1690, z: 12, size: 256, left: 6, top: 19 };
    const keys = new Set(["streets-11-481-845"]);
    const a = offlineAncestor(t, "streets", keys, false);
    assert.equal(a.size, 512);
    assert.equal(a.left, -250);
    assert.equal(a.top, 19);
    assert.equal(offlineAncestor(t, "aerial", keys, false), null);
    assert.equal(offlineAncestor(t, "streets", keys, true), null);
});
