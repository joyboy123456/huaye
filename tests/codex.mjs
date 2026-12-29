import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const integrated = process.argv[2] === '--plugin'
const endpoint = process.argv[2] || 'http://127.0.0.1:41866/mcp'
if (!integrated) {
  const url = new URL(endpoint)
  assert(url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname),
    '写入验收仅限一次性本机测试服务')
}
const c = spawn(
  'codex',
  ['app-server', '--stdio', ...(integrated ? [] : ['-c', 'mcp_servers.huaye.url=' + JSON.stringify(endpoint)])],
  { stdio: ['pipe', 'pipe', 'pipe'], timeout: 80000 },
)
let seq = 0
const jobs = new Map()
const send = (x) => c.stdin.write(JSON.stringify(x) + '\n')
const call = (method, params) =>
  new Promise((ok, fail) => {
    const id = ++seq
    jobs.set(id, { ok, fail })
    send({ method, params, id })
  })
const reader = createInterface({ input: c.stdout })
let errs = ''
c.stderr.on('data', (x) => (errs = (errs + x).slice(-1000)))
reader.on('line', (line) => {
  const item = JSON.parse(line)
  const job = jobs.get(item.id)
  if (!job) return
  jobs.delete(item.id)
  if (item.error) job.fail(Error(item.error.message))
  else job.ok(item.result)
})
c.on('exit', () => {
  for (const job of jobs.values()) job.fail(Error('App Server exited ' + errs))
})
try {
  await call('initialize', {
    clientInfo: { name: 'huaye_probe', version: '0.1.0' },
    capabilities: { experimentalApi: true },
  })
  send({ method: 'initialized', params: {} })
  const { plugin } = await call('plugin/read', {
    marketplacePath: resolve('.agents/plugins/marketplace.json'),
    pluginName: 'huaye',
  })
  console.log(
    plugin.summary.name,
    plugin.skills.map((s) => s.name),
    plugin.mcpServers,
  )
  assert.deepEqual(plugin.skills.map((s) => s.name.split(':').at(-1)).sort(), ['canvas-design', 'web-rebuild'])
  assert.deepEqual(plugin.mcpServers, ['huaye-canvas'])
  const { thread } = await call('thread/start', {
    ephemeral: true,
    cwd: process.cwd(),
    sandbox: 'read-only',
  })
  const params = { threadId: thread.id, ...(integrated ? {} : { serverName: 'huaye' }) }
  const { data } = await call('mcpServerStatus/list', params)
  const current = data.find((s) => s.name === (integrated ? 'huaye-canvas' : 'huaye') && s.tools?.canvas_read)
  assert(current, 'MCP tools unavailable: ' + JSON.stringify(data.map((x) => x.name)))
  console.log('Codex MCP', current.name, Object.keys(current.tools))
  const tool = async (name, args) => {
    const res = await call('mcpServer/tool/call', {
      threadId: thread.id,
      server: current.name,
      tool: name,
      arguments: args,
    })
    assert(!res.isError, res.content[0].text)
    return JSON.parse(res.content[0].text)
  }
  const preview = async (id, rev, frame) => {
    const res = await call('mcpServer/tool/call', {
      threadId: thread.id,
      server: current.name,
      tool: 'canvas_snapshot',
      arguments: { id, rev, frame },
    })
    assert(!res.isError, res.content[0].text)
    assert.equal(res.content[0].mimeType, 'image/png')
    return Buffer.from(res.content[0].data, 'base64')
  }
  // 已安装的插件可能连接真实画库，仅检查工具发现，不写测试画稿。
  if (integrated) assert.equal(Object.keys(current.tools).length, 11)
  else await exercise(tool, preview)
} finally {
  reader.close()
  c.stdin.end()
}

