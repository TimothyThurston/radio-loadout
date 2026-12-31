import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const scripts = ["field", "route", "switching"].map(
    name => readFileSync(new URL(name + ".js", root), "utf8"),
).join("\n");
const { switchPolicy, switchDefaults, switchDecision, switchSample, switchReplay } = runInNewContext(
    scripts + "\n;({switchPolicy,switchDefaults,switchDecision,switchSample,switchReplay})", { sites: [] },
);
const plan = { minimum: 10, used: [{ index: 1 }, { index: 0 }] };
const row = (...scores) => ({ group: "overlap", links: scores.map(score => ({ score })) });
const decide = (r, prev, seconds, overrides = {}, hold = -1, release = false) =>
    switchDecision(plan, r, { ...switchDefaults, ...overrides }, prev, seconds, hold, release);
const first = decide(row(20, 10, 40), null, 0);

test("settings validate project bounds and reject malformed values", () => {
    assert.equal(switchPolicy(switchDefaults).lead, 3);
    assert.equal(switchPolicy({ extra: 30, lead: 20, dwell: 600 }).dwell, 600);
    for (const value of [{ lead: -1 }, { lead: 21 }, { extra: 31 }, { extra: 0.5 }, { dwell: "0" }, { dwell: 601 }]) {
        assert.throws(() => switchPolicy({ ...switchDefaults, ...value }));
    }
    assert.throws(() => switchPolicy(null));
});

test("only loadout channels can win, regardless of list order or stronger excluded links", () => {
    assert.equal(first.index, 0);
    assert.equal(first.changes, 0);
    assert.equal(decide({ ...row(90, 11), excluded: [true, false] }, first, 1).index, 1);
    assert.equal(decide(row(12, 11), first, 1, { extra: 3 }).index, -1);
    assert.equal(decide(row(13, 11), first, 1, { extra: 3 }).index, 0);
    assert.equal(decide(row(9, NaN, 80), first, 100).index, -1);
});

test("lead and dwell both apply, ties are stable, and loss bypasses both guards", () => {
    const waiting = decide(row(17, 20), first, 29);
    assert.equal(waiting.reason, "dwell");
    assert.equal(waiting.wait, 1);
    const held = decide(row(18, 20), waiting, 30);
    assert.equal(held.reason, "lead");
    assert.equal(held.since, 0);
    const changed = decide(row(17, 20), held, 31);
    assert.equal(changed.index, 1);
    assert.equal(changed.changes, 1);
    assert.equal(changed.since, 31);
    assert.equal(decide(row(30, 11), changed, 32).index, 1);
    assert.equal(decide(row(10, 9), changed, 32).reason, "loss");
    assert.equal(decide(row(20, 20), first, 40, { lead: 0 }).index, 0);
    assert.equal(decide(row(20, 20.01), first, 0, { lead: 0, dwell: 0 }).index, 1);
});

test("manual hold, release, gaps and missing terrain never promote an unusable channel", () => {
    const held = decide(row(20, 11), first, 1, {}, 1);
    assert.equal(held.index, 1);
    assert.equal(decide(row(90, 11), held, 90, {}, 1).index, 1);
    assert.equal(decide(row(20, 11), held, 2, {}, -1, true).index, 0);
    assert.equal(decide(row(20, 9), held, 2, {}, 1).reason, "unavailable");
    assert.equal(decide(row(20, 11, 99), held, 2, {}, 2).index, -1);
    for (const group of ["gap", "unknown"]) {
        const lost = decide({ ...row(20, 20), group }, held, 2, {}, 1);
        assert.equal(lost.index, -1);
        assert.equal(lost.reason, group);
        assert.equal(decide(row(20, 11), lost, 3).index, 0);
    }
});

test("fast replay processes intermediate dwell deadlines, holds and gaps exactly like stepping", () => {
    const points = [row(22, 10), row(15, 21), row(20, 16), { ...row(0, 0), group: "gap" }, row(20, 10)]
        .map((p, i) => ({ ...p, start: i * 0.25, end: (i + 1) * 0.25 }));
    const route = { ...plan, points, length: 1.25 };
    const play = (until, prior) => switchReplay(route, { ...switchDefaults, dwell: 20 }, -1, until, prior);
    assert.equal(switchSample(route, 0.25), 1);
    assert.equal(switchSample(route, 1.25), 4);
    assert.equal(play(19).state.index, 0);
    assert.equal(play(20).state.index, 1);
    assert.equal(play(39).state.index, 1);
    assert.equal(play(40).state.index, 0);
    assert.equal(play(45).state.index, -1);
    let slow;
    for (let i = 0; i <= 75; i++) slow = play(i, slow);
    assert.deepEqual(play(100), slow);
    assert.equal(slow.state.changes, 2);
    assert.deepEqual(play(10, slow), play(10));
    assert.equal(switchReplay(route, switchDefaults, 1, 43).state.index, 1);
});
