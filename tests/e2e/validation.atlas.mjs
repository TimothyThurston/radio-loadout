import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./browser.fixture.mjs";

async function open(page) {
    const el = id => page.locator("#"+id);
    await page.goto("/atlas");
    await expect(el("discSave")).toBeEnabled({timeout:40000});
    await el("coverage").click();
    await el("fieldBtn").click();
    return el;
}
async function save(page, id) {
    const [file] = await Promise.all([page.waitForEvent("download"),page.locator("#"+id).click()]);
    return JSON.parse(await readFile(await file.path(),"utf8"));
}
const validate = page => page.locator('[data-page="validate"]').press("Enter");

test("practice results use paired paths and stay separate from map calibration",async ({page})=>{
    const el = await open(page);
    await validate(page);
    await expect(el("validationActions")).toBeHidden();
    await page.locator('[data-page="measure"]').click();
    await el("fieldDemo").click();
    await validate(page);
    await expect(el("validationResults")).toContainText("Practice · fictional site");
    const report = await save(page,"validationExport");
    expect(report.paired).toBe(3);
    expect(report.offset).toBeCloseTo(-5);
    expect(report.scores.adjusted.paired.mae).toBeCloseTo(4/3);
    expect(report.scores.itm.paired.n).toBe(3);
    expect(report.observations[3].predicted.itm).not.toBe(report.observations[3].raw);
    expect(report.scores.itm.twoWay.n).toBe(0);
    await expect(el("fieldActive")).toBeHidden();
    const violations = (await new AxeBuilder({page}).include("#fieldDialog")
        .withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze()).violations;
    expect(violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
    await el("validationResults").locator("summary").click();
    expect(await el("fieldDialog").evaluate(d=>d.scrollWidth-d.clientWidth)).toBe(0);
    await page.keyboard.press("Escape");
    await expect(el("fieldBtn")).toBeFocused();
});

test("one-shot field GPS, independent contact evidence and notebook round trip",async ({page})=>{
    await page.addInitScript(()=>{
        window.requests = [];
        Object.defineProperty(navigator,"geolocation",{value:{
            getCurrentPosition(ok,fail,options){window.requests.push({ok,fail,options})}
        }});
        window.deliverFieldFix = (latitude=32.99,accuracy=5,age=0)=>window.requests.at(-1).ok({
            coords:{latitude,longitude:-97.13,accuracy},timestamp:Date.now()-age
        });
    });
    const el = await open(page);
    await page.locator('[data-page="sites"]').click();
    const site={Name:"LOCAL27",Lat:"32.95",Lon:"-97.13",Down:"145.100001",Up:"144.500001",Watts:"25",Height:"45"};
    for(const [key,value] of Object.entries(site)) await el("local"+key).fill(value);
    await el("localForm button").click();
    await el("fieldBtn").click();
    expect(await page.evaluate(()=>requests.length)).toBe(0);
    await el("fieldGPS").click();
    await page.evaluate(()=>requests.at(-1).fail({code:1}));
    await expect(el("fixStatus")).toContainText("denied");
    await el("fieldGPS").click();
    await page.evaluate(()=>window.deliverFieldFix(32.99,5,30000));
    await expect(el("fixStatus")).toContainText("expired");
    await el("fieldGPS").click();
    await el("fieldLat").fill("32.96");
    await page.evaluate(()=>window.deliverFieldFix());
    await expect(el("fieldLat")).toHaveValue("32.96");
    await el("fieldGPS").click();
    await page.evaluate(()=>window.deliverFieldFix());
    await expect(el("fieldCount")).toHaveText("0");
    await el("refLat").fill("32.9901");
    await el("refLon").fill("-97.13");
    await el("fieldRole").selectOption("check");
    await el("fieldOutcome").selectOption("failed");
    await el("fieldMethod").fill("Bench meter");
    await el("fieldPower").fill("-104");
    await el("fieldSave").click();
    await expect(el("fieldCount")).toHaveText("1");
    await el("fieldLat").fill("32.952");
    await el("missingPower").check();
    await el("fieldOutcome").selectOption("worked");
    await el("fieldSave").click();
    await expect(el("fieldCount")).toHaveText("2");
    const backup = await save(page,"fieldBackup");
    expect(backup.readings[1].measured).toBeNull();
    expect(backup.readings[1].gps).toBeUndefined();
    await page.reload();
    await expect(el("discSave")).toBeEnabled({timeout:40000});
    await el("coverage").click();
    await el("fieldBtn").click();
    await el("fieldFile").setInputFiles({name:"study.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(backup))});
    await expect(el("fieldRows")).toContainText("Signal unknown");
    await validate(page);
    await expect(el("validationResults")).toContainText("Local · unverified");
    const data = await save(page,"validationExport");
    expect(data.gps.rmsErrorM).toBeCloseTo(11.12,1);
    expect(data.gps.outside).toBe(1);
    expect(data.observations[0].method).toBe("Bench meter");
    expect(data.observations[1].error.atlas).toBeNull();
    expect(data.observations[1].twoWay).toBe(true);
    expect(data.missingFraction).toBe(.5);
    expect(data.paired).toBe(1);
    expect(data.itmUnavailable).toBe(1);
    expect(data.scores.atlas.twoWay.n).toBe(1);
    expect(data.scores.atlas.twoWay.falseCoverage+data.scores.atlas.twoWay.correctMiss).toBe(1);
    await page.evaluate(()=>window.dispatchEvent(new Event("beforeprint")));
    await expect(el("validationPaper")).toContainText("GPS checks");
    await expect(el("validationPaper")).not.toContainText("32.99");
    await expect(el("validationPaper")).not.toContainText("Bench meter");
    await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
    await expect(el("validationPaper")).toBeEmpty();
});

test("missing ITM module leaves raw scores available and retries without changing the map",async ({page})=>{
    const el = await open(page);
    await page.route("**/atlas/files/itm.wasm",route=>route.abort());
    await el("fieldDemo").click();
    await validate(page);
    await expect(el("validationResults")).toContainText("Module unavailable");
    const data = await save(page,"validationExport");
    expect(data.itmLoaded).toBe(false);
    expect(data.scores.atlas.available.n).toBe(3);
    expect(data.scores.itm.available).toBeNull();
    expect(data.scores.atlas.paired).toBeNull();
    await page.unroute("**/atlas/files/itm.wasm");
    await page.locator('[data-page="measure"]').click();
    await validate(page);
    await expect(el("validationResults")).toContainText("Proposed fit changes");
    await expect(el("fitToggle")).toHaveAttribute("aria-pressed","false");
});
