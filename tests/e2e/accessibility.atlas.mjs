import { test, expect } from "./browser.fixture.mjs";
import { auditViews, measureNavigation } from "./atlas-checks.mjs";

test.beforeEach(async ({page})=>{
    await page.goto("/atlas");
    await expect(page.locator("#discSave")).toBeEnabled({timeout:45_000});
});

test("ATL-026 mode labels fit their targets across breakpoints @geometry-desktop", async ({page})=>{
    await expect(page.getByRole("navigation",{name:"Atlas views"}).getByRole("button")).toHaveCount(6);
    for (const {width,overflow,labels} of await measureNavigation(page)) {
        expect.soft(overflow, "Horizontal page overflow at "+width).toBe(0);
        expect.soft(labels, "Text outside mode buttons at "+width).toEqual([]);
    }
});

test("ATL-026 key views pass axe checks and dialogs restore keyboard focus", async ({page},testInfo)=>{
    test.setTimeout(240_000);
    await auditViews(page,async ({view,overflow,violations,returnFocus})=>{
        if (violations.length) await testInfo.attach("axe-"+view,{
            body:JSON.stringify(violations,null,2),contentType:"application/json"
        });
        expect.soft(overflow, view+" overflow").toBe(0);
        expect.soft(violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),view+" accessibility").toEqual([]);
        if (returnFocus) await expect.soft(page.locator("#"+returnFocus)).toBeFocused();
    });
});

test("ATL-026 map labels retain callsign and frequency across layer and profile changes", async ({page})=>{
    const el = id=>page.locator("#"+id);
    await expect(page.locator(".brand")).toHaveAccessibleName(/Radio Loadout Atlas/);
    await el("explore").click();
    const row = el("row-dfw-east");
    await expect(row).toHaveAccessibleName(/TEST1E.*146\.123/);
    const pin = page.locator('button.pin[data-site="dfw-east"]');
    await el("layerBtn").click();
    for (const mode of ["freq","call","none","both"]) {
        await el("pinMode").selectOption(mode);
        await expect(pin).toHaveAccessibleName(/TEST1E 146\.123 MHz/);
    }
    await el("pinMode").press("Escape");
    await expect(el("layerBtn")).toBeFocused();
    await el("surface").press("+");
    await expect(pin).toHaveAccessibleName(/TEST1E 146\.123 MHz/);
    await el("coverage").click();
    const mobile = page.locator('#stations [data-profile="mobile"]');
    await mobile.click();
    await el("assumptions").locator("summary").click();
    await page.locator('[name="stationWatts"]').fill("22");
    await el("applyRF").click();
    await expect(mobile).toHaveAccessibleName(/Mobile.*22 W/);
});
