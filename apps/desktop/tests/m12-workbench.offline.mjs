/** macOS only. Run with node apps/desktop/tests/m12-workbench.offline.mjs /Applications/Alca.app.
 * Uses synthetic files and loopback model replies. Never attaches to a personal profile or submits to a website.
 */
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'

import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { zstdCompressSync } from 'node:zlib'

async function mockProvider(cwd) {
  const requests = [],
    responses = new Map()
  const server = createServer(async (req, res) => {
    try {
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 5 * 1024 * 1024) throw Error('large request')
      }
      if (!req.url.split('?')[0].endsWith('/messages')) return res.writeHead(404).end()
      const { model, tools, messages } = JSON.parse(body)
      const mark = JSON.stringify(messages.at(-1)).match(/并行测试([甲乙])/u)?.[1]
      const out = (type, data) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
      const delta = (text) => out('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
      const finish = () => {
        out('content_block_stop', { index: 0 })
        out('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 16 } })
        out('message_stop', {})
        res.end()
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      out('message_start', {
        message: {
          id: randomUUID(),
          role: 'assistant',
          model,
          type: 'message',
          content: [],
          usage: { input_tokens: 5, output_tokens: 0 },
        },
      })
      out('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      if (!mark || !tools?.length) {
        delta(mark ? '会话' + mark : '离线测试')
        return finish()
      }
      requests.push(mark)
      console.log('stream', mark)
      delta('正在处理' + mark + '稿')
      responses.set(mark, () => {
        delta('。已完成' + mark + '稿。\n\n[图像样本](' + cwd + '/cover.jpg) 和 [文稿样本](' + cwd + '/alca.docx)')
        finish()
      })
    } catch {
      res.destroy()
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    requests,
    responses,
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

async function first({ page, wait, assert, snap, get, home, profile }) {
  await wait(1350)
  const body = await page.locator('body').innerText()
  console.log('first', body.replaceAll('\n', ' ').slice(0, 470))
  assert(body.includes('小雀'))
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await get('作品配图', 'img').first().waitFor()
  await snap('fresh')
  await get('新建作品').first().click()
  await page.getByLabel('标题', { exact: true }).fill('第一次试用海雀')
  await page.getByLabel('正文', { exact: true }).fill('在同一窗口修改正文。')
  await get('保存版本').click()
  await wait(460)
  await snap('saved')
  await get('作品库').first().click()
  await page.getByText('第一次试用海雀').first().waitFor()
  console.log('PASS clean first boot, editable draft, library')
}

async function negative({ page, get, assert, wait, snap }) {
  const input = page.getByLabel('给小雀留言')
  await input.waitFor()
  const request = '第 1 张换背景，改成月球表面'
  await input.fill(request)
  await input.press('Enter')
  await get('带到对话').waitFor()
  assert.equal(await input.inputValue(), request)
  assert.equal(await get('采用到暂存稿').count(), 0)
  await snap('refused')
  await get('带到对话').click()
  const field = page.locator('[data-composer-input][contenteditable=true]:visible').first()
  await field.waitFor()
  await wait(260)
  assert((await field.innerText()).includes(request))
  await snap('manual')
  console.log('PASS unsupported image request handed to an unsent conversation draft')
}

async function files({ page, get, snap, wait, assert }) {
  const text = async () =>
    console.log('right', (await page.locator('[data-rightbar-col]').innerText()).trim().replaceAll('\n', ' ').slice(-300))
  await get('alca.docx').waitFor()
  await page.getByLabel('给小雀留言').fill('只修改第一页')
  for (const name of ['alca.docx', 'alca.pdf', 'cover.jpg', 'alca.md']) {
    await get(name).click()
    await get('返回创作').waitFor()
    if (name === 'alca.docx')
      await page
        .getByText(/Alca document marker 531/)
        .first()
        .waitFor({ state: 'attached', timeout: 18000 })
    if (name === 'alca.pdf')
      await page
        .getByText(/Alca PDF marker 816/)
        .first()
        .waitFor({ state: 'attached', timeout: 16000 })
    if (name === 'cover.jpg')
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[data-rightbar-col] img')].some((i) => i.naturalWidth === 960 && i.clientWidth > 160),
      )
    if (name === 'alca.md') await page.getByText('Alca sample').first().waitFor()
    await wait(380)
    await text()
    await snap(name.split('.')[1])
    console.log(
      name,
      await page
        .locator('[data-rightbar-col]')
        .evaluate((e) =>
          [...e.querySelectorAll('img,iframe,canvas,embed')].map((n) => [n.tagName, n.clientWidth, n.clientHeight, n.naturalWidth]),
        ),
    )
    await get('返回创作').click()
    await wait(500)
    assert.equal(await page.getByLabel('给小雀留言').inputValue(), '只修改第一页')
  }
  await get('会话文件').first().click()
  await wait(700)
  await text()
  await snap('tree')
  console.log(
    await page.locator('[data-rightbar-col] button').evaluateAll((b) =>
      b
        .filter((n) => n.clientWidth)
        .map((n) => n.getAttribute('aria-label') || n.title)
        .slice(0, 20),
    ),
  )
  await get('返回创作').click()
  await wait(500)
  await snap('back')
}

async function material({ page, get, wait, snap, assert }) {
  await get('alca.docx').waitFor()
  const expectButton = async (name) => get(name).first().click()
  const list = async () => console.log((await page.locator('body').innerText()).split('\n').slice(-19).join(' '))
  const titles = async () =>
    console.log(
      await page.locator('[data-rightbar-col] button').evaluateAll((bs) =>
        bs
          .filter((b) => b.clientWidth && b.clientHeight)
          .map((b) => b.title || b.getAttribute('aria-label'))
          .filter(Boolean)
          .slice(0, 16),
      ),
    )
  await expectButton('cover.jpg')
  await get('返回创作').waitFor()
  await expectButton('展开对话')
  await get('收起对话').waitFor()
  await expectButton('收起对话')
  await get('cover.jpg').waitFor()
  await expectButton('alca.docx')
  await page
    .getByText(/Alca document marker 531/)
    .first()
    .waitFor({ state: 'attached', timeout: 16000 })
  await wait(250)
  await titles()
  await expectButton('分栏')
  await wait(360)
  await titles()
  await snap('split')
  await expectButton('全屏')
  await wait(380)
  await titles()
  await snap('full')
  await expectButton('从会话选素材')
  await page.getByLabel('选择 cover.jpg').waitFor()
  await page.getByLabel('选择 cover.jpg').check()
  await wait(180)
  await snap('picker')
  await expectButton('加入当前作品')
  await expectButton('确认加入 · 1 张')
  await wait(800)
  await list()
  await snap('imported')
  const canvas = get('作品配图', 'img')
  await canvas.waitFor()
  const size = await canvas.evaluate((el) => [el.width, el.height])
  console.log('canvas', size)
  assert.equal(size[0] / size[1], 16 / 9)
  assert(size[0] >= 900)
  await page.getByText('已加入 1 张配图，已保存新版本。').waitFor()
  console.log('PASS shared session image -> active work')
}

async function ownership({ page, get, wait, snap, assert }) {
  const select = async (name) => {
    await get(name).first().click()
    await get(name).and(page.locator('[aria-current=true]')).first().waitFor()
    await wait(200)
  }
  const message = page.getByLabel('给小雀留言')
  const marker = page.getByText(/Alca document marker 531/).first()
  await get('alca.docx').waitFor()
  await message.fill('只把第三张提亮')
  await get('alca.docx').click()
  await marker.waitFor({ state: 'attached', timeout: 16000 })
  await select('未命名')
  const readout = async () =>
    console.log(
      'state',
      await marker.isVisible(),
      await get('返回创作').first().isVisible(),
      await message.isVisible(),
      await get('alca.pdf').first().isVisible(),
      await get('新对话草稿').first().isVisible(),
    )
  await readout()
  await snap('second')
  assert(!(await marker.isVisible()))
  if (await get('返回创作').first().isVisible()) await get('返回创作').first().click()
  await get('alca.pdf').first().click()
  await page
    .getByText(/Alca PDF marker 816/)
    .first()
    .waitFor({ state: 'attached' })
  await select('新对话草稿')
  await readout()
  await snap('original')
  assert(
    !(await page
      .getByText(/Alca PDF marker 816/)
      .first()
      .isVisible()),
  )
  if (await get('返回创作').first().isVisible()) await get('返回创作').first().click()
  await message.waitFor()
  assert.equal(await message.inputValue(), '只把第三张提亮')
  console.log('PASS file belongs to current session only; prompt intact')
}

async function sessions({ page, get, snap, wait, assert, browser, child }) {
  const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
  const input = (p) => p.locator('[data-composer-input][contenteditable=true]:visible').first()
  const choose = (p, name) => p.getByRole('navigation', { name: '我的项目' }).getByRole('button', { name, exact: true })
  const list = () =>
    browser
      .contexts()
      .flatMap((c) => c.pages())
      .filter((p) => p.url().startsWith('dsh-app://app/'))
  const check = async (p, name) => {
    await choose(p, name).and(p.locator('[aria-current="true"]')).waitFor({ timeout: 15000 })
    await p.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: 10000, polling: 20 })
  }
  const ready = async (p) => {
    await p.getByRole('navigation', { name: '工作空间' }).waitFor()
    await p.waitForTimeout(720)
    if (await button(p, '改文案').isVisible()) await button(p, '改文案').click()
    await input(p)
      .waitFor({ timeout: 5000 })
      .catch(async (e) => {
        console.log((await p.locator('body').innerText()).replaceAll('\n', ' ').slice(0, 540))
        throw e
      })
  }
  await get('alca.docx').waitFor()
  await ready(page)
  const origin = await page.evaluate(() => performance.timeOrigin)
  await input(page).fill('第一条只留在这里')
  await wait(300)
  console.log(
    'nav',
    await page
      .locator('aside button')
      .evaluateAll((bs) =>
        bs.map((b) => [b.getAttribute('aria-label') || b.textContent.trim(), b.getAttribute('aria-current')]).filter((b) => b[1]),
      ),
  )
  for (const name of ['未命名', '新对话草稿']) {
    const t = Date.now()
    await button(page, name).click()
    await button(page, name).and(page.locator('[aria-current="true"]')).waitFor({ timeout: 5000 })
    await wait(50)
    console.log('session', name, Date.now() - t)
    await ready(page)
    if (name === '未命名') {
      assert(!(await input(page).innerText()).includes('第一条'))
      await input(page).fill('第二条在这里')
    } else assert.equal((await input(page).innerText()).trim(), '第一条只留在这里')
  }
  await get('新项目').click()
  const project = '晚霞工作室'
  await page.getByLabel('项目名称').fill(project)
  const start = Date.now()
  await get('创建并打开').click()
  const until = Date.now() + 17000
  while (Date.now() < until && list().length < 2) await wait(60)
  const other = list().find((p) => p !== page)
  assert(other)
  await check(other, project)
  console.log('first-project', Date.now() - start)
  await ready(other)
  await input(other).fill('新项目草稿')
  const second = await other.evaluate(() => performance.timeOrigin)
  const times = []
  for (let n = 0; n < 3; n++) {
    for (const [from, to, name, expected] of [
      [other, page, '我的工作室', '第一条只留在这里'],
      [page, other, project, '新项目草稿'],
    ]) {
      const t = Date.now()
      await choose(from, name).click()
      await check(to, name)
      times.push(Date.now() - t)
      await ready(to)
      assert.equal((await input(to).innerText()).trim(), expected)
    }
  }
  assert.equal(await page.evaluate(() => performance.timeOrigin), origin)
  assert.equal(await other.evaluate(() => performance.timeOrigin), second)
  assert.equal(list().length, 2)
  assert.equal(child.exitCode, null)
  console.log('PASS one app, 2 stable renderer timeOrigins. project roundtrips ms', times)
}

async function parallel({ page, get, assert, snap, mock, wait }) {
  const prompt = page.locator('[data-composer-input][contenteditable=true]:visible').first()
  const log = async () =>
    console.log(
      'nav',
      await page
        .locator('aside')
        .first()
        .innerText()
        .then((t) => t.replaceAll('\n', ' ')),
    )
  const send = async (mark) => {
    await wait(250)
    if (await get('改文案').first().isVisible()) await get('改文案').first().click()
    await prompt.fill('并行测试' + mark + '，给我两个本地文件链接')
    await prompt.press('Enter')
    await page
      .getByText('正在处理' + mark + '稿', { exact: false })
      .first()
      .waitFor({ timeout: 13000 })
    assert(mock.responses.has(mark))
    await log()
  }
  await get('alca.docx').waitFor()
  await send('甲')
  await get('未命名').first().click()
  await send('乙')
  await snap('both')
  assert.deepEqual(mock.requests, ['甲', '乙'])
  mock.responses.get('乙')()
  await page
    .getByText(/已完成乙稿/)
    .first()
    .waitFor()
  await wait(400)
  await log()
  await snap('second')
  console.log(await page.locator('a').evaluateAll((els) => els.map((a) => a.innerText).slice(-8)))
  await page.getByText('图像样本', { exact: true }).first().click()
  await get('返回创作').first().waitFor()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-rightbar-col] img')].some((i) => i.naturalWidth === 960 && i.clientWidth > 160),
  )
  await get('展开对话').first().click()
  await page.getByText('文稿样本', { exact: true }).first().click()
  await page
    .getByText(/Alca document marker 531/)
    .first()
    .waitFor({ state: 'attached', timeout: 14000 })
  await snap('file')
  mock.responses.get('甲')()
  await wait(600)
  await log()
  assert(
    !(await page
      .getByText(/已完成甲稿/)
      .first()
      .isVisible()),
  )
  await page.locator('aside button').filter({ hasText: /甲/ }).first().click()
  await page
    .getByText(/已完成甲稿/)
    .first()
    .waitFor()
  assert(
    !(await page
      .getByText(/已完成乙稿/)
      .first()
      .isVisible()),
  )
  await snap('first')
  console.log('PASS reversed parallel streams and inline file routing')
}

