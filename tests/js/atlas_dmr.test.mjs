import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const scripts = ["field", "logic", "geo", "radio", "region", "route", "dmr", "equipment", "discovery"]
    .map(name => readFileSync(new URL(name + ".js", root), "utf8")).join("\n");
const api = runInNewContext(scripts + `
    ;({dmrSettings,dmrDefaults,dmrGrade,dmrPoint,dmrParameters,linkReadings,radioDefaults,
       tripGeometry,discoverRoute,equipmentProfile,directoryDraft,directoryRead,practiceBook,dmrExample})`,
    { sites: [] });
const analog = api.practiceBook.records[0];
const first = api.dmrExample([analog]).records[0];
const read = records => api.directoryRead({ schema_version: 2, records }, "2026-12-29");
const prefs = { ...api.dmrDefaults, network: "Practice", talkgroup: 91 };

test("DMR requires complete v2 access metadata without analog tones", () => {
    assert.throws(() => api.directoryRead({ schema_version: 1, records: [first] }, "2026-12-29"));
    for (const changes of [{ color_code: 16 }, { color_code: -1 }, { slot: 0 }, { slot: 3 },
        { talkgroup: "91" }, { talkgroup: 0 }, { talkgroup: 16777215 }, { network: "=cmd" },
        { network: "" }, { slot: true }, { other: true }]) {
        assert.throws(() => read([{ ...first, dmr: { ...first.dmr, ...changes } }]));
    }
    assert.throws(() => read([{ ...first, dmr: null }]));
    assert.throws(() => read([{ ...analog, dmr: first.dmr }]));
    assert.throws(() => read([{ ...first, input_tone: { kind: "ctcss", frequency_hz: 100 } }]));
    for (const changes of [{ fade: 1 }, { fade: 21 }, { site: NaN }, { rx: -141 }, { cc: 1.2 }, { slot: -1 }]) {
        assert.throws(() => api.dmrSettings({ ...prefs, ...changes }));
    }
});

test("a shared carrier retains distinct networks, groups, slots and codes including CC 0", () => {
    const records = [{}, { network: "Other" }, { talkgroup: 3100 }, { slot: 2 }, { color_code: 0 }]
        .map((changes, i) => ({ ...first, id: "site-" + i, dmr: { ...first.dmr, ...changes } }));
    const book = read([first, analog, ...records]);
    assert.equal(book.duplicates, 1);
    assert.equal(book.approved.length, 6);
    const g = api.tripGeometry([[32.56, -97.32], [32.57, -97.31]]);
    const scan = (changes = {}, mode = "DMR", device = null) => api.discoverRoute(g, book.approved,
        { radius: 1, band: "all", mode, device, dmr: api.dmrSettings({ ...prefs, ...changes }) });
    assert.equal(scan({}, "all").pool.length, 1);
    assert.equal(scan().pool.length, 3);
    assert.equal(scan({ cc: 0 }).pool[0].dmr.color_code, 0);
    assert.equal(scan({ slot: 2, cc: 0 }).total, 0);
    assert.equal(scan({ network: "Other" }).pool.length, 1);
    assert.equal(scan({ talkgroup: 3100 }).pool.length, 1);
    const custom = mode => api.equipmentProfile({ kind: "custom", mode, tones: "none", held: 0, limit: null,
        base: "call", alphabet: "keep", capacity: 5, rx: "144-148", tx: "144-148", watts: 5 });
    assert.equal(scan({}, "DMR", custom("both")).eligible, 0);
    assert.equal(scan({}, "DMR", custom("DMR")).eligible, 3);
    assert.throws(() => api.directoryDraft({ used: [{ site: analog }, { site: first }] }), /DMR/);
});

test("independent sensitivity changes move only the corresponding margin", () => {
    const trace = settings => api.linkReadings(api.dmrParameters(api.radioDefaults, settings),
        { loss: 130, upLoss: 129 });
    const initial = trace(prefs);
    for (const key of ["rx", "site"]) {
        const next = trace({ ...prefs, [key]: -106 });
        assert.equal(next.down, initial.down);
        assert.equal(next.up, initial.up);
        assert.equal(next.dm, initial.dm - (key === "rx" ? 10 : 0));
        assert.equal(next.um, initial.um - (key === "site" ? 10 : 0));
    }
});

test("voice bands use the selected link or best in-radius diagnostic and preserve missing paths", () => {
    const grades = [-1, 0, 2.99, 3, 5.99, 6, NaN, null].map(v => api.dmrGrade(v, 6).name);
    assert.deepEqual(grades, ["Below threshold", "Breakup risk", "Breakup risk", "Marginal",
        "Marginal", "Clear", "Unknown", "Unknown"]);
    const row = { primary: 0, links: [{ score: 1 }, { score: 5 }, { score: 12 }], excluded: [false, false, true] };
    assert.equal(api.dmrPoint(row, 6).grade.name, "Breakup risk");
    assert.equal(api.dmrPoint({ ...row, primary: -1 }, 6).grade.name, "Marginal");
    assert.equal(api.dmrPoint({ ...row, primary: -1, group: "unknown" }, 6).grade.name, "Unknown");
});
