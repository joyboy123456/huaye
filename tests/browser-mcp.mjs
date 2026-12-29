import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { environment } from './env.mjs'

// 只有待还原的本机网页。整个流程通过 MCP 完成，不打开画页编辑器。
const width = 480
const height = 320
const box = { x: 64, y: 48, width: 120, height: 80 }
const site = createServer((req, res) => {
  const send = (type, body) => {
    res.setHeader('Content-Type', type + '; charset=utf-8')
    res.end(body)
  }
  if (req.url === '/layout.css')
    return send(
      'text/css',
      `html{background:white;scrollbar-width:none}body{margin:0;height:200vh}
      button,img,section{position:absolute;top:24px}
      button{left:24px;width:160px;height:80px;border:0;border-radius:12px;background:#234c39;color:white}
      img{left:224px;width:96px;height:80px}
      section{left:${box.x}px;top:${height + box.y}px;
        width:${box.width}px;height:${box.height}px;background:black}`,
    )
  if (req.url === '/change.js')
    return send(
      'text/javascript',
      "document.querySelector('button').onclick = e => e.target.textContent='已加入'",
    )
  if (req.url.startsWith('/sun.svg'))
    return send(
      'image/svg+xml',
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 80">
        <circle cx="48" cy="40" r="36" fill="orange"/></svg>`,
    )
  send(
    'text/html',
    `<!doctype html><link rel="stylesheet" href="/layout.css">
    <button>加入</button><img src="/sun.svg?private=demo" alt=""><section></section>
    <script src="/change.js"></script>`,
  )
})

function checkPng(result) {
  assert(!result.isError, result.content[0].text)
  const image = result.content.find((item) => item.type === 'image')
  assert.equal(image?.mimeType, 'image/png')
  const bytes = Buffer.from(image.data, 'base64')
  assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a')
  assert.equal(bytes.readUInt32BE(16), width)
  assert.equal(bytes.readUInt32BE(20), height)
}

const app = await environment(undefined, ['--reference'])
try {
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + site.address().port
  const { call, raw } = await app.connect()
  const { session } = await call('browser', { action: 'open', url, width, height })
  const other = await call('browser', { action: 'open', url, width, height })
  assert.notEqual(other.session, session)
  const invalid = '00000000-0000-4000-8000-000000000000'
  assert((await raw('browser', { action: 'capture', session: invalid })).isError)
  assert((await raw('inspect', { session: invalid, view: 'elements' })).isError)
  const elements = await call('inspect', { session, view: 'elements' })
  assert.equal(elements.nextOffset, null)
  const button = elements.items.find((item) => item.tag === 'button')
  assert.equal(button?.text, '加入')
  await call('browser', { action: 'click', session, x: 104, y: 64 })
  const { element } = await call('inspect', { session, view: 'element', target: button.id })
  assert.equal(element.text, '已加入')
  assert.equal(element.style.borderRadius, '12px')
  const before = await call('inspect', { session: other.session, view: 'element', target: button.id })
  assert.equal(before.element.text, '加入')
  await call('browser', { action: 'close', session: other.session })
  checkPng(await raw('inspect', { session, view: 'screenshot' }))

  const first = await call('browser', { session, action: 'capture' })
  assert(first.captureId)
  const assets = await call('inspect', { session, view: 'assets' })
  assert.equal(assets.items.length, 3)
  assert.doesNotMatch(JSON.stringify(assets), /private=/)
  await call('browser', { session, action: 'scroll', delta: height })
  const { captureId } = await call('browser', { session, action: 'capture' })
  assert(captureId && captureId !== first.captureId)
  await call('browser', { action: 'close', session })
  assert((await raw('browser', { action: 'capture', session })).isError)
  assert((await raw('inspect', { session, view: 'elements' })).isError)

  // 关闭浏览器后仍能按采集 ID 重建不同状态，不能把文件路径作为采集 ID。
  const id = 'rebuildTest'
  const readFrame = async (target) => JSON.parse((await call('read', { id, view: 'frame', target })).value)
  const start = { id, base: 0, frame: 'index', title: '示例', captureId: first.captureId }
  const saved = await call('inspect', { captureId: first.captureId, view: 'elements' })
  assert(saved.items.some((item) => item.id === button.id && item.text === '已加入'))
  const path = '../references/' + first.captureId
  assert((await raw('inspect', { captureId: path, view: 'elements' })).isError)
  assert((await raw('rebuild', { ...start, captureId: path })).isError)
  assert((await raw('rebuild', { ...start, id: '../weekend' })).isError)
  assert((await raw('rebuild', { ...start, frame: '../index' })).isError)
  const board = await call('rebuild', start)
  assert.equal(board.rev, 1)
  assert.equal(board.url, app.base + '/?id=' + id)
  assert.equal(board.frame, 'index')
  const index = await readFrame(board.frame)
  assert(index.nodes.some((n) => n.type === 'button' && n.text === '已加入'))
  assert(index.nodes.some((n) => n.type === 'image' && n.asset))
  const part = { ...start, base: board.rev, frame: 'component', title: '按钮', element: button.id }
  const component = await call('rebuild', part)
  assert.equal(component.rev, 2)
  const { nodes } = await readFrame(part.frame)
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].type, 'button')
  assert.equal(nodes[0].fill, '#234c39')
  const detail = await call('compare', {
    captureId: first.captureId,
    element: button.id,
    id,
    frame: part.frame,
    rev: component.rev,
  })
  assert.equal(detail.width, 160)
  assert.equal(detail.height, 80)
  assert.equal(detail.tolerance, 0)

  const frame = 'colors'
  const colors = { id, captureId, frame, title: '色块' }
  assert((await raw('rebuild', { ...colors, base: board.rev })).isError)
  const { rev } = await call('rebuild', { ...colors, base: component.rev })
  assert.equal(rev, 3)
  const rect = (await readFrame(frame)).nodes.find((n) => n.type === 'rect' && n.fill === '#000000')
  assert(rect)
  const compare = { id, captureId, frame, rev, tolerance: 0 }
  assert((await raw('compare', { ...compare, captureId: './' + captureId })).isError)
  const original = await call('compare', compare)
  assert.equal(original.changed, 0)
  assert.equal(original.meanAbsDiff, 0)
  checkPng(await raw('compare', { ...compare, image: 'actual' }))

  // 第二屏只有白底和黑色矩形。改成白色后，变化像素数和误差都可以精确计算。
  const paint = (base, fill) => call('apply', { id, base, patch: [{ id: rect.id, values: { fill } }] })
  const edited = await paint(rev, '#ffffff')
  assert((await raw('compare', compare)).isError)
  const diff = await raw('compare', { ...compare, rev: edited.rev, image: 'diff' })
  checkPng(diff)
  const stats = JSON.parse(diff.content.find((item) => item.type === 'text').text)
  assert.equal(stats.changed, box.width * box.height)
  assert.equal(stats.ratio, stats.changed / (width * height))
  assert.equal(stats.meanAbsDiff, 255 * stats.ratio)
  assert.deepEqual(stats.bounds, box)
  const restored = await paint(edited.rev, rect.fill)
  const final = await call('compare', { ...compare, rev: restored.rev })
  assert.equal(final.changed, 0)
  assert.equal(final.ratio, 0)
  assert.equal(final.meanAbsDiff, 0)
  console.log('PASS MCP browser, inspection, saved captures, editable frames, exact pixel diff and repair')
} finally {
  site.close()
  await app.close()
}
