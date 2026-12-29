import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWorker } from '../scripts/browser-worker.mjs'
import { environment } from './env.mjs'

// 本测试只使用本地可信夹具。浏览器没有直连目标站的通道，所有 HTTP 请求均经模拟抓取器。
const home = await mkdtemp(join(tmpdir(), 'huaye-worker-browser-'))
const socket = join(home, 'browser.sock')
const fetchSocket = join(home, 'fetch.sock')
const seen = []
const url = 'https://sample.example.test/'
const css = 'body{margin:0;background:white}section{width:100px;height:80px;background:black}'
const broker = createServer(async (req, res) => {
  assert.equal(req.url, '/fetch')
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const input = JSON.parse(Buffer.concat(chunks).toString())
  assert.deepEqual(Object.keys(input).sort(), ['accept', 'url'])
  seen.push(input.url)
  const style = new URL(input.url).pathname === '/site.css'
  const unsafeRedirect = input.url.endsWith('/unsafe')
  const html = `<!doctype html><link rel="stylesheet" href="/site.css?secret=demo">
    <section></section><button onclick="this.textContent='Done'">Start</button>
    <img src="http://127.0.0.1/private"><img src="http://169.254.169.254/metadata">`
  res.end(
    JSON.stringify({
      url: unsafeRedirect ? 'http://127.0.0.1/private' : input.url,
      body: Buffer.from(style ? css : html).toString('base64'),
      headers: { 'content-type': style ? 'text/css' : 'text/html' },
    }),
  )
})
await new Promise((ok) => broker.listen(fetchSocket, ok))
const stop = await startWorker(socket, { fetchSocket, chromiumSandbox: false })
let app
try {
  const args = ['--editor-origin=https://editor.example.test', '--worker-socket=' + socket]
  app = await environment(home, args)
  const open = { action: 'open', url, width: 360, height: 240 }
  const operate = (data) => app.post('reference', data)
  assert.equal((await operate({ ...open, url: 'http://localhost/' })).status, 409)
  assert.equal(seen.length, 0)
  assert.equal((await operate({ ...open, url: url + 'unsafe' })).status, 409)
  const page = await (await operate(open)).json()
  assert.ok(page.session, page.error)
  assert.ok(seen.every((address) => address.startsWith(url)))
  const saved = await (await operate({ action: 'capture', session: page.session })).json()
  assert.ok(saved.captureId, saved.error)
  assert.ok(!('dir' in saved) && !('pack' in saved))
  const { call, raw } = await app.connect()
  const { captureId } = saved
  const overview = await call('inspect', { captureId })
  assert.ok(!('dir' in overview))
  const { items: assets } = await call('inspect', { captureId, view: 'assets' })
  assert.equal(assets.length, 1)
  assert.equal(assets[0].url, url + 'site.css')
  const asset = await call('inspect', { captureId, view: 'asset', sha256: assets[0].sha256 })
  assert.equal(Buffer.from(asset.value, 'base64').toString(), css)
  assert.ok((await raw('inspect', { captureId, view: 'asset', sha256: '0'.repeat(64) })).isError)
  assert.ok((await raw('inspect', { session: page.session })).isError)
  const first = await call('browser', open)
  const second = await call('browser', open)
  assert.ok((await raw('browser', open)).isError)
  const { items } = await call('inspect', { session: first.session, view: 'elements' })
  const button = items.find((item) => item.tag === 'button')
  await call('browser', { action: 'click', session: first.session, x: button.x + 1, y: button.y + 1 })
  const inspect = (session) => call('inspect', { session, view: 'element', target: button.id })
  assert.equal((await inspect(first.session)).element.text, 'Done')
  assert.equal((await inspect(second.session)).element.text, 'Start')
  for (const { session } of [first, second]) await call('browser', { action: 'close', session })
  assert.equal((await operate({ action: 'close', session: page.session })).status, 200)
  const requests = seen.length
  const target = {
    id: 'worker',
    frame: 'block',
    captureId,
    element: items.find((item) => item.tag === 'section').id,
  }
  const { rev } = await call('rebuild', { ...target, title: 'Block', base: 0 })
  assert.equal((await call('compare', { ...target, rev })).changed, 0)
  assert.equal(seen.length, requests)
  await stop()
  assert.equal((await operate(open)).status, 409)
  console.log(
    'PASS isolated browser, fetch socket, capture, assets, session limit, offline rebuild and comparison',
  )
} finally {
  await app?.close()
  await stop()
  broker.close()
}