async function schedule({ page, get, snap, assert, wait }) {
  const click = async (s) => get(s).first().click()
  const field = (s) => get(s, s === '发布平台' ? 'combobox' : 'textbox')
  await click('运营日历')
  await click('安排当前稿')
  await field('平台标题').fill('旅程 · 第一份稿')
  await field('平台正文').fill('正在写首段')
  await field('发布平台').selectOption('抖音')
  await field('平台标题').fill('另一份稿')
  await click('存到日历')
  await click('资料索引')
  await click('暂存作品')
  await wait(320)
  await snap('pending')
  await page.getByText('旅程 · 第一份稿', { exact: true }).first().click()
  assert.equal(await field('平台正文').inputValue(), '正在写首段')
  await field('平台正文').fill('第一份稿的修改')
  await click('任务')
  await page.getByText('旅程 · 第一份稿', { exact: true }).first().click()
  assert.equal(await field('平台正文').inputValue(), '第一份稿的修改')
  await click('存到日历')
  await click('运营日历')
  await get('查看计划 旅程 · 第一份稿').waitFor()
  await get('查看计划 另一份稿').waitFor()
  await wait(300)
  await snap('two')
  await click('查看计划 旅程 · 第一份稿')
  await wait(250)
  await snap('detail')
  console.log('pass', (await page.locator('body').innerText()).split('\n').slice(-21).join(' ').slice(-360))
}

