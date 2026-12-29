import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { environment } from './env.mjs'
import { unzipSync, strFromU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const b = await chromium.launch({ executablePath: process.argv[2] || undefined })
const app = await environment()
const context = await b.newContext({
  viewport: { width: 1440, height: 910 },
  permissions: ['clipboard-read', 'clipboard-write'],
})
const p = await context.newPage()
const issues = []
p.on('pageerror', (e) => {
  issues.push(e.message)
  console.log(e.message)
})
p.setDefaultTimeout(4500)
const q = (x) => p.locator(x)
const el = (id) => q('[data-element="' + id + '"]').first()
const tool = async (key) => {
  if (!['frame', 'select', 'note', 'hand'].includes(key)) await q('[data-tool="draw"]').click()
  await q('[data-tool="' + key + '"]').click()
}
const drag = async (x, y, dx, dy) => {
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + dx, y + dy, { steps: 10 })
  await p.mouse.up()
  await p.waitForTimeout(55)
}
const read = () => p.evaluate(() => JSON.parse(localStorage.getItem('hy-v2:' + location.hash.slice(1))).doc)
const btn = (name) => p.getByRole('button', { name, exact: true }).first()
const saveFile = async (role) => {
  await q('[title="导出与交付"]').click()
  const request = p.waitForEvent('download')
  await p.getByText(role, { exact: false }).first().click()
  return readFileSync(await (await request).path())
}
try {
  await p.goto(pathToFileURL(resolve('huaye.html')).href)
  await q('[data-frame=index]').waitFor()
  assert.equal(await q('html').getAttribute('data-theme'), 'dark')
  assert.equal(await q('.panel:visible').count(), 0)
  const dock = await q('[role="toolbar"]').boundingBox()
  assert(Math.abs(dock.x + dock.width / 2 - 720) < 2)
  await q('[title="画布文件"]').click()
  await btn('使用浅色外观').click()
  await p.keyboard.press('Escape')
  await p.reload()
  await q('[data-frame=index]').waitFor()
  assert.equal(await q('html').getAttribute('data-theme'), 'light')
  await q('[title="画布文件"]').click()
  await btn('使用深色外观').click()
  await p.keyboard.press('Escape')
  const png = await saveFile('当前画框 ·')
  assert(png.length > 24000)
  await q('[title="预览交互"]').click()
  await q('.preview [data-element=hero]').click()
  await q('.preview [data-element=plan]').click()
  await p.getByText('已加入周末行程').waitFor()
  await q('.preview [data-element=return]').click()
  await q('.preview [data-element=hero]').waitFor()
  await q('[title="退出预览"]').click()
  await q('[title="新建空白画布"]').click()
  await p.getByLabel('画布名称').fill('验收设计')
  await btn('开始画图').click()
  await p.getByText('从一张画框开始').waitFor()
  await tool('frame')
  await drag(326, 179, 420, 480)
  await q('[data-frame=index]').waitFor()
  let d = await read()
  assert.equal(d.frames[0].width, 420)
  assert.equal(d.frames[0].height, 480)
  await tool('rect')
  await drag(350, 220, 190, 78)
  await tool('text')
  await p.mouse.click(387, 242)
  await q('[data-inline]').fill('欢迎使用')
  await q('[data-inline]').press('Enter')
  await tool('path')
  await drag(390, 365, 147, 38)
  await tool('select')
  await tool('button')
  await drag(394, 482, 240, 57)
  const write = (name, text) =>
    p
      .getByLabel(name, { exact: true })
      .fill(text)
      .then(() => p.getByLabel(name, { exact: true }).press('Tab'))
  await q('[aria-label=属性面板]').click()
  await write('文字内容', '下一步')
  await write('填充色值', '#0F766E')
  d = await read()
  assert.deepEqual(
    d.frames[0].nodes.map((n) => n.type),
    ['rect', 'text', 'path', 'button'],
  )
  let button = d.frames[0].nodes.at(-1)
  assert.equal(button.text, '下一步')
  assert.equal(button.fill, '#0F766E')
  const handle = await q('.objectHandle.edge-se').boundingBox()
  await drag(handle.x + 4, handle.y + 4, 24, 11)
  assert.equal((await read()).frames[0].nodes.at(-1).width, 264)
  await q('[title="撤销"]').click()
  assert.equal((await read()).frames[0].nodes.at(-1).width, 240)
  await q('[title="重做"]').click()
  assert.equal((await read()).frames[0].nodes.at(-1).width, 264)
  await el(button.id).dblclick()
  await q('[data-inline]').fill('进入详情')
  await q('[data-inline]').press('Enter')
  assert.equal((await read()).frames[0].nodes.at(-1).text, '进入详情')
  console.log(
    'PASS sample preview, PNG, blank frame, draw rectangle/text/path/button, direct edit, color, resizing, undo/redo',
  )
  await tool('frame')
  await q('[data-vetd-bottom-panel] [role=tabpanel] button').first().click()
  await q('[title="适应画布 · 0"]').click()
  d = await read()
  const second = d.frames[1].id
  await el(button.id).click()
  await q('[title="在画布上选择目标"]').click()
  await q('[data-target="' + second + '"]').click()
  assert.equal((await read()).frames[0].nodes.at(-1).action.target, second)
  await p.keyboard.press('Control+c')
  await q('[aria-label=图层面板]').click()
  await q('[data-page="' + second + '"]').click()
  await p.keyboard.press('Control+v')
  assert.equal((await read()).frames[1].nodes.length, 1)
  await q('[aria-label=点击交互]').selectOption('back')
  const back = (await read()).frames[1].nodes[0].id
  await q('[title="预览交互"]').click()
  await q('.preview [data-element="' + button.id + '"]').click()
  await q('.preview [data-element="' + back + '"]').click()
  await q('.preview [data-element="' + button.id + '"]').waitFor()
  await q('[title="退出预览"]').click()
  const zip = await saveFile('Vetta 设计目录')
  const contents = unzipSync(zip)
  const json = JSON.parse(strFromU8(Object.entries(contents).find(([k]) => k.endsWith('/huaye.json'))[1]))
  assert.equal(json.frames.length, 2)
  assert(Object.keys(contents).some((k) => k.endsWith('/frames/index.tsx')))
  await q('input[accept=".zip,.json"]').setInputFiles({
    name: 'copy.vetd.zip',
    mimeType: 'application/zip',
    buffer: zip,
  })
  await p.waitForFunction((id) => location.hash.slice(1) !== id, json.id)
  assert.equal((await read()).frames[1].nodes[0].action.type, 'back')
  console.log(
    'PASS connect, copy/paste across pages, preview navigation and return, edit after .vetd round trip',
  )
  const { call, raw } = await app.connect()
  await p.goto(app.base + '/?id=weekend')
  await q('[data-frame=index]').waitFor()
  const other = await app.connect()
  const targetCursor = q('[data-agent-target=hero]')
  await call('read', { id: 'weekend', view: 'node', target: 'hero' })
  await other.call('read', { id: 'weekend', view: 'node', target: 'plan' })
  await targetCursor.locator('svg').waitFor()
  await q('[data-agent-target=plan] svg').waitFor()
  const colors = await q('.agentCursor').evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).color))
  assert.equal(new Set(colors).size, 2)
  assert.equal(await q('[data-surface] .agentCursor').count(), 0)
  const checkCursor = async () => {
    const hero = await el('hero').boundingBox()
    const arrow = await targetCursor.locator('svg').boundingBox()
    assert(Math.abs(arrow.x - hero.x - hero.width / 2) < 1)
    assert(Math.abs(arrow.y - hero.y - hero.height / 2) < 1)
    assert(Math.abs(arrow.width - 27) < 1)
    assert(await targetCursor.locator('span').evaluate((label) => {
      const r = label.getBoundingClientRect()
      return document.elementFromPoint(r.x + 4, r.y + 4)?.closest('[data-element]')?.getAttribute('data-element') === 'hero'
    }))
  }
  await checkCursor()
  await q('[data-tool=zoom-out]').click()
  await checkCursor()
  await q('[data-tool=zoom-value]').click()
  await other.call('read', { id: 'weekend', view: 'node', target: 'hero' })
  await p.waitForFunction(() => document.querySelectorAll('[data-agent-target=hero]').length === 2)
  const tags = q('[data-agent-target=hero] span')
  await p.waitForFunction(() => {
    const [a, b] = [...document.querySelectorAll('[data-agent-target=hero] span')].map((el) => el.getBoundingClientRect())
    return a && b && b.right < a.left && Math.abs(a.top - b.top) < 1
  })
  assert.notEqual(await tags.first().textContent(), await tags.last().textContent())
  console.log('PASS live agent arrows, zoom, pointer pass-through and same-node labels')
  await tool('note')
  const target = await el('title').boundingBox()
  await p.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
  await q('[name=text]').fill('修改出发地')
  await btn('保存批注').click()
  await q('[title="隐藏备注"]').click()
  assert.equal(await q('.noteDot').count(), 0)
  await q('[title="显示备注"]').click()
  assert.equal(await q('.noteDot').count(), 1)
  await q('.status').getByText('V2').waitFor()
  let latest = await call('read', { id: 'weekend' })
  assert.equal(latest.notes[0].node, 'title')
  await call('focus', { id: 'weekend', frame: 'index', nodes: ['title'] })
  await q('[data-element=title].active').first().waitFor()
  await call('apply', {
    id: 'weekend',
    base: latest.rev,
    patch: [{ id: 'title', values: { text: '海岛假期' } }],
    resolveNotes: [latest.notes[0].id],
  })
  await el('title').getByText('海岛假期').waitFor()
  latest = await call('read', { id: 'weekend' })
  assert.equal(latest.notes.length, 0)
  const snap = await raw('snapshot', { id: 'weekend', rev: latest.rev, frame: 'index' })
  assert(!snap.isError, snap.content[0].text)
  assert(snap.content[0].data.length > 32000)
  await q('[title="导出与交付"]').click()
  await p.getByText('复制 V3 确认语').click()
  await p.getByText('已复制，可以粘贴到对话中').waitFor()
  const userReply = await p.evaluate(() => navigator.clipboard.readText())
  const gate = { id: 'weekend', rev: latest.rev, digest: latest.digest }
  assert((await raw('handoff', gate)).isError)
  const result = await call('handoff', { ...gate, userReply })
  assert(result.approved)
  await q('.status').getByText('已确认', { exact: false }).waitFor()
  await call('apply', { id: 'weekend', base: 3, patch: [{ id: 'title', values: { text: '下一版' } }] })
  assert((await raw('handoff', { ...gate, userReply })).isError)
  await el('title').getByText('下一版').waitFor()
  await p.setViewportSize({ width: 390, height: 810 })
  await p.emulateMedia({ colorScheme: 'dark' })
  await p.reload()
  await q('[data-frame=detail]').waitFor()
  await q('[aria-label=属性面板]').click()
  await q('.right').waitFor()
  await q('.shadeMobile').click({ position: { x: 12, y: 200 } })
  await q('[title="预览交互"]').click()
  await q('.preview [data-element=hero]').click()
  await q('.preview [data-element=plan]').waitFor()
  assert.deepEqual(issues, [])
  console.log('PASS live comments, focus, snapshot, chat handoff, stale denial, narrow dark layout')
} catch (e) {
  await p.screenshot({ path: 'browser-failure.png' })
  console.log(p.url(), (await p.locator('body').innerText()).slice(-470))
  throw e
} finally {
  await b.close()
  await app.close()
}
