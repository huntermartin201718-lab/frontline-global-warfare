import puppeteer from 'puppeteer-core'

const chrome = process.env.CHROME || '/usr/local/bin/google-chrome'
const base = process.env.FRONTLINE_URL || 'http://127.0.0.1:4319'
const out = process.env.SHOT_DIR || 'docs/screenshots'

const browser = await puppeteer.launch({
  executablePath: chrome,
  protocolTimeout: 120000,
  headless: 'new',
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1440,900',
    '--no-sandbox',
    '--disable-dev-shm-usage',
  ],
  defaultViewport: { width: 1440, height: 900 },
})

function hook(page, name) {
  const errors = []
  page.on('pageerror', (err) => { errors.push(String(err)); console.error(name, err) })
  page.on('console', (msg) => {
    if (msg.type() === 'error') { errors.push(msg.text()); console.error(name, msg.text()) }
  })
  return {
    name,
    errors,
    async ready() {
      await page.evaluateOnNewDocument(() => localStorage.setItem('fl-quality', 'low'))
      const res = await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 20000 })
      console.log(name, 'goto', res?.status(), page.url())
      const info = await page.evaluate(() => document.body?.innerText?.slice(0, 80) || 'empty')
      console.log(name, 'body', info.replace(/\n/g, ' '))
      const start = Date.now()
      while (Date.now() - start < 20000) {
        const ok = await page.evaluate(() => !!window.__FRONTLINE__).catch(() => false)
        if (ok) return
        await new Promise((r) => setTimeout(r, 200))
      }
      throw new Error(`${name} did not boot`)
    },
  }
}

const a = await browser.newPage()
const b = await browser.newPage()
const ha = hook(a, 'alpha')
const hb = hook(b, 'bravo')
await ha.ready()
await hb.ready()
await a.screenshot({ path: `${out}/01-menu.png` })

await a.evaluate(() => {
  document.getElementById('callsign').value = 'Alpha'
  document.getElementById('callsign').dispatchEvent(new Event('change'))
})
await b.evaluate(() => {
  document.getElementById('callsign').value = 'Bravo'
  document.getElementById('callsign').dispatchEvent(new Event('change'))
})
await a.click('[data-mode="tdm"]')
await b.click('[data-mode="tdm"]')
async function untilLive(page, name) {
  const start = Date.now()
  while (Date.now() - start < 20000) {
    const phase = await page.evaluate(() => window.__FRONTLINE__?.state().phase).catch(() => null)
    if (phase === 'live') return
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`${name} never reached live`)
}
await untilLive(a, 'alpha')
await untilLive(b, 'bravo')
await a.click('#view')
await new Promise((r) => setTimeout(r, 400))
await a.keyboard.down('KeyW')
await a.mouse.move(720, 400)
await a.mouse.down()
await new Promise((r) => setTimeout(r, 500))
await a.mouse.up()
await a.keyboard.up('KeyW')
await new Promise((r) => setTimeout(r, 400))
const seen = await b.evaluate(() => {
  const s = window.__FRONTLINE__.state()
  return {
    phase: s.phase,
    names: s.players.map((p) => p.name),
    bots: s.players.filter((p) => p.bot).length,
    alpha: s.players.find((p) => p.name === 'Alpha'),
  }
})
if (!seen.names.includes('Alpha') || !seen.names.includes('Bravo')) {
  throw new Error(`players missing ${JSON.stringify(seen.names)}`)
}
if (seen.bots < 1) throw new Error('expected bots')
await a.screenshot({ path: `${out}/02-desktop-play.png` })
await b.screenshot({ path: `${out}/03-second-client.png` })

await a.evaluate(async () => {
  await window.__FRONTLINE__.enterXR()
})
await new Promise((r) => setTimeout(r, 1200))
const xr = await a.evaluate(() => window.__FRONTLINE__.state().presenting)
if (!xr) throw new Error('Enter VR did not start a session')
await a.screenshot({ path: `${out}/04-vr-emulator.png` })

const bad = [...ha.errors, ...hb.errors].filter((line) => !/DevTools|favicon|WebGL/i.test(line))
await browser.close()
if (bad.length) {
  console.error(bad.join('\n'))
  process.exit(1)
}
console.log('browser play ok', JSON.stringify({ bots: seen.bots, players: seen.names.length, xr: true }))