async function film({ page, get, snap, wait, E, profile, join, readFileSync, readdirSync, assert }) {
  const click = async (s) => get(s).click()
  const input = page.getByLabel('给小雀留言')
  const send = async (s) => {
    await input.fill(s)
    await input.press('Enter')
    await wait(350)
  }
  const log = async (tag) => {
    await snap(tag)
    console.log(tag, (await page.locator('body').innerText()).split('\n').slice(-22).join(' '))
  }
  await input.waitFor()
  console.log('app', await page.title())
  await send('第 3 张调暖一点')
  await click('微调')
  await log('photo')
  await click('采用到暂存稿')
  await get('保存版本').waitFor()
  await wait(800)
  await log('draft')
  const [chosen] = await Promise.all([page.waitForEvent('filechooser'), click('导入视频')])
  await chosen.setFiles(join(E, 'short.mp4'))
  await page.getByText(/^18 秒 ·/).waitFor()
  await input.waitFor()
  await page.getByLabel('标题', { exact: true }).fill('测试片段')
  await page.getByLabel('正文', { exact: true }).fill('一段合成视频，验证素材编辑与回读。')
  await wait(300)
  await log('video')
  await send('剪掉开头 2 秒')
  await page.getByLabel('入点').fill('2.5')
  await page.getByLabel('入点').press('Tab')
  await click('保留选段')
  await page.getByText(/^15.5 秒 ·/).waitFor()
  await click('采用到暂存稿')
  await get('采用到暂存稿').waitFor({ state: 'hidden', timeout: 35000 })
  await click('撤销上次采用')
  await page.getByText(/^18 秒 ·/).waitFor()
  await click('重做')
  await page.getByText(/^15.5 秒 ·/).waitFor()
  await send('6 到 9 秒放慢到 0.5 倍')
  await page.getByText(/^18.5 秒 ·/).waitFor()
  await send('选段调暖一点')
  await send('加字幕「山谷的晨光」')
  await page.getByText('山谷的晨光', { exact: true }).waitFor()
  await log('proof')
  await click('采用到暂存稿')
  await get('采用到暂存稿').waitFor({ state: 'hidden', timeout: 35000 })
  await wait(400)
  await log('finish')
  await click('暂存作品')
  await wait(350)
  await log('shelf')
  console.log('files', readdirSync(join(profile, 'Studio', 'Exports')))
}

