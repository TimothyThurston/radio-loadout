import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const scripts = ["field", "logic", "geo", "network", "route", "tracking"].map(
    name => readFileSync(new URL(name + ".js", root), "utf8"),
).join("\n");
const { gpsReading, gpsMatch, gpsPlan, tripGeometry, tripPlan, coords } = runInNewContext(
    scripts + "\n;({gpsReading,gpsMatch,gpsPlan,tripGeometry,tripPlan,coords})", { sites: [] },
);
const point = (latitude, longitude) => ({ latitude, longitude, accuracy: 6, time: 100000 });

test("fix validation rejects stale and malformed readings without inventing motion", () => {
    const read = (values, timestamp = 100000) =>
        gpsReading({ coords: { ...point(33, -97), ...values }, timestamp }, 100000);
    for (const item of [{ latitude: 91 }, { longitude: null }, { accuracy: -1 }, { accuracy: NaN }]) {
        assert.equal(read(item), null);
    }
    assert.equal(read({}, 79999), null);
    assert.equal(read({}, 102000), null);
    assert.equal(read({ speed: 0, heading: 45 }).heading, null);
    assert.equal(read({ speed: null }).mph, null);
    assert.equal(read({ heading: NaN }).heading, null);
    assert.equal(read({ speed: 26.8224, heading: 359.7 }).heading, 0);
    assert.equal(Math.round(read({ speed: 26.8224 }).mph), 60);
});

test("projection follows spherical route legs, endpoints and reverse movement", () => {
    const g = tripGeometry([[32, -97], [45, -80], [45, -79]]);
    const at = mile => gpsMatch(g, point(...coords(...g.at(mile))));
    for (const d of [0, 456.783, g.miles[1], g.length - 3.33, g.length, 3]) {
        assert.ok(Math.abs(at(d).mile - d) < 1e-6);
    }
    assert.equal(gpsMatch(g, point(31.9998, -97)).mile, 0);
    assert.equal(gpsMatch(g, point(45, -78.9999)).mile, g.length);
    assert.equal(gpsMatch(g, point(30, -98)).state, "off");
    assert.equal(gpsMatch(g, { ...point(32, -97), accuracy: 101 }).state, "inaccurate");
});

test("self-crossings withhold predictions without recent continuity", () => {
    const g = tripGeometry([[32.99, -97], [33.01, -97], [33, -97.01], [33, -96.99]]);
    const crossing = point(33, -97);
    assert.equal(gpsMatch(g, crossing).state, "ambiguous");
    const last = gpsMatch(g, point(32.999, -97));
    assert.ok(gpsMatch(g, crossing, last).mile < 1);
    assert.equal(gpsMatch(g, crossing, { ...last, time: 70000 }).state, "ambiguous");
});

test("advice uses planned switch boundaries and keeps gaps separate from unknown RF data", () => {
    const rows = [[20, 0], [0, 20], [0, 0], [null, null], [20, 0]].map((scores, i) => ({
        start: i, mile: i, end: i + 1, links: scores.map(score => score === null ? null : { score }),
    }));
    const plan = tripPlan(rows, [{ output_hz: 1 }, { output_hz: 2 }], 10, 0);
    const start = gpsPlan(plan, 0.5);
    assert.equal(start.current.primary, 0);
    assert.equal(start.next.primary, 1);
    assert.equal(start.next.change, true);
    assert.equal(start.gap.start, 2);
    assert.equal(start.unknown.start, 3);
    assert.equal(start.remaining, 4.5);
    assert.equal(gpsPlan(plan, 1).current.primary, 1);
    assert.equal(gpsPlan(plan, 2).current.status, "gap");
    assert.equal(gpsPlan(plan, 2).next.change, false);
    assert.equal(gpsPlan(plan, 3).current.status, "unknown");
    assert.equal(gpsPlan(plan, 5).percent, 100);
    assert.equal(gpsPlan(plan, 5).next, undefined);
});
