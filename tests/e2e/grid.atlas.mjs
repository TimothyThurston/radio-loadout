import { test, expect } from "./browser.fixture.mjs";

const wait = {timeout:60_000};

test("DFW startup defers the Austin pack and a later regional drive loads it once",async ({page})=>{
    const packs=[];
    page.on("request",req=>{
        const path=new URL(req.url()).pathname;
        if(path.endsWith(".gz"))packs.push(path.split("/").at(-1));
    });
    await page.goto("/atlas");
    await expect(page.locator("#discSave")).toBeEnabled(wait);
    expect(packs).toContain("dfw-cover.gz");
    expect(packs).not.toContain("austin-region.gz");
    await page.locator("#roadOpen").click();
    await page.locator("#roadExamples button").filter({hasText:"Austin"}).click();
    await expect(page.locator("#discStatus")).toContainText("213.73 mi covered",wait);
    await page.locator('#tripProfiles [data-profile-id="mobile"]').click();
    await expect(page.locator("#discSave")).toBeEnabled(wait);
    expect(packs.filter(p=>p==="austin-region.gz")).toHaveLength(1);
});

test("a single worker can be interrupted, and replacement results agree with the foreground model",async ({page})=>{
    test.setTimeout(150_000);
    await page.addInitScript(()=>{
        Object.defineProperty(navigator,"hardwareConcurrency",{value:2});
        // Hold the first real worker response so cancellation is deterministic
        // even on a fast machine. The replacement worker runs normally.
        window.probe={created:0,stopped:0,blocked:false,replies:0};
        window.Worker=class extends Worker{
            constructor(...args){
                super(...args);
                const first=++probe.created===1;
                this.addEventListener("message",event=>{
                    if(!event.data.arrays)return;
                    if(first){probe.blocked=true;event.stopImmediatePropagation()}
                    else probe.replies++;
                });
            }
            terminate(){probe.stopped++;super.terminate()}
        };
    });
    const el=id=>page.locator("#"+id);
    await page.goto("/atlas");
    await expect(el("discSave")).toBeEnabled(wait);
    await el("netTab").click();
    await page.waitForFunction(()=>window.probe.blocked,null,wait);
    await expect(el("netExportGrid")).toBeDisabled();
    await el("netRadius").selectOption("5");
    await expect(el("netExportGrid")).toBeEnabled(wait);
    const result=await page.evaluate(()=>{
        const n=netState;
        const same=n.layers.every(({scores},i)=>{
            const tx=n.models[i].model;
            return scores.every((score,k)=>{
                if(!n.foot.mask[k])return Number.isNaN(score);
                if(k%101)return true;
                const link=networkTrace(tx,...n.foot.xy(k%n.foot.size,Math.floor(k/n.foot.size)));
                return Object.is(score,link?.score??NaN);
            });
        });
        return {...probe,same,radius:n.foot.radius,cached:n.cache.size,layers:n.layers.length};
    });
    expect(result).toMatchObject({created:2,stopped:1,radius:5,cached:5,layers:5,same:true});
    expect(result.replies).toBe(5*Math.ceil(181/16));
    await el("netMin").selectOption("3");
    await expect(el("netExportGrid")).toBeEnabled();
    expect(await page.evaluate(()=>probe.replies)).toBe(result.replies);
    // Reuse a warm worker with a different model. Compare every cell on a
    // small ITM grid, including invalid paths inside the 1 km limit.
    const itm=await page.evaluate(async ()=>{
        await loadITM();
        const {site,model}=netState.models[0];
        const tx=txModel(site,rf.dem,{...model.p,itm:{...itmDefaults,reliability:90}});
        const foot=netFootprint([site.latitude,site.longitude],5,35);
        const [layer]=await gridJobs.calculate(rf.job,[tx],foot,null,()=>{});
        const reference=networkLayer(foot,tx);
        for(let j=0;j<foot.size;j++)reference.row(j);
        return {replies:probe.replies,valid:layer.scores.some(Number.isFinite),
            same:reference.scores.every((v,k)=>Object.is(v,layer.scores[k]))};
    });
    expect(itm).toEqual({replies:result.replies+3,valid:true,same:true});
});

test("worker startup failure falls back to complete coverage without detaching terrain",async ({page})=>{
    await page.addInitScript(()=>{
        window.Worker=class {constructor(){window.triedWorker=true;throw Error("Unavailable")}};
    });
    await page.goto("/atlas");
    await expect(page.locator("#discSave")).toBeEnabled(wait);
    await page.locator("#coverage").click();
    await expect(page.locator("#heat")).toBeVisible(wait);
    const check=await page.evaluate(()=>({
        tried:window.triedWorker,cells:rf.grid.loss.length,valid:rf.grid.loss.some(Number.isFinite),
        dem:rf.dem.length,cover:rf.cover.length,cache:rf.cache.size
    }));
    expect(check).toEqual({tried:true,cells:301*301,valid:true,dem:2560**2,cover:2560**2,cache:1});
});