async function restart({ page, get, assert, snap, wait, join, profile, readdirSync }) {
  const click = async (n) => get(n).first().click()
  await get('alca.docx').waitFor()
  console.log('startup', (await page.locator('body').innerText()).split('\n').slice(-23).join(' '))
  await page.getByText(/^18.5 秒 ·/).waitFor()
  await snap('restored')
  assert.equal(await page.getByLabel('入点').inputValue(), '6')
  assert.equal(await page.getByLabel('出点').inputValue(), '9')
  await click('关联同题图文')
  const select = page.getByLabel('选择同题图文')
  const val = await select.locator('option').filter({ hasText: '山水之间' }).first().getAttribute('value')
  await select.selectOption(val)
  await click('确认关联')
  await page.getByRole('button', { name: /同题图文 · 山水/ }).click()
  await wait(450)
  await get('同题视频 · 测试片段').waitFor()
  await snap('linkedPhoto')
  await click('同题视频 · 测试片段')
  await page.getByText(/^18.5 秒 ·/).waitFor()
  await snap('linkedClip')
  const input = page.getByLabel('给小雀留言')
  await input.fill('删掉 6 到 9 秒')
  await input.press('Enter')
  await page.getByText(/^12.5 秒 ·/).waitFor()
  await click('采用到暂存稿')
  await get('采用到暂存稿').waitFor({ state: 'hidden', timeout: 35000 })
  await click('保存版本')
  await wait(520)
  await snap('saved')
  const dir = join(profile, 'Studio', 'Exports')
  const durations = readdirSync(dir)
    .filter((s) => s.endsWith('.mp4'))
    .map((file) => {
      const streams = JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', join(dir, file)]),
      ).streams
      assert.equal(streams.length, 2)
      assert(Math.abs(Number(streams[0].duration) - Number(streams[1].duration)) < 0.08)
      return Number(streams[0].duration)
    })
    .sort((a, b) => a - b)
  console.log('durations', durations)
  assert.deepEqual(durations, [12.5, 15.5, 18, 18.5])
  console.log('PASS saved version after restart, actual media verified')
}

