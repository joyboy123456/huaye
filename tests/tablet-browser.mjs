import { chromium } from 'playwright-core'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import assert from 'node:assert/strict'

const temp = join(homedir(), '.cache/huaye-android/tmp')
mkdirSync(temp, { recursive: true })
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(temp, 'tablet-')), {
  executablePath: process.argv[2] || undefined,
  artifactsDir: temp,
  ignoreDefaultArgs: ['--disable-dev-shm-usage'],
  viewport: { width: 1280, height: 800 },
  hasTouch: true,
  isMobile: true,
})
const page = await ctx.newPage()
page.setDefaultTimeout(6500)
const errors = []
const requests = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (req) => {
  if (/^https?:/.test(req.url())) requests.push(req.url())
})
const q = (selector) => page.locator(selector)
const title = (name) => page.getByTitle(name, { exact: true })
const tap = (name) => page.getByRole('button', { name, exact: true }).tap()
const layer = (id) => q('[data-frame] .paper [data-layer="' + id + '"]')
const waitSaved = () =>
  page.waitForFunction(() => document.querySelector('.saved')?.innerText.includes('已自动保存'))
const home = pathToFileURL(resolve('dist/huaye-tablet.html')).href
const send = async (msg) => {
  await q('.compose textarea').fill(msg)
  await title('发送').tap()
}
const drag = async (x, y, dx, dy) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up()
}
const file = async () => {
  const event = page.waitForEvent('download')
  await title('导出画稿').tap()
  return JSON.parse(readFileSync(await (await event).path(), 'utf8'))
}
async function importDoc(data) {
  await title('画布文件').tap()
  await q('dialog input[type=file]').setInputFiles({
    name: 'test.huaye.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  await q('dialog').waitFor({ state: 'hidden' })
  await waitSaved()
}
try {
  await page.goto(home)
  await waitSaved()
  assert.equal(await q('.frame').count(), 1)
  assert.ok((await q('.assistant').boundingBox()).x < 20)
  assert.equal(await layer('batchCount').innerText(), '24')
  await layer('batchCount').tap()
  await send('把文字改为 32')
  await q('.review').waitFor()
  assert.equal(await layer('batchCount').innerText(), '32')
  await tap('取消')
  assert.equal(await layer('batchCount').innerText(), '24')
  await send('把文字改为 36')
  await tap('应用修改')
  await waitSaved()
  assert.equal(await layer('batchCount').innerText(), '36')
  await title('撤销').tap()
  await waitSaved()
  assert.equal(await layer('batchCount').innerText(), '24')
  await title('重做').tap()
  await waitSaved()
  await page.reload()
  await waitSaved()
  assert.equal(await layer('batchCount').innerText(), '36')
  await title('交互预览').tap()
  await q('[data-element=roasting]').tap()
  assert.match(await q('.preview [role=status]').innerText(), /第 17 批/)
  await tap('退出预览')
  await title('选择与拖动').tap()
  const start = await layer('batchCount').boundingBox()
  await drag(start.x + 30, start.y + 20, 30, 20)
  await waitSaved()
  const moved = await layer('batchCount').boundingBox()
  assert.ok(moved.x - start.x > 23)
  const corner = await q('.outline .br').boundingBox()
  await drag(corner.x + 14, corner.y + 14, 25, 30)
  await waitSaved()
  assert.ok((await layer('batchCount').boundingBox()).width > moved.width + 15)
  await title('编辑属性').tap()
  await q('.inspector textarea').fill('42')
  await q('.inspector textarea').blur()
  await waitSaved()
  assert.equal(await layer('batchCount').innerText(), '42')
  await title('收起属性').tap()
  await tap('图层')
  await q('.tree input').fill('烘焙批次')
  await title('锁定').tap()
  await waitSaved()
  await title('解锁').tap()
  await waitSaved()
  await title('隐藏').tap()
  await waitSaved()
  assert.equal(await layer('batchCount').count(), 0)
  await title('显示').tap()
  await waitSaved()
  await tap('组件')
  await tap('矩形')
  await waitSaved()
  await tap('素材')
  await q('.widgets button').first().tap()
  await waitSaved()
  await tap('页面')
  await tap('查看全部')
  await tap('对话')
  await title('画笔').tap()
  const paper = await q('.paper').first().boundingBox()
  await drag(paper.x + 50, paper.y + 270, 55, 60)
  await waitSaved()
  const doc = await file()
  assert.equal(doc.frames[0].nodes.at(-1).type, 'path')
  assert.ok(doc.frames[0].nodes.at(-1).path.length >= 2)
  assert.equal(doc.frames[0].nodes.at(-2).type, 'image')
  await title('平移画布').tap()
  const base = await q('.plane').evaluate((el) => el.style.transform)
  await drag(950, 400, 55, 5)
  assert.notEqual(await q('.plane').evaluate((el) => el.style.transform), base)
  const cdp = await ctx.newCDPSession(page)
  const touch = async (type, points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((x, id) => ({ x, y: 400, id })) })
  const scale = () => q('.zoom button:nth-child(2)').innerText().then(parseFloat)
  const before = await scale()
  await touch('touchStart', [600, 800])
  await touch('touchMove', [520, 880])
  await touch('touchEnd', [])
  await page.waitForTimeout(90)
  assert.ok((await scale()) > before * 1.6)
  await title('适应全部').tap()
  await page.setViewportSize({ width: 800, height: 1280 })
  assert.ok((await q('.assistant').boundingBox()).x < 20)
  await title('返回画布').tap()
  await title('AI 助手').tap()
  await page.setViewportSize({ width: 1280, height: 800 })
  await title('画布文件').tap()
  await q('.file').filter({ hasText: '周末旅行指南' }).tap()
  await q('[data-frame=index]').waitFor()
  await title('交互预览').tap()
  await q('[data-element=hero]').tap()
  await q('[data-element=plan]').waitFor()
  await q('[data-element=return]').tap()
  await q('[data-element=hero]').waitFor()
  await tap('退出预览')
  await page.reload()
  await q('[data-frame=index]').waitFor()
  assert.deepEqual(requests, [])
  console.log('离线触控、预览、跨页、编辑、撤销重做、保存与导出通过')
  let response, body, auth
  await page.route('https://mock.invalid/**', async (route) => {
    const request = route.request()
    body = request.postDataJSON()
    auth = request.headers().authorization
    await route.fulfill({ json: { choices: [{ message: { content: response } }] } })
  })
  await title('模型设置').tap()
  await q('dialog input').nth(0).fill('https://mock.invalid/v1')
  await q('dialog input').nth(1).fill('test-model')
  await q('dialog input').nth(2).fill('not-a-secret')
  await tap('保存配置')
  response = JSON.stringify({ reply: '已生成预览', patch: [{ id: 'title', values: { text: '测试标题' } }] })
  await layer('title').tap()
  await send('修改标题')
  await tap('应用修改')
  await waitSaved()
  assert.equal(await layer('title').innerText(), '测试标题')
  assert.equal(body.model, 'test-model')
  assert.equal(auth, 'Bearer not-a-secret')
  assert.ok(!JSON.stringify(body).includes('data:image'))
  assert.ok(!JSON.stringify(await file()).includes('not-a-secret'))
  response = JSON.stringify({ reply: '测试', patch: [{ id: 'bad', values: { x: 2 } }] })
  await send('改一个不存在的目标')
  await q('.error').waitFor()
  assert.match(await q('.error').innerText(), /找不到目标/)
  assert.equal(await layer('title').innerText(), '测试标题')
  console.log('模拟模型请求、选区修改、非法回复保护通过')
  const large = {
    ...doc,
    id: 'stress',
    title: '压力画稿',
    frames: [],
    entry: 'frame0',
    assets: {},
    comments: [],
  }
  for (let i = 0; i < 70; i++) {
    large.frames.push({
      id: 'frame' + i,
      title: '页面 ' + i,
      x: (i % 10) * 500,
      y: Math.floor(i / 10) * 900,
      width: 390,
      height: 800,
      nodes: Array.from({ length: 300 }, (_, j) => ({
        id: 'n' + i + '_' + j,
        type: 'rect',
        x: (j % 15) * 24,
        y: Math.floor(j / 15) * 36,
        width: 20,
        height: 30,
        fill: '#2656BA',
      })),
    })
  }
  await ctx.setOffline(true)
  await importDoc(large)
  await q('article[data-reduced=true] canvas').first().waitFor()
  assert.equal(await q('article').count(), 70)
  assert.equal(await q('.paper [data-layer]').count(), 0)
  await q('[data-frame=frame35] .paper').tap()
  await q('[data-frame=frame35] .paper [data-layer]').first().waitFor()
  assert.ok((await q('article').count()) < 15)
  const visible = await q('.paper [data-layer]').count()
  assert.ok(visible >= 300 && visible <= 1400)
  const perf = await page.evaluate(async () => {
    const frames = []
    for (let i = 0; i < 45; i++) {
      await new Promise(requestAnimationFrame)
      frames.push(performance.now())
      document
        .querySelector('.viewport')
        .dispatchEvent(new WheelEvent('wheel', { clientX: 600, clientY: 320, deltaY: i < 22 ? -3 : 3 }))
    }
    const sorted = frames
      .slice(1)
      .map((t, i) => t - frames[i])
      .sort((a, b) => a - b)
    return {
      median: sorted[Math.floor(sorted.length / 2)].toFixed(1),
      p95: sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
    }
  })
  console.log(
    '70 画框 / 21000 图层，聚焦后仅挂载 ' +
      visible +
      ' 个详细图层，浏览器缩放帧间隔中位数 ' +
      perf.median +
      ' ms，P95 ' +
      perf.p95 +
      ' ms',
  )
  await importDoc(JSON.parse(readFileSync('examples/周日看展.huaye.json', 'utf8')))
  await page.reload()
  await q('[data-frame=index]').waitFor()
  assert.equal(await q('.file-menu b').innerText(), '周日看展')
  const local = JSON.parse(readFileSync('examples/周日看展.huaye.json', 'utf8'))
  const png = readFileSync('client/tablet/covers/bay.webp').toString('base64')
  local.assets.photo = 'data:image/webp;base64,' + png
  local.frames[0].nodes.push({
    id: 'offlinePhoto',
    type: 'image',
    x: 4,
    y: 4,
    width: 60,
    height: 40,
    asset: 'photo',
  })
  await importDoc(local)
  await title('添加矩形').tap()
  await waitSaved()
  await page.reload()
  await layer('offlinePhoto').locator('img').waitFor()
  assert.equal(
    await layer('offlinePhoto')
      .locator('img')
      .evaluate((img) => img.naturalWidth),
    960,
  )
  assert.equal((await file()).assets.photo, local.assets.photo)
  console.log('离线重开图文稿，图片与导入数据一致')
  // 模拟安卓桥接与版本冲突，不触及线上画库。
  await page.addInitScript((doc) => {
    window.Huaye = {
      request(id, method, payload) {
        if (method === 'appearance') return
        const results = {
          model: null,
          signedIn: true,
          list: [{ title: '云端画稿', id: doc.id, rev: 7, frameCount: doc.frames.length }],
          open: { doc, rev: 7 },
        }
        if (method === 'save') {
          window.lastUpload = JSON.parse(payload)
          window.huayeReply(id, '云端版本已变化', '')
        } else window.huayeReply(id, '', JSON.stringify(results[method]))
      },
    }
  }, local)
  await page.reload()
  await title('画布文件').tap()
  await tap('画页云端')
  await q('dialog .file').filter({ hasText: '云端画稿' }).tap()
  await q('dialog').waitFor({ state: 'hidden' })
  await title('添加矩形').tap()
  await q('.saved').filter({ hasText: '待上传' }).waitFor()
  await title('画布文件').tap()
  await tap('画页云端')
  await tap('上传本机修改')
  await tap('确认上传')
  await q('dialog [role=alert]').waitFor()
  assert.equal(await page.evaluate(() => window.lastUpload.base), 7)
  assert.equal(await page.evaluate(() => window.lastUpload.doc.id), local.id)
  await page.reload()
  await q('.saved').filter({ hasText: '待上传' }).waitFor()
  assert.equal(
    await q('[data-frame=index] .paper [data-layer]').count(),
    local.frames[0].nodes.filter((n) => !n.hidden).length + 1,
  )
  console.log('模拟云端下载、显式回传与版本冲突保留本机副本通过')
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(
    errors,
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-380),
  )
  throw e
} finally {
  await ctx.close()
}
