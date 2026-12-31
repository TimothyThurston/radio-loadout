// Optional, read-only diagnostics against a fresh loopback Atlas pilot.
// Start the server as described in docs/atlas.md. Keep benchmark runs isolated.
import { chromium } from "@playwright/test";
import { auditViews, measureNavigation } from "../tests/e2e/atlas-checks.mjs";
import { performance } from "node:perf_hooks";

const browser = await chromium.launch({executablePath:process.env.ATLAS_CHROMIUM || undefined});
const root = "http://127.0.0.1:8000";
const errors = [];
async function open(width) {
    const context = await browser.newContext({viewport:{width,height:width===375?812:1000},serviceWorkers:"block"});
    const page = await context.newPage();
    page.on("pageerror", err=>errors.push(err.message));
    await page.addInitScript(()=>{
        performance.setResourceTimingBufferSize(2000);
        window.auditTasks=[];
        new PerformanceObserver(list=>{
            for (const e of list.getEntries()) window.auditTasks.push(Math.round(e.duration));
        }).observe({type:"longtask"});
    });
    await page.goto(root+"/atlas");
    await page.locator("#discSave:enabled").waitFor({state:"attached"});
    return page;
}
async function measure() {
    const page = await open(1440);
    const info = await page.evaluate(()=>{
        const entries = performance.getEntriesByType("resource");
        return {ready:Math.round(performance.now()),resources:entries.length,
            encodedBytes:entries.reduce((sum,e)=>sum+e.encodedBodySize,0),
            external:entries.filter(e=>/^https?:/.test(e.name)&&new URL(e.name).origin!==location.origin).length};
    });
    async function time(action,ready){
        const start=performance.now();
        await action();
        await ready();
        return Math.round(performance.now()-start);
    }
    const click = selector=>page.locator(selector).click();
    const wait = selector=>page.locator(selector).waitFor({state:"attached"});
    info.coverage = await time(()=>click("#coverage"),()=>wait("#heat:not([hidden])"));
    info.network = await time(()=>click("#netTab"),()=>wait("#netStats:not([hidden])"));
    info.fine = await time(()=>click("#netFine"),()=>wait("#netStats:not([hidden])"));
    info.cached = await time(()=>click("#netFine"),()=>wait("#netStats:not([hidden])"));
    await click("#tripTab");
    await wait("#discSave:enabled");
    await click("#roadOpen");
    info.austin = await time(()=>page.locator("#roadExamples button").filter({hasText:"Austin"}).click(),
        ()=>page.locator("#discStatus").filter({hasText:"213.73 mi covered"}).waitFor({state:"attached"}));
    const tasks = await page.evaluate(()=>window.auditTasks);
    console.log(JSON.stringify({...info,longTasks:tasks.length,maxTask:Math.max(0,...tasks)}));
    await page.context().close();
}
// Run apart from timing measurements. Compare the entire typed buffers,
// including NaNs, across revisions on the same browser and architecture.
async function gridFingerprints() {
    const page=await open(1440);
    for(const [button,ready] of [["coverage","heat"],["netTab","netStats"],["netFine","netStats"]]){
        await page.locator("#"+button).click();
        await page.locator("#"+ready+":not([hidden])").waitFor({state:"attached",timeout:120000});
        const values=await page.evaluate(async coverage=>{
            async function fingerprint(grid){
                const result={};
                for(const [key,array] of Object.entries(grid)){
                    if(!ArrayBuffer.isView(array))continue;
                    const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",array));
                    result[key]=[...hash].map(x=>x.toString(16).padStart(2,"0")).join("");
                }
                return result;
            }
            if(coverage)return {cells:await fingerprint(rf.grid)};
            return {cells:await fingerprint(netState.combined),totals:netState.combined.totals,
                sites:await Promise.all(netState.layers.map(fingerprint))};
        },button==="coverage");
        console.log(JSON.stringify({button,...values}));
    }
    await page.context().close();
}
async function review(width) {
    const page = await open(width);
    await auditViews(page, async ({view,overflow,violations})=>{
        console.log(JSON.stringify({width,view,overflow,rules:violations.map(v=>({
            rule:v.id,impact:v.impact,count:v.nodes.length,examples:v.nodes.slice(0,3).map(n=>n.target),
            detail:v.nodes[0].failureSummary
        }))}));
    });
    await page.context().close();
}
// Page width alone misses labels that paint across adjacent targets.
async function layout() {
    const page = await open(1440);
    for (const result of await measureNavigation(page)) console.log(JSON.stringify(result));
    await page.context().close();
}

try {
    console.log(JSON.stringify({chromium:browser.version()}));
    if (process.argv.includes("--grids")) {
        await gridFingerprints();
    } else if (process.argv.includes("--layout")) {
        await layout();
    } else if (process.argv.includes("--accessibility")) {
        for (const width of [1440,375]) await review(width);
    } else {
        for(let i=0;i<5;i++) await measure();
    }
    if(errors.length) throw new Error(errors.join("\n"));
} finally {
    await browser.close();
}
