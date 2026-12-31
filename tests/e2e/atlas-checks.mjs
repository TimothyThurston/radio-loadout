// Shared by the read-only diagnostic and the blocking Playwright suite.
import AxeBuilder from "@axe-core/playwright";

export async function measureNavigation(page) {
    const results = [];
    for (const width of [1440,1201,1024,1011,1010,961,960,800,781,780,768,414,375,360,320]) {
        await page.setViewportSize({width,height:812});
        const layout = await page.evaluate(async ()=>{
            await document.fonts.ready;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const labels = [];
            const buttons = document.querySelectorAll("#modes button");
            for (const el of buttons) {
                const range = document.createRange();
                range.selectNodeContents(el);
                const text = range.getBoundingClientRect(), button = el.getBoundingClientRect();
                const overhang = Math.max(button.left-text.left, text.right-button.right);
                if (overhang > 1) labels.push({id:el.id, pixels:Math.round(overhang*10)/10});
            }
            return {overflow:document.documentElement.scrollWidth-innerWidth, labels};
        });
        results.push({width,...layout});
    }
    return results;
}

export async function auditViews(page, inspect) {
    for (const [view,button,ready] of [
        ["Route",null,"#discSave:enabled"],["Explore","explore","#directory:not([hidden])"],
        ["Coverage","coverage","#heat:not([hidden])"],["Network","netTab","#netStats:not([hidden])"],
        ["Emergency","emOpen","#emDialog[open]"],["Satellites","satOpen","#satDialog[open]"],
        ["HF","hfOpen","#hfSave:enabled"]
    ]) {
        if (button) await page.locator("#"+button).press("Enter");
        await page.locator(ready).waitFor({state:"attached",timeout:60_000});
        const {violations} = await new AxeBuilder({page})
            .withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
        const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
        const dialog = ["Emergency","Satellites","HF"].includes(view);
        if (dialog) {
            await page.keyboard.press("Escape");
            await page.locator("dialog[open]").waitFor({state:"detached"});
        }
        await inspect({view,overflow,violations,returnFocus:dialog ? button : null});
    }
}
