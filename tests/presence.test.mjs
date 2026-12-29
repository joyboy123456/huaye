import test from 'node:test'
import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { environment } from './env.mjs'

test('same-name MCP clients have distinct live cursors and replay recent work', { timeout: 15000 }, async (t) => {
  const app = await environment()
  let input
  t.after(async () => {
    input?.destroy()
    await app.close()
  })
  const a = await app.connect()
  const b = await app.connect()
  const id = 'presence'
  const button = { id: 'go', type: 'button', x: 12, y: 30 }
  await a.call('create', {
    id,
    title: '协作画布',
    frames: [
      { id: 'home', title: '首页', width: 360, height: 640, nodes: [button] },
      { id: 'done', title: '完成', width: 360, height: 640 },
    ],
  })

  const response = await fetch(app.base + '/api/events?id=' + id)
  assert.equal(response.status, 200)
  input = Readable.fromWeb(response.body)
  const lines = createInterface({ input })[Symbol.asyncIterator]()
  async function cursor(target, rev) {
    for (;;) {
      const { value, done } = await lines.next()
      assert(!done, '画布事件流提前结束')
      if (!value.startsWith('data:')) continue
      const event = JSON.parse(value.slice(5))
      if (event.type !== 'cursor') continue
      assert.equal(event.target, target)
      assert.equal(event.rev, rev)
      assert.equal(typeof event.key, 'string')
      assert(event.key.length > 0)
      return event
    }
  }

  const first = await cursor('done', 1)
  await b.call('read', { id, view: 'node', target: 'go' })
  const second = await cursor('go', 1)
  assert.notEqual(first.key, second.key)
  assert.notEqual(first.slot, second.slot)
  assert.match(first.label, /huaye-test/)
  assert.match(second.label, /huaye-test/)
  assert.notEqual(first.label, second.label)

  const selection = { kind: 'dom', frameId: 'home', ids: ['go'] }
  assert((await app.post('selection', { id, rev: 1, selection })).ok)
  await a.call('read', { id, view: 'selection' })
  assert.equal((await cursor('go', 1)).key, first.key)
  await b.call('apply', { id, base: 1, patch: [{ id: 'go', values: { x: 50 } }] })
  assert.equal((await cursor('go', 2)).key, second.key)

  // 用下一条成功事件检查顺序，无需等待或猜测失败调用的响应时间。
  assert((await a.raw('apply', { id, base: 1, patch: [{ id: 'go', values: { x: 80 } }] })).isError)
  await a.call('read', { id, rev: 1, view: 'node', target: 'go' })
  await a.call('read', { id, rev: 1, view: 'selection' })
  await b.call('apply', { id, base: 2, patch: [{ id: 'go', values: { x: 50 } }] })
  await a.call('read', { id, rev: 2, view: 'frame', target: 'home' })
  assert.equal((await cursor('home', 2)).key, first.key)

  const agent = '蓝莓'
  await a.call('apply', { id, base: 2, agent, insert: [{ frame: 'done', nodes: [{ ...button, id: 'back' }] }] })
  const named = await cursor('back', 3)
  assert.notEqual(named.key, first.key)
  assert.match(named.label, /蓝莓/)
  await a.call('focus', { id, frame: 'home', nodes: ['go'], agent })
  assert.equal((await cursor('go', 3)).key, named.key)
  assert.equal((await b.call('read', { id })).rev, 3)
})
