import test from 'node:test'
import assert from 'node:assert/strict'
import { environment } from './env.mjs'

test('share links expose sanitized read-only preview, support latest/pinned revisions, rotation and disable', async (t) => {
  const app = await environment()
  t.after(app.close)
  const { call } = await app.connect()
  await call('create', {
    id: 'demo',
    title: '分享测试原型',
    brief: '对外展示的说明',
    checks: ['内部验收项不应泄露'],
    frames: [
      {
        id: 'index',
        title: '首页',
        width: 390,
        height: 844,
        nodes: [{ id: 'btn', type: 'button', x: 20, y: 40, text: 'V1按钮' }],
      },
    ],
  })

  // Add an internal comment via canvas save
  const opened = await (await fetch(app.base + '/api/open?id=demo')).json()
  opened.doc.comments.push({
    id: 'c1',
    frame: 'index',
    x: 10,
    y: 10,
    text: '内部批注不应泄露',
    done: false,
  })
  assert.equal((await app.post('save', { base: opened.rev, doc: opened.doc })).status, 200)

  // Initially disabled
  const initial = await (await fetch(app.base + '/api/share-config?id=demo')).json()
  assert.equal(initial.enabled, false)
  assert.equal(initial.token, null)

  // Enable latest share
  const created = await (await app.post('share-config', { id: 'demo', enabled: true })).json()
  assert.equal(created.enabled, true)
  assert.match(created.token, /^[A-Za-z0-9_-]{12,64}$/)
  assert.equal(created.rev, null)

  // Share page serves HTML with data-huaye-share
  const htmlRes = await fetch(app.base + '/s/' + created.token)
  assert.equal(htmlRes.status, 200)
  const html = await htmlRes.text()
  assert(html.includes('data-huaye-share="' + created.token + '"'))

  // Share API returns sanitized doc without comments or checks
  const shared1 = await (await fetch(app.base + '/api/share/' + created.token)).json()
  assert.equal(shared1.rev, 2)
  assert.equal(shared1.pinned, false)
  assert.equal(shared1.doc.title, '分享测试原型')
  assert.equal(shared1.doc.brief, '对外展示的说明')
  assert.deepEqual(shared1.doc.comments, [])
  assert.deepEqual(shared1.doc.checks, [])
  assert.equal(shared1.doc.frames[0].nodes[0].text, 'V1按钮')

  // Update board to rev 3 -> latest share reflects V3
  await call('apply', { id: 'demo', base: 2, patch: [{ id: 'btn', values: { text: 'V3按钮' } }] })
  const sharedLatest = await (await fetch(app.base + '/api/share/' + created.token)).json()
  assert.equal(sharedLatest.rev, 3)
  assert.equal(sharedLatest.doc.frames[0].nodes[0].text, 'V3按钮')

  // Pin to rev 2 -> share stays on V2 even after rev 4 edit
  const pinned = await (await app.post('share-config', { id: 'demo', enabled: true, rev: 2 })).json()
  assert.equal(pinned.rev, 2)
  assert.equal(pinned.token, created.token)
  await call('apply', { id: 'demo', base: 3, patch: [{ id: 'btn', values: { text: 'V4按钮' } }] })
  const sharedPinned = await (await fetch(app.base + '/api/share/' + created.token)).json()
  assert.equal(sharedPinned.rev, 2)
  assert.equal(sharedPinned.pinned, true)
  assert.equal(sharedPinned.doc.frames[0].nodes[0].text, 'V1按钮')

  // Rotate token -> old token returns 404, new token works
  const rotated = await (await app.post('share-config', { id: 'demo', enabled: true, rotate: true })).json()
  assert.notEqual(rotated.token, created.token)
  assert.equal((await fetch(app.base + '/api/share/' + created.token)).status, 404)
  assert.equal((await fetch(app.base + '/api/share/' + rotated.token)).status, 200)

  // Disable share -> returns 404
  const disabled = await (await app.post('share-config', { id: 'demo', enabled: false })).json()
  assert.equal(disabled.enabled, false)
  assert.equal((await fetch(app.base + '/api/share/' + rotated.token)).status, 404)

  // Foreign origin rejected for share-config writes
  assert.equal((await app.post('share-config', { id: 'demo', enabled: true }, 'https://evil.example')).status, 403)
})
