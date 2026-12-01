import { chromium } from '/Users/hitheshkaranth/Documents/Skanda-Radiology/app/node_modules/playwright-core/index.mjs'
import { renameSync } from 'node:fs'
const BASE = 'https://radgenis.com'
const only = process.argv[2]
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const CURSOR = `addEventListener('DOMContentLoaded',()=>{const c=document.createElement('div');c.style.cssText='position:fixed;z-index:2147483647;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(233,162,59,.9);box-shadow:0 0 0 2px #fff,0 2px 10px rgba(0,0,0,.5);pointer-events:none;transition:transform .12s';document.body.appendChild(c);addEventListener('mousemove',e=>{c.style.left=e.clientX+'px';c.style.top=e.clientY+'px'},true);addEventListener('mousedown',()=>c.style.transform='scale(.7)',true);addEventListener('mouseup',()=>c.style.transform='',true)})`
async function scene(name, fn) {
  if (only && only !== name) return
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, recordVideo: { dir: 'recraw', size: { width: 1600, height: 1000 } } })
  await ctx.addInitScript(CURSOR)
  const p = await ctx.newPage()
  const t0 = Date.now()
  const click = async (loc, opts = {}) => { await loc.scrollIntoViewIfNeeded({ timeout: 8000 }); await p.waitForTimeout(200); const box = await loc.boundingBox(); if (!box) throw new Error('no box'); await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 }); await p.waitForTimeout(250); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(opts.after ?? 700) }
  const demo = async () => { await p.goto(BASE + '/demo', { waitUntil: 'networkidle' }); await p.waitForTimeout(600); await p.evaluate(() => document.querySelector('[class*=demo-banner],[class*=DemoBanner]')?.remove()) }
  let mark = 0
  try { await fn({ p, click, demo, start: () => { mark = (Date.now() - t0) / 1000 } }) } catch (e) { console.log(name, 'error', e.message) }
  await p.waitForTimeout(600)
  const path = await p.video().path(); await ctx.close()
  renameSync(path, `recraw/${name}.webm`); console.log(name, 'start', mark.toFixed(1))
  return mark
}
const marks = {}
marks.import = await scene('import', async ({ p, click, demo, start }) => {
  await demo(); start()
  await p.mouse.move(800, 500); await p.waitForTimeout(500)
  await click(p.getByRole('button', { name: /New/ }).first(), { after: 1000 })
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), click(p.getByRole('button', { name: /Choose files/i }).first(), { after: 300 })])
  await chooser.setFiles('rec/chest-sample.png'); await p.waitForTimeout(2500)
  await p.mouse.move(900, 450, { steps: 30 }); await p.waitForTimeout(1200)
})
marks.analyse = await scene('analyse', async ({ p, click, demo, start }) => {
  await demo(); start()
  await p.mouse.move(820, 520, { steps: 20 }); await p.waitForTimeout(800)
  await p.keyboard.press('o'); await p.waitForTimeout(1100); await p.keyboard.press('o'); await p.waitForTimeout(1100)
  await p.keyboard.press('h'); await p.waitForTimeout(1500); await p.keyboard.press('h'); await p.waitForTimeout(900)
  const card = p.getByRole('button', { name: /Finding 1/ }).first(); if (await card.count()) await click(card, { after: 1600 })
  const card2 = p.getByRole('button', { name: /Finding 3/ }).first(); if (await card2.count()) await click(card2, { after: 1600 })
})
marks.review = await scene('review', async ({ p, click, demo, start }) => {
  await demo(); await click(p.getByRole('button', { name: /Diffuse nodules/ }).first(), { after: 1200 }); start()
  const accept = p.getByRole('button', { name: /^Accept/ }); const dismiss = p.getByRole('button', { name: /^Dismiss/ })
  await click(accept.first(), { after: 1200 })
  if (await dismiss.count()) await click(dismiss.nth(0), { after: 1200 })
  if (await accept.count()) await click(accept.first(), { after: 1400 })
})
marks.report = await scene('report', async ({ p, click, demo, start }) => {
  await demo(); start()
  await click(p.getByRole('tab', { name: 'Report' }).first(), { after: 900 })
  await click(p.getByRole('button', { name: 'Exam template' }), { after: 900 })
  await click(p.locator('[role=dialog]').last().getByRole('button', { name: /X-ray chest PA/ }), { after: 1200 })
  const findings = p.locator('[contenteditable="true"]').nth(2)
  await click(findings, { after: 300 }); await p.keyboard.press('Meta+a')
  await p.keyboard.type('Lungs: Left upper zone consolidation, no pneumothorax.\nPleura: Left lower zone pleural effusion.\nHeart: Normal size.', { delay: 18 })
  await p.waitForTimeout(500)
  await click(p.getByRole('button', { name: 'Impression from findings' }), { after: 1600 })
  await click(p.locator('[role=dialog]').last().getByRole('button', { name: /Replace impression|Apply/ }), { after: 1800 })
})
marks.deliver = await scene('deliver', async ({ p, click, demo, start }) => {
  await demo(); await p.getByRole('button', { name: 'Open report' }).click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: 'Exam template' }).click(); await p.waitForTimeout(600)
  await p.locator('[role=dialog]').last().getByRole('button', { name: /X-ray chest PA/ }).click(); await p.waitForTimeout(1200)
  start()
  const share = p.getByRole('button', { name: /Share report/ }); await share.scrollIntoViewIfNeeded(); await p.waitForTimeout(500)
  await click(share, { after: 1200 })
  const dlg = p.locator('[role=dialog]').last()
  await click(dlg.getByRole('checkbox').nth(1), { after: 800 })
  await click(dlg.getByText('Preview report text'), { after: 1600 })
  await p.mouse.wheel(0, 400); await p.waitForTimeout(1200)
  await click(dlg.getByRole('checkbox').last(), { after: 1500 })
})
console.log(JSON.stringify(marks))
await b.close()
