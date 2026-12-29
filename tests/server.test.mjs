import test from 'node:test'
import assert from 'node:assert/strict'
import { environment } from './env.mjs'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
const id = 'sprint'
const template = {
  id,
  title: '测试画布',
  frames: [
    {
      id: 'index',
      title: '首页',
      width: 390,
      height: 780,
      nodes: [
        { type: 'button', id: 'main', x: 20, y: 62, text: '新建', action: { type: 'open', target: 'dialog' } },
        { type: 'text', id: 'tip', x: 10, y: 14, text: '标题' },
      ],
    },
    { id: 'dialog', title: '确认', width: 300, height: 150 },
  ],
}
test('two MCP clients draw, revise, protect manual changes, approve only the current design and read TSX', async (t) => {
  const app = await environment()
  t.after(app.close)
  const { call, raw, tools } = await app.connect()
  const b = await app.connect()
  assert.equal((await tools()).tools.length, 7)
  const first = await call('create', template)
  const before = await b.call('read', { id, view: 'node', target: 'main' })
  assert.equal(JSON.parse(before.value).height, 46)
  const both = await Promise.all([
    raw('apply', { id, base: 1, patch: [{ id: 'main', values: { x: 112 } }] }),
    b.raw('apply', { id, base: 1, patch: [{ id: 'main', values: { x: 131 } }] }),
  ])
  assert.equal(both.filter((r) => r.isError).length, 1)
  const node = JSON.parse((await call('read', { id, view: 'node', target: 'main' })).value)
  const third = await call('apply', { id, base: 2, patch: [{ id: 'main', values: { text: '建档' } }] })
  const edited = JSON.parse((await b.call('read', { id, view: 'node', target: 'main' })).value)
  assert.equal(edited.x, node.x)
  assert.equal(edited.text, '建档')
  const token = await (await app.post('phrase', { id, rev: 3 })).json()
  assert(!JSON.stringify(await b.call('read', { id })).includes(token.phrase.split('#')[1]))
  const gate = { id, rev: 3, digest: third.digest }
  for (const userReply of [undefined, '可以', token.phrase + ' 不要实现'])
    assert((await raw('handoff', { ...gate, userReply })).isError)
  const done = await b.call('handoff', { ...gate, userReply: token.phrase })
  assert(done.approved)
  assert(done.files.includes('frames/index.tsx'))
  assert((await call('handoff', { ...gate, file: 'frames/index.tsx' })).value.includes('InteractivePage'))
  assert((await raw('handoff', { ...gate, file: '../package.json' })).isError)
  const next = await call('apply', { id, base: 3, spec: { brief: '修改下一版' } })
  assert(!next.approved)
  assert((await raw('handoff', gate)).isError)
  assert((await raw('handoff', { id, rev: 4, digest: next.digest, userReply: token.phrase })).isError)
  assert((await b.call('read', { id, rev: 3 })).approved)
  assert.equal(first.rev, 1)
})
test('broken links, invalid input, external writes and screenshot without a live editor fail', async (t) => {
  const app = await environment()
  t.after(app.close)
  const { call, raw } = await app.connect()
  await call('create', template)
  for (const args of [
    { patch: [{ id: 'main', values: { action: { type: 'goto', target: 'missing' } } }] },
    { insert: [{ frame: 'index', nodes: [{ id: 'main', type: 'rect', x: 0, y: 0 }] }] },
    { patch: [{ id: 'main', values: { width: -1 } }] },
    { patch: [{ id: 'main', values: { type: 'icon' } }] },
  ]) {
    assert((await raw('apply', { id, base: 1, ...args })).isError)
  }
  assert.equal((await call('read', { id })).rev, 1)
  assert((await raw('snapshot', { id, frame: 'index', rev: 1 })).isError)
  for (const origin of ['null', 'https://example.org']) {
    assert.equal((await app.post('phrase', { id, rev: 1 }, origin)).status, 403)
    assert.equal((await app.post('save', {}, origin)).status, 403)
  }
  assert.equal((await fetch(app.base + '/api/phrase')).status, 404)
  await call('apply', { id, base: 1, remove: ['dialog'] })
  assert.equal(JSON.parse((await call('read', { id, view: 'node', target: 'main' })).value).action, undefined)
})
test('restart keeps the drawing and historical versions', async () => {
  const home = mkdtempSync(join(tmpdir(), 'huaye-reopen-'))
  const first = await environment(home)
  try {
    const { call } = await first.connect()
    await call('create', template)
    await call('apply', { id, base: 1, patch: [{ id: 'tip', values: { text: '重启' } }] })
  } finally {
    await first.close()
  }
  const next = await environment(home)
  try {
    const { call } = await next.connect()
    assert.equal(JSON.parse((await call('read', { id, view: 'node', target: 'tip' })).value).text, '重启')
    assert.equal(
      JSON.parse((await call('read', { id, rev: 1, view: 'node', target: 'tip' })).value).text,
      '标题',
    )
  } finally {
    await next.close()
  }
})
