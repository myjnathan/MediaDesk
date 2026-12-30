/** Private child process. Chrome only sees these in-memory modules and explicitly decoded frames. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'

const root = import.meta.dirname
const three = join(root, 'node_modules/three')
const film = JSON.parse(await readFile('film.json', 'utf8'))
const origin = 'https://offline.invalid/'
const files = new Map([
  [origin, '<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"three":"/three.js"}}</script>'],
  [origin + 'three.js', await readFile(join(three, 'build/three.module.js'))],
  [origin + 'three.core.js', await readFile(join(three, 'build/three.core.js'))],
  [origin + 'rounded.js', await readFile(join(three, 'examples/jsm/geometries/RoundedBoxGeometry.js'))],
  [origin + 'stage.js', await readFile(join(root, 'kinetic-stage.js'))],
])
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  userDataDir: join(process.cwd(), 'chrome'), headless: true, pipe: true,
  args: ['--disable-background-networking', '--disable-extensions', '--disable-sync',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--no-first-run', '--disable-component-update'],
})
try {
  const page = await browser.newPage()
  await page.setRequestInterception(true)
  page.on('request', req => {
    const body = files.get(req.url())
    if (!body) return req.abort()
    return req.respond({ body, contentType: req.url() === origin ? 'text/html' : 'text/javascript' })
  })
  await page.goto(origin)
  await page.evaluate(async data => {
    const { createFilm } = await import('/stage.js')
    window.drawFrame = await createFilm(data)
  }, film)
  const total = film.shots.reduce((sum, s) => sum + 24 * s.seconds, 0)
  const screen = Math.min(1, film.shots.length - 1)
  let frame = 0
  for (const [index, shot] of film.shots.entries()) {
    const count = shot.seconds * 24
    for (let i = 0; i < count; i++) {
      let image
      if (film.hybrid && index === screen && i < 96) {
        const sample = Math.round(i * 95 / (Math.min(count, 96) - 1))
        image = await readFile('source-' + sample + '.jpg', 'base64')
      }
      const jpeg = await page.evaluate((...args) => window.drawFrame(...args), index, i / (count - 1), image)
      await writeFile('frame-' + frame + '.jpg', Buffer.from(jpeg, 'base64'), { flag: 'wx', mode: 0o600 })
      if (++frame % 12 === 0) console.log(JSON.stringify({ pct: Math.floor(92 * frame / total) }))
    }
  }
} finally {
  await browser.close()
}
