import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const source = ["field", "logic", "route", "discovery", "equipment"].map(file =>
    readFileSync(new URL(file + ".js", root), "utf8")).join("\n");
const { directoryRead, directoryDraft, results } = runInNewContext(source + "\n;({directoryRead, directoryDraft, results})", { sites: [] });
const catalog = JSON.parse(readFileSync(new URL("../e2e/fixtures/atlas-directory.json", import.meta.url)));
const read = records => directoryRead({ schema_version: 1, records }, "2026-01-01");

test("directory preserves evidence and groups only exact matches with deterministic tie breaks", () => {
    const [first, old, shared] = catalog.records;
    const alternate = { ...old, id: "alternate", input_tone: { kind: "ctcss", frequency_hz: 88.5 } };
    const sameDay = { ...first, id: "another", input_tone: { frequency_hz: 100, kind: "ctcss" } };
    for (const rows of [[first, old, shared, alternate, sameDay], [sameDay, old, first, alternate, shared]]) {
        const book = read(rows);
        assert.equal(book.duplicates, 2);
        assert.equal(book.approved.length, 3);
        assert.ok(book.approved.every(row => row.sharedOutput));
        const chosen = book.approved.find(row => row.recordId === "another");
        assert.deepEqual(Array.from(chosen.references, ref => ref.recordId), ["another", "study-east", "archive-east"]);
        assert.equal(chosen.last_verified_on, "2025-04-02");
        const alias = book.approved.find(s => s.rawCall !== s.callsign);
        const draft = directoryDraft({ used: [{ site: alias }] });
        assert.ok(draft.channels[0].comment.endsWith(" | " + alias.rawCall + " | " + alias.recordId));
    }
});

test("directory checks all review states, then filters distance, band, mode, name and saved ID", () => {
    const book = read(catalog.records);
    assert.equal(book.skipped, 2);
    const options = { band: "all", mode: "all", query: "", radius: 25 };
    const search = overrides => results({ ...options, ...overrides }, new Set(["dir-study-east"]),
        book.approved, [32.85, -96.8]);
    assert.deepEqual(Array.from(search({}), s => s.recordId), ["study-east", "study-center"]);
    assert.equal(search({ savedOnly: true }).length, 1);
    assert.equal(search({ query: "RiDgE" }).length, 1);
    assert.equal(search({ query: "study-center" }).length, 1);
    assert.equal(search({ radius: 1 }).length, 1);
    assert.equal(search({ mode: "NFM" }).length, 0);
    assert.equal(search({ band: "70cm" }).length, 0);
    assert.throws(() => read(catalog.records.slice(-2)), /No approved/);
    assert.throws(() => read([...catalog.records, catalog.records[0]]), /unique/);
    assert.throws(() => read([{ ...catalog.records[0], last_verified_on: "2026-02-01" }]), /verification date/);
});
