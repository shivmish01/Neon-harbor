import { chromium } from 'playwright-core'
const EXE = '/Users/shivammishra/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const OUT = '/tmp/sh'
const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader-webgl','--enable-unsafe-swiftshader','--in-process-gpu','--mute-audio','--disable-gpu-sandbox'] })
const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
const errs = []
p.on('pageerror', e => errs.push(e.message.split('\n')[0]))
await p.goto('http://localhost:4173/?debug=1&autostart=1&skipOnboard=1&unlock=founder', { waitUntil: 'domcontentloaded', timeout: 60000 })
for (let i = 0; i < 30; i++) { await p.waitForTimeout(2000); if (await p.evaluate(() => !!window.__nh)) break }
await p.evaluate(() => { const e = window.__nh, o = e.hooks.onHud; e.hooks.onHud = (h) => { window.__h = h; o(h) } })
await p.waitForTimeout(2500)
const boot = await p.evaluate(() => { const h = window.__h || {}; return { zone: h.zone && h.zone.name, km: h.worldKm, cam: h.camMode } })
console.log('BOOT ' + JSON.stringify(boot))

// jump to Shanghai (zone index 7 -> 42..48 km)
await p.evaluate(() => { window.__nh.worldKm = 42.6 })
await p.waitForTimeout(6000)
const st = await p.evaluate(() => { const h = window.__h || {}; return { zone: h.zone && h.zone.name, landmark: h.zone && h.zone.landmark, km: h.worldKm, toast: document.body.innerText.includes('SHANGHAI') } })
console.log('SHANGHAI ' + JSON.stringify(st))
await p.screenshot({ path: `${OUT}/01-shanghai-arrival.png` })

// wide landmark shot from the ring
await p.evaluate(() => {
  const n = window.__nh
  n.worldKm = 42.6
  n.pos.set(150, 0, -78)
  n.vel.set(0, 0, 0)
})
await p.waitForTimeout(3000)
await p.screenshot({ path: `${OUT}/02-shanghai-landmark-wide.png` })

// close hero shot
await p.evaluate(() => { const n = window.__nh; n.pos.set(80, 0, -50); n.vel.set(0, 0, 0) })
await p.waitForTimeout(2500)
await p.screenshot({ path: `${OUT}/03-shanghai-hero.png` })

// street level inside the city
await p.evaluate(() => { const n = window.__nh; n.pos.set(0, 0, 60); n.vel.set(0, 0, 0) })
await p.waitForTimeout(2500)
await p.screenshot({ path: `${OUT}/04-shanghai-street.png` })

console.log('PAGE_ERRORS ' + errs.length)
for (const e of errs.slice(0, 5)) console.log('  ERR ' + e)
await browser.close()
