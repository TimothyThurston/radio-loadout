// Optional, read-only diagnostics against a fresh loopback Atlas pilot.
// Start the server as described in docs/atlas.md. Keep benchmark runs isolated.
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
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
async function review(width) {
    const page = await open(width);
    async function scan(view) {
        const {violations} = await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
        const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
        console.log(JSON.stringify({width,view,overflow,rules:violations.map(v=>({
            rule:v.id,impact:v.impact,count:v.nodes.length,examples:v.nodes.slice(0,3).map(n=>n.target),
            detail:v.nodes[0].failureSummary
        }))}));
    }
    await scan("Route");
    for (const [view,button,ready] of [
        ["Explore","explore","#directory:not([hidden])"],["Coverage","coverage","#heat:not([hidden])"],
        ["Network","netTab","#netStats:not([hidden])"],["Emergency","emOpen","#emDialog[open]"],
        ["Satellites","satOpen","#satDialog[open]"],["HF","hfOpen","#hfSave:enabled"]
    ]) {
        await page.locator("#"+button).click();
        await page.locator(ready).waitFor({state:"attached"});
        await scan(view);
        if (["Emergency","Satellites","HF"].includes(view)) await page.keyboard.press("Escape");
    }
    await page.context().close();
}
// Page width alone misses labels that paint across adjacent targets.
async function layout() {
    const page = await open(1440);
    for (const width of [1440,1201,1024,1011,1010,961,960,800,781,780,768,414,375,360,320]) {
        await page.setViewportSize({width,height:812});
        const layout = await page.evaluate(async ()=>{
            await document.fonts.ready;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const labels = [];
            for (const el of document.querySelectorAll("#modes button")) {
                const range = document.createRange();
                range.selectNodeContents(el);
                const text = range.getBoundingClientRect(), button = el.getBoundingClientRect();
                const overhang = Math.max(button.left-text.left, text.right-button.right);
                if(overhang > 1) labels.push({id:el.id, pixels:Math.round(overhang*10)/10});
            }
            return {overflow:document.documentElement.scrollWidth-innerWidth, labels};
        });
        console.log(JSON.stringify({width,...layout}));
    }
    await page.context().close();
}

try {
    console.log(JSON.stringify({chromium:browser.version()}));
    if (process.argv.includes("--layout")) {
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