async function saved({ page, get, wait, snap, assert }) {
  await get('alca.docx').waitFor()
  await wait(650)
  await page.getByText(/^12.5 秒 ·/).waitFor()
  await snap('saved')
  await page.getByRole('button', { name: /同题图文 · 山水/ }).click()
  await get('同题视频 · 测试片段').click()
  await page.getByText(/^12.5 秒 ·/).waitFor()
  await get('发布准备').first().click()
  await wait(450)
  await snap('prepare')
  await page
    .getByText(/已选.*1.*1.*1 条视频/)
    .first()
    .waitFor()
  await page
    .getByText(/creator.xiaohongshu.com/)
    .first()
    .waitFor()
  console.log('PASS video reloaded, Xiaohongshu local preparation only')
  console.log((await page.locator('body').innerText()).split('\n').slice(-28).join(' '))
}

const X = fileURLToPath(new URL('../../../', import.meta.url))
const bundle = resolve(process.argv[2] || '/Applications/Alca.app')
const app = join(bundle, 'Contents/MacOS/Alca')
assert.equal(process.platform, 'darwin')
assert(existsSync(app))
execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', '-R=identifier "com.myjnathan.alca.preview"', bundle])
const E = realpathSync(mkdtempSync(join(tmpdir(), 'alca-evidence-')))
console.log('Synthetic evidence:', E)
const { chromium } = createRequire(join(X, 'apps/web/package.json'))('playwright')
const fixtures = join(E, 'fixtures')
mkdirSync(fixtures)
const python = join(bundle, 'Contents/Resources/runtime/primary-runtime/dependencies/python/bin/python3')
execFileSync(
  python,
  [
    '-I',
    '-B',
    '-c',
    `from docx import Document
from PIL import Image, ImageDraw
im=Image.new('RGB',(960,540),'#274b6b')
ImageDraw.Draw(im).ellipse((140,95,440,395),fill='#eea648')
im.save('cover.jpg')
d=Document()
d.add_heading("Alca document marker 531",1)
d.add_paragraph("Synthetic test document")
d.save("alca.docx")`,
  ],
  { cwd: fixtures },
)
writeFileSync(join(fixtures, 'alca.md'), '# Alca sample\n')
writeFileSync(
  join(fixtures, 'alca.pdf'),
  Buffer.from(
    'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA1OTUgODQyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggNTAgPj4Kc3RyZWFtCkJUIC9GMSAyMiBUZiA2MCA3MjAgVGQgKEFsY2EgUERGIG1hcmtlciA4MTYpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDAzMTEgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo0MTEKJSVFT0YK',
    'base64',
  ),
)
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=320x180:rate=30:duration=18',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:duration=18',
  '-c:v',
  'libx264',
  '-c:a',
  'aac',
  join(E, 'short.mp4'),
])
async function run(name, exercise, resume) {
  const snaps = join(E, name)
  mkdirSync(snaps)
  const root = resume || realpathSync(mkdtempSync(join(E, 'profile-')))
  const started = Date.now()
  console.log('Begin', name)

  const profile = join(root, 'profile'),
    cwd = join(root, 'old'),
    home = join(profile, 'harness')
  const workspaceFile = join(home, 'storages', 'workspace.json')
  const pages = Array.from({ length: 8 }, (_, i) => 'cards/0' + String(i + 1) + '.png')
  console.log('Isolated files', root)

  // An old workspace with a real, persisted v4 session header. No account or model involved.
  const w = randomUUID(),
    env = randomUUID(),
    id = 'session-' + randomUUID()
  const now = Date.now(),
    date = new Date(now).toISOString()
  const history = join(home, 'sessions', '--' + cwd.slice(1).replaceAll('/', '-') + '--', id)
  if (!resume && !['first', 'negative'].includes(name)) {
    for (const folder of [history, join(home, 'storages'), join(cwd, 'cards')]) mkdirSync(folder, { recursive: true })
    writeFileSync(
      workspaceFile,
      JSON.stringify({
        unit: { name: 'workspace', version: 3 },
        global: { initialized: true, workspaceIds: [w], archivedSessionIds: [], pinnedSessionIds: [], defaultWorkspaceId: w },
        tables: {
          workspaces: { [w]: { title: 'old', defaultEnvironmentId: env, sessionIds: [id], createdAt: date, updatedAt: date } },
          environments: { [env]: { resources: [{ kind: 'dir', path: cwd }], createdAt: date, updatedAt: date } },
        },
      }),
    )
    const header = {
      type: 'session',
      version: 4,
      id,
      createdAt: now,
      cwd,
      isSeeded: false,
      delegationDepth: 0,
      agentPreset: 'standard',
    }
    writeFileSync(join(history, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(JSON.stringify(header) + '\n')))
    for (const f of readdirSync(join(E, 'fixtures'))) writeFileSync(join(cwd, f), readFileSync(join(E, 'fixtures', f)))
  }
  const mock = name === 'parallel' ? await mockProvider(cwd) : null
  const block = 'http://127.0.0.1:1'
  const child = spawn(
    app,
    [
      '--user-data-dir=' + profile,
      '--remote-debugging-port=0',
      '--lang=zh-CN',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--proxy-server=' + block,
      '--proxy-bypass-list=127.0.0.1;localhost;[::1]',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    ],
    {
      cwd: root,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        PATH: process.env.PATH,
        HOME: root,
        TMPDIR: root,
        CFFIXED_USER_HOME: root,
        ...(mock
          ? { DEEPSEEK_BASE_URL: mock.url, DEEPSEEK_SEARCH_BASE_URL: mock.url, DEEPSEEK_API_KEY: 'offline-local-fixture' }
          : {}),
        USER: 'test',
        ZDOTDIR: root,
        DSH_HOME: home,
        DSH_AGENTS_HOME: join(root, 'agents'),
        DSH_TELEMETRY_DISABLED: '1',
        HTTP_PROXY: block,
        HTTPS_PROXY: block,
        NO_PROXY: '127.0.0.1,localhost,::1',
        NODE_USE_ENV_PROXY: '1',
      },
    },
  )
  let endpoint, browser, page
  const errors = []
  child.stderr.on('data', (d) => {
    if (/Error occurred in handler|FATAL|Check failed/.test(d.toString())) errors.push(d.toString().slice(0, 260))
  })
  child.stderr.on('data', (data) => {
    endpoint ??= data.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z\d-]+)/)?.[1]
  })
  async function until(read) {
    const deadline = Date.now() + 30000
    while (child.exitCode === null && !child.signalCode && Date.now() < deadline) {
      const result = read()
      if (result) return result
      await wait(150)
    }
    throw Error('Isolated preview did not start')
  }
  const snap = async (name) => page.screenshot({ path: join(snaps, name + '.png'), scale: 'css' })
  try {
    browser = await chromium.connectOverCDP(await until(() => endpoint))
    page = await until(() =>
      browser
        .contexts()[0]
        ?.pages()
        .find((p) => p.url().startsWith('dsh-app://app/')),
    )
    page.setDefaultTimeout(10000)
    const get = (name, role = 'button') => page.getByRole(role, { name, exact: true })
    page.on('pageerror', (err) => {
      errors.push(err.message)
      console.error('pageError', err.message.slice(0, 300))
    })
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log('error', msg.text().slice(0, 250))
    })
    await page.getByRole('navigation', { name: '工作空间' }).waitFor()
    await exercise({
      page,
      mock,
      get,
      snap,
      wait,
      root,
      profile,
      home,
      cwd,
      E,
      X,
      assert,
      join,
      readFileSync,
      readdirSync,
      browser,
      errors,
      child,
    })
    assert.deepEqual(errors, [])
  } catch (error) {
    if (page) await snap('failure').catch(() => {})
    throw error
  } finally {
    mock?.close()
    await browser?.close().catch(() => {})
    if (!child.signalCode && child.exitCode === null) child.kill('SIGTERM')
    for (let i = 0; i < 20 && child.exitCode === null && !child.signalCode; i++) await wait(150)
    if (!child.signalCode && child.exitCode === null) child.kill('SIGKILL')
  }
  console.log('PASS', name, Date.now() - started, 'ms')
  return root
}
for (const task of [first, negative, files, material, ownership, sessions, parallel, schedule]) await run(task.name, task)
const edited = await run('film', film)
await run('restart', restart, edited)
await run('saved', saved, edited)
// Only delete profiles allocated by this process, under a unique test folder.
for (const entry of readdirSync(E)) if (entry.startsWith('profile-')) rmSync(join(E, entry), { recursive: true, force: true })
console.log('PASS Alca desktop; no live site or API used.', E)
