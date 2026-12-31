import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const atlas = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const modules = ["field", "network", "route", "region", "discovery"];
const source = modules.map(name => readFileSync(new URL(name + ".js", atlas), "utf8")).join("\n");
const { chooseDirectory, regionReason, tripPlan } = runInNewContext(
    source + "\n;({chooseDirectory, regionReason, tripPlan})", { sites: [] },
);

function sample(mile, ...scores) {
    return regionReason({
        mile, start: mile, end: mile + 1, ground: 150, land: {},
        excluded: scores.map(() => false),
        links: scores.map(score => score === null ? null : { score }),
    });
}

test("Atlas cannot count two repeaters on the same output as a backup", () => {
    const pool = [146500000, 146500000, 445000000].map(output_hz => ({ output_hz }));
    const rows = [sample(0, 25, 24, 11), sample(1, 20, 19, 10)];
    const choice = chooseDirectory(pool, rows, 10, 3);
    assert.deepEqual(Array.from(choice.indices), [0, 2]);
    assert.equal(choice.stats[1].conflict, true);
    assert.equal(choice.stats[1].selected, false);
    const plan = tripPlan(choice.rows, choice.indices.map(i => pool[i]), 10, 3);
    assert.equal(plan.redundant, 2);
});

test("missing terrain and missing land cover stay distinct from a measured margin below threshold", () => {
    const rows = [
        sample(0, 15),
        regionReason({ ...sample(1, null), ground: NaN }),
        regionReason({ ...sample(2, null), land: null }),
        sample(3, null),
        sample(4, 9),
    ];
    const plan = tripPlan(rows, [{ output_hz: 146500000 }], 10, 3);
    assert.equal(plan.covered, 1);
    assert.equal(plan.unknown, 3);
    assert.equal(plan.gap, 1);
    assert.deepEqual(Array.from(plan.points, r => r.reason),
        ["", "missing_elevation", "missing_land_cover", "incomplete_path", ""]);
});
