import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
const { outputFiles } = await build({
  stdin: {
    contents: `
    export * from './client/tablet/commands'
    export * from './client/tablet/viewport'
    export * from './client/tablet/coffee'
    export * from './shared/document'`,
    resolveDir: process.cwd(),
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
  minify: true,
})
const { coffee, check, parseAnswer, localCommand, context, fit, visible, zoom } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const selected = { kind: 'dom', ids: ['batchCount'], frameId: 'dashboard' }

test('tablet commands create a separate validated draft, including working navigation', () => {
  const d = check(coffee())
  const count = (d) => d.frames[0].nodes.find((n) => n.id === 'batchCount').text
  const result = localCommand(d, selected, '把文字改为「32」')
  assert.equal(count(result.proposal.doc), '32')
  assert.equal(count(d), '24')
  const theme = localCommand(d, null, '把强调色改成蓝色').proposal.doc.frames[0].nodes
  assert.equal(theme.find((n) => n.id === 'progress').color, '#306BEB')
  assert.equal(theme.find((n) => n.id === 'roasting').fill, '#306BEB')
  const response = {
    reply: '预览',
    frames: [{ id: 'detail', title: '详情', width: 390, height: 847 }],
    insert: [
      {
        frame: 'detail',
        nodes: [{ id: 'back', type: 'button', x: 10, y: 10, text: '返回', action: { type: 'back' } }],
      },
    ],
    patch: [{ id: 'today', values: { action: { type: 'goto', target: 'detail' } } }],
  }
  const { proposal } = parseAnswer(d, '```json\n' + JSON.stringify(response) + '\n```')
  assert.equal(proposal.doc.frames[1].nodes[0].action.type, 'back')
  assert.equal(proposal.doc.frames[1].x, 462)
  assert.equal(d.frames.length, 1)
  assert.equal(parseAnswer(d, '你好').reply, '你好')
})

test('reject malformed, locked, structural and dangling edits atomically', () => {
  const d = check(coffee())
  d.frames[0].nodes[0].locked = true
  const original = JSON.stringify(d)
  const patch = (values, id = 'today') => ({ patch: [{ id, values }] })
  for (const edit of [
    patch({ id: 'oops' }),
    patch({ nodes: [] }, 'dashboard'),
    patch({ text: 'test' }, 'time'),
    patch({ locked: false }, 'time'),
    patch({ fill: 'url(file://test)' }),
    patch({ action: { type: 'goto', target: 'missing' } }),
    patch({ width: -42 }),
    { remove: ['dashboard'] },
    { remove: ['time'] },
    { frames: [{ id: 'today', title: '重复', width: 300, height: 600 }] },
    {
      insert: [
        { frame: 'dashboard', nodes: [{ id: 'image1', type: 'image', x: 1, y: 1, asset: 'notFound' }] },
      ],
    },
    {
      patch: [
        { id: 'today', values: { fill: '#123456' } },
        { id: 'invalid', values: { x: 1 } },
      ],
    },
    { reply: '', script: 'alert(1)' },
  ])
    assert.throws(() => parseAnswer(d, JSON.stringify(edit)))
  assert.throws(() => parseAnswer(d, '{'))
  assert.equal(JSON.stringify(d), original)
})

test('LLM context prioritizes selection without raw image, notes or path data', () => {
  const doc = coffee()
  doc.assets.photo = 'data:image/png;base64,AAAA'
  doc.comments.push({ text: 'private-note' })
  doc.frames[0].nodes.unshift(
    ...Array.from({ length: 550 }, (_, i) => ({ id: 'n' + i, type: 'text', text: 'x'.repeat(500) })),
  )
  const msg = context(doc, selected, Array(20).fill({ role: 'user', content: 'chat' }), '修改')
  assert.equal(msg.length, 10)
  const body = msg.at(-1).content
  assert.match(body, /"id":"batchCount"/)
  assert.doesNotMatch(body, /data:image|private-note|"path":\[/)
  assert.ok(body.length < 28000)
})

test('pinch keeps the world point below the fingers and offscreen screens are culled', () => {
  const frames = Array.from({ length: 70 }, (_, i) => ({
    id: 'f' + i,
    x: i * 500,
    y: -710,
    width: 390,
    height: 847,
    nodes: Array(300),
  }))
  const v = fit(frames, 1280, 720)
  assert.equal(visible(frames, v, 1280, 720).length, 70)
  assert.ok(visible(frames, v, 1280, 720).every((f) => f.reduced))
  const near = fit([frames[30]], 960, 720)
  assert.ok(visible(frames, near, 960, 720).length <= 6)
  const a = { x: 90, y: 290 },
    b = { x: 140, y: 380 }
  const next = zoom(near, a, b, 1.4)
  for (const axis of ['x', 'y'])
    assert.ok(Math.abs((b[axis] - next[axis]) / next.k - (a[axis] - near[axis]) / near.k) < 1e-8)
  assert.equal(zoom(near, a, b, 100).k, 6)
})