import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
async function exercise(tool, capture) {
  const id = 'visit-' + Date.now()
  const out = process.argv[4]
  const initial = await tool('canvas_create', {
    id,
    title: '周日看展',
    brief: '选展览，确认预约。只做交互原型。',
    checks: ['查看预约信息', '可以返回修改'],
  })
  const browser = await chromium.launch({ executablePath: process.argv[3] || undefined })
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 890 },
    deviceScaleFactor: 1,
    permissions: ['clipboard-read', 'clipboard-write'],
    ...(out ? { recordVideo: { dir: out, size: { width: 1440, height: 890 } } } : {}),
  })
  const p = await ctx.newPage()
  const errs = []
  p.on('pageerror', (e) => {
    console.error(e.message)
    errs.push(e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 110))
  })
  p.setDefaultTimeout(5000)
  const delay = (ms) => (out ? p.waitForTimeout(ms) : p.waitForTimeout(140))
  const node = (type, id, x, y, width, height, extra) => ({ id, type, x, y, width, height, ...extra })
  const text = (id, value, x, y, width, height, size, weight, color = '#222332') =>
    node('text', id, x, y, width, height, { text: value, size, color, weight })
  const card = (id, title) => ({ id, title, width: 390, height: 730, fill: '#FFFEFA', radius: 26 })
  try {
    await p.goto(initial.url)
    await p.locator('.empty').waitFor()
    await delay(450)
    const latest = await tool('canvas_apply', {
      id,
      base: initial.rev,
      frames: [card('index', '展览首页'), card('confirm', '预约确认')],
    })
    await p.locator('[data-frame="confirm"]').waitFor()
    await delay(600)
    const v3 = await tool('canvas_apply', {
      id,
      base: latest.rev,
      insert: [
        {
          frame: 'index',
          nodes: [
            text('brand', 'Artwalk / 07', 24, 31, 240, 38, 24, 800),
            node('icon', 'mark', 338, 37, 22, 22, { icon: 'bookmark', color: '#24253A' }),
            node('image', 'cover', 24, 91, 342, 290, { picture: 'sun', radius: 16 }),
            text('kicker', 'EXHIBITION   /   当代艺术', 24, 402, 334, 24, 13, 650, '#6553BA'),
            text('name', '无声的日落', 24, 435, 345, 52, 34, 750),
            text('time', '杭州 · 湖畔艺术馆    10:00 – 17:00', 24, 493, 344, 32, 15, 500, '#62606C'),
            text(
              'note',
              '一场关于光、海面与记忆的插画展。\n选择喜欢的时间，来赴一场约会。',
              24,
              539,
              335,
              66,
              15,
              400,
              '#56505E',
            ),
            node('button', 'booking', 24, 640, 342, 54, {
              text: '预约',
              fill: '#473C91',
              radius: 15,
              action: { type: 'goto', target: 'confirm' },
            }),
          ],
        },
      ],
    })
    await p.locator('[data-element=booking]').waitFor()
    await delay(1200)
    const v4 = await tool('canvas_apply', {
      id,
      base: v3.rev,
      insert: [
        {
          frame: 'confirm',
          nodes: [
            node('icon', 'back', 22, 34, 24, 24, { icon: 'back', color: '#222634', action: { type: 'back' } }),
            text('header', '确认预约', 26, 89, 330, 52, 31, 750),
            node('image', 'thumb', 25, 163, 93, 94, { picture: 'sun', radius: 13 }),
            text('showname', '无声的日落', 136, 170, 215, 31, 22, 650),
            text('addr', '湖畔艺术馆 · 一层', 136, 213, 205, 25, 14, 450, '#777481'),
            node('line', 'divider', 25, 286, 340, 1, { fill: '#DDDDE8' }),
            text('pick', '参观时间', 24, 308, 300, 34, 16, 600),
            node('select', 'day', 24, 353, 342, 48, { text: '周六 10:00 – 12:00|周日 14:00 – 16:00' }),
            text('who', '预约姓名', 24, 426, 300, 34, 16, 600),
            node('input', 'person', 24, 470, 342, 49, { text: '填写姓名' }),
            node('checkbox', 'ok', 24, 542, 335, 35, {
              text: '我已阅读参观须知',
              active: true,
              fill: '#53449B',
            }),
            node('button', 'submit', 24, 640, 342, 54, {
              text: '确认预约',
              fill: '#473C91',
              radius: 15,
              action: { type: 'toast', message: '预约成功' },
            }),
          ],
        },
      ],
    })
    await p.locator('[data-element=submit]').waitFor()
    await delay(900)
    const el = p.locator('[data-element=booking]')
    const box = await el.boundingBox()
    await p.mouse.move(box.x + 70, box.y + 28)
    await p.mouse.down()
    await p.mouse.move(box.x + 70, box.y + 7, { steps: 18 })
    await p.mouse.up()
    await p.locator('.status').getByText('V5').waitFor()
    await delay(600)
    const picked = await tool('canvas_read', { id, view: 'selection' })
    const item = JSON.parse(picked.value)[0]
    console.log('User selection read by Codex:', item)
    assert.equal(item.id, 'booking')
    assert.notEqual(item.y, 640)
    const v6 = await tool('canvas_apply', {
      id,
      base: picked.rev,
      patch: [{ id: item.id, values: { text: '预约看展', fill: '#EB6041' } }],
    })
    await p.locator('[data-element=booking]').getByText('预约看展').waitFor()
    const updated = JSON.parse((await tool('canvas_read', { id, view: 'node', target: 'booking' })).value)
    assert.equal(updated.y, item.y)
    assert.equal(updated.text, '预约看展')
    const bytes = await capture(id, v6.rev, 'index')
    assert(bytes.length > 22000, 'Empty PNG capture')
    if (out) writeFileSync(resolve(out, 'codex-drew.png'), bytes)
    await delay(850)
    await p.locator('[title="预览交互"]').click()
    await p.locator('.preview [data-element=booking]').click()
    await p.locator('.preview input').fill('小林')
    await p.locator('.preview [data-element=submit]').click()
    await p.getByText('预约成功').waitFor()
    await delay(800)
    await p.locator('[title="退出预览"]').click()
    await delay(320)
    console.log(
      'PASS Codex created two editable frames, read browser drag, patched just text/color and captured PNG',
      bytes.length,
      'bytes. Interactive navigation and mock booking OK.',
    )
    assert.deepEqual(errs, [])
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(-360))
    if (out) await p.screenshot({ path: resolve(out, 'codex-error.png') })
    throw e
  } finally {
    await ctx.close()
    await browser.close()
  }
}
