import puppeteer from 'puppeteer-core'

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/google-chrome',
  protocolTimeout: 30000,
  headless: 'new',
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--disable-dev-shm-usage',
  ],
  defaultViewport: { width: 1440, height: 900 },
})

async function open(name) {
  const page = await browser.newPage()
  page.on('pageerror', (err) => console.log(name, 'PAGE', err.message))
  await page.evaluateOnNewDocument(() => localStorage.setItem('fl-quality', 'low'))
  await page.goto('http://127.0.0.1:4319/', { waitUntil: 'domcontentloaded' })
  for (let i = 0; i < 40; i++) {
    const ok = await page.evaluate(() => !!window.__FRONTLINE__).catch(() => false)
    if (ok) return page
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`${name} did not boot`)
}

async function until(page, pred, label) {
  for (let i = 0; i < 80; i++) {
    const ok = await page.evaluate(pred).catch(() => false)
    if (ok) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(label)
}

const a = await open('alpha')
await a.screenshot({ path: 'docs/screenshots/01-menu.png' })
await a.evaluate(() => {
  const input = document.getElementById('callsign')
  input.value = 'Alpha'
  input.dispatchEvent(new Event('change'))
  document.querySelector('[data-mode="tdm"]').click()
})
await until(a, () => window.__FRONTLINE__.state().phase === 'live', 'alpha live')
await a.click('#view')
await a.keyboard.down('KeyW')
await a.mouse.move(700, 420)
await a.mouse.down()
await new Promise((r) => setTimeout(r, 700))
await a.mouse.up()
await a.keyboard.up('KeyW')
await new Promise((r) => setTimeout(r, 400))
await a.screenshot({ path: 'docs/screenshots/02-desktop-play.png' })
const mid = await a.evaluate(() => {
  const s = window.__FRONTLINE__.state()
  return { names: s.players.map((p) => p.name), bots: s.players.filter((p) => p.bot).length, hp: s.you?.hp }
})
console.log('alpha', mid)

const b = await open('bravo')
await b.evaluate(() => {
  const input = document.getElementById('callsign')
  input.value = 'Bravo'
  input.dispatchEvent(new Event('change'))
  document.querySelector('[data-mode="tdm"]').click()
})
await until(b, () => window.__FRONTLINE__.state().phase === 'live' || window.__FRONTLINE__.state().phase === 'waiting', 'bravo joined')
await new Promise((r) => setTimeout(r, 800))
const seen = await b.evaluate(() => window.__FRONTLINE__.state().players.map((p) => p.name))
console.log('bravo sees', seen)
if (!seen.includes('Alpha')) throw new Error('second client cannot see Alpha')
await b.screenshot({ path: 'docs/screenshots/03-second-client.png' })

await a.evaluate(() => window.__FRONTLINE__.enterXR())
await until(a, () => window.__FRONTLINE__.state().presenting === true, 'vr session')
await new Promise((r) => setTimeout(r, 800))
await a.screenshot({ path: 'docs/screenshots/04-vr-emulator.png' })
console.log('captured')
await browser.close()
