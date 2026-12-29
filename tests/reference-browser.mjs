import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { chromium } from 'playwright-core'
import { environment } from './env.mjs'

// 两个独立浏览器，分别操作画页和待还原的本机网页。整个测试不依赖外网。
const site = createServer((req, res) => {
  const send = (type, body) => {
    res.setHeader('Content-Type', type + '; charset=utf-8')
    res.end(body)
  }
  if (req.url === '/look.css')
    return send(
      'text/css',
      `
    *{box-sizing:border-box}body{margin:0;font:18px Arial;background:#f8f7f2;color:#182d26}
    header,main,section,button,img,h1,p,small,aside{position:absolute;margin:0}
    header{top:34px;left:68px;font-size:26px;font-weight:700}
    aside{top:38px;right:68px;font-size:16px}main{top:104px;left:60px;right:60px;height:550px;background:#e5ebdb;border-radius:20px}
    small{left:54px;top:80px;font:15px monospace;letter-spacing:2px}
    h1{left:51px;top:139px;font-size:72px;line-height:1.08;white-space:pre}
    p{left:54px;top:331px;font-size:19px}
    button{top:389px;left:54px;width:186px;height:56px;border:0;border-radius:28px;color:white;background:#234c39;font-size:18px}
    img{right:5%;top:50px;width:42%;height:450px;border-radius:180px 180px 10px 10px;object-fit:cover}
    section{top:870px;height:900px;left:60px}`,
    )
  if (req.url === '/change.js')
    return send(
      'text/javascript',
      "document.querySelector('button').onclick = e => e.target.innerText='已加入行程'",
    )
  if (req.url.startsWith('/view.svg'))
    return send(
      'image/svg+xml',
      `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 450">
      <rect width="500" height="450" fill="#b2cfcd"/><circle cx="173" cy="146" r="62" fill="#fff2c2"/>
      <path fill="#74978f" d="M0 269Q120 250 197 190T340 134L500 36V450H0Z"/>
      <path fill="#487974" d="M0 210Q75 162 207 253T500 205V450H0Z"/>
      <path fill="#efc676" d="M0 335Q250 335 500 169V450H0Z"/>
      <path fill="#245548" d="M0 285Q88 264 254 361T500 313V450H0Z"/>
    </svg>`,
    )
  send(
    'text/html',
    `<!doctype html><link href="/look.css" rel="stylesheet">
    <header>Roam.</header><aside>目的地　　　旅行手记　　　关于我们</aside>
    <main><small>THE OUTDOORS　/　01</small><h1>Into the\nmountains.</h1>
    <p>从山脚出发，去看日落时分的森林。</p>
    <button>加入行程　→</button><img src="/view.svg?private=demo" alt=""></main>
    <section>更多路线</section><script src="/change.js"></script>`,
  )
})
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + site.address().port
const app = await environment(undefined, ['--reference'])
const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  permissions: ['clipboard-read', 'clipboard-write'],
})
const issues = []
page.on('pageerror', (e) => issues.push(e.message))
page.setDefaultTimeout(8000)
const button = (name) => page.getByRole('button', { name, exact: true })
const image = page.locator('.webImage')
const wait = () => page.locator('.webBusy').waitFor({ state: 'hidden' })
async function open() {
  await button('网页还原').click()
  await page.getByLabel('网页地址').fill(base)
  await page.getByLabel('视口宽度').fill('1200')
  await page.getByLabel('视口高度').fill('740')
  await button('打开网页').click()
  await image.waitFor()
}
async function hit(x, y) {
  const r = await image.boundingBox()
  await page.mouse.click(r.x + (x * r.width) / 1200, r.y + (y * r.height) / 740)
}
try {
  await page.goto(app.base + '/?id=weekend')
  await open()
  await hit(210, 514)
  await page.getByText('<button>', { exact: true }).waitFor()
  if (process.argv[2]) await page.screenshot({ path: join(process.argv[2], 'huaye-web-browser.png') })
  await button('复制组件 JSON').click()
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
  assert.equal(copied.elements[0].style.borderRadius, '28px')
  await button('浏览').click()
  await hit(210, 514)
  await wait()
  await button('选取').click()
  await hit(210, 514)
  await page.locator('.webInfo').getByText('已加入行程').waitFor()
  await image.hover()
  await page.mouse.wheel(0, 360)
  await page.getByText(/滚动 360 px/).waitFor()
  await page.getByTitle('重新加载').click()
  await wait()
  await button('打开网页').click()
  await wait()
  await button('保存本机参考包').click()
  await page.locator('.webInfo code').waitFor()
  const dir = await page.locator('.webInfo code').innerText()
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.assets.length, 3)
  assert(!JSON.stringify(manifest).includes('private='))
  const markup = readFileSync(join(dir, 'dom.html.txt'), 'utf8')
  assert.match(markup, /<button /)
  assert(!markup.includes('private=') && !markup.includes('<script'))
  assert(readFileSync(join(dir, 'reference.png')).length > 3000)
  assert(JSON.parse(readFileSync(join(dir, 'activity.json'))).network.length >= 4)
  await button('整屏转图层并对照').click()
  await page.locator('.referenceOverlay').waitFor()
  await button('差异').click()
  await page
    .locator('.referenceStats')
    .getByText(/差异率/)
    .waitFor()
  const { call } = await app.connect()
  const lastFrame = async () => {
    const { frames } = await call('read', { id: 'weekend' })
    return JSON.parse((await call('read', { id: 'weekend', view: 'frame', target: frames.at(-1).id })).value)
  }
  const frame = await lastFrame()
  assert.equal(frame.width, 1200)
  assert.equal(frame.nodes.find((n) => n.text?.includes('mountains.')).lineHeight, 77.76)
  assert(frame.nodes.some((n) => n.type === 'button' && n.radius === 28 && n.fill === '#234c39'))
  assert(frame.nodes.some((n) => n.type === 'image' && n.asset))
  assert.equal(await page.locator('[data-surface] .referenceDiff').count(), 0)
  const stats = await call('compare', {
    id: 'weekend', captureId: basename(dir), frame: frame.id, rev: 2, tolerance: 0,
  })
  // 不同系统的字体渲染可能有细小差异。禁止丢失字体和行高或对图片重复裁圆角。
  assert(stats.ratio < 0.01, JSON.stringify(stats))
  console.log('Reference viewport, zero tolerance:', stats.changed, 'pixels differ')
  await button('关闭对照').click()
  await open()
  await hit(210, 514)
  await button('提取组件到画布').click()
  await page.locator('.webBrowser').waitFor({ state: 'detached' })
  await page.locator('.status').getByText('V3').waitFor()
  const part = await lastFrame()
  assert.equal(part.nodes.length, 1)
  assert.equal(part.nodes[0].type, 'button')
  assert.deepEqual(issues, [])
  console.log(
    'PASS web browser selection, click, scroll, snapshot, assets, diff, editable page and component',
  )
} catch (e) {
  console.log(await page.locator('.webBrowser footer').allTextContents(), issues)
  throw e
} finally {
  await browser.close()
  await app.close()
  site.close()
}
