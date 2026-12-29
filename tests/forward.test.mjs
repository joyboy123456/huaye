import test from 'node:test'
import { request } from 'node:http'
import assert from 'node:assert/strict'
import { environment } from './env.mjs'
test('external editor links keep MCP and the actual host check local', async t => {
  const app = await environment(undefined, ['--editor-origin=https://canvas.example.org'])
  t.after(app.close)
  const { call } = await app.connect()
  const sheet = await call('read', { id: 'weekend' })
  assert.equal(sheet.url, 'https://canvas.example.org/?id=weekend')
  assert.equal((await call('list', {})).boards[0].url, sheet.url)
  assert.equal((await app.post('selection', {}, 'https://canvas.example.org')).status, 403)
})

test('forwarded loopback editor uses the browser origin for both page loads and saves', async (t) => {
  const app = await environment()
  t.after(app.close)
  const send = (host, path, origin, json, extra = {}) =>
    new Promise((resolve, reject) => {
      const r = request(
        app.base + path,
        {
          method: json ? 'POST' : 'GET',
          headers: {
            host,
            ...(origin !== undefined ? { origin } : {}),
            ...(json ? { 'content-type': 'application/json', 'x-huaye': 'canvas' } : {}),
            ...extra,
          },
        },
        (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
        },
      )
      r.on('error', reject)
      r.end(json && JSON.stringify(json))
    })
  for (const host of ['localhost:13095', '127.0.0.1:13095', '[::1]:51865', 'localhost:41866']) {
    const page = await send(host, '/?id=weekend')
    assert.equal(page.status, 200)
    assert.match(page.text, /data-huaye-live/)
    assert.equal((await send(host, '/api/list', 'http://' + host)).status, 200)
  }
  const host = 'localhost:13095'
  const original = JSON.parse((await send(host, '/api/open?id=weekend')).text)
  const payload = { base: original.rev, doc: { ...original.doc, title: '转发测试' } }
  for (const origin of [
    undefined,
    'null',
    'https://example.org',
    'http://localhost:13959',
    'http://127.0.0.1:13095',
  ]) {
    assert.equal((await send(host, '/api/save', origin, payload)).status, 403)
  }
  for (const foreign of [
    'localhost.example:13095',
    '127.0.0.1.evil.test:1234',
    'other.net:13095',
    '127.0.0.1:0',
    'localhost:99999',
    'localhost:13095@example.org',
  ]) {
    assert.equal((await send(foreign, '/', undefined, undefined, { 'x-forwarded-host': host })).status, 403)
  }
  assert.equal(
    (await send(host, '/api/save', 'http://' + host, payload, { 'sec-fetch-site': 'cross-site' })).status,
    403,
  )
  assert.equal((await send(host, '/api/save', 'http://' + host, payload, { 'x-huaye': 'other' })).status, 403)
  const saved = await send(host, '/api/save', 'http://' + host, payload, { 'sec-fetch-site': 'same-origin' })
  assert.equal(saved.status, 200)
  const { call } = await app.connect()
  assert.equal((await call('read', { id: 'weekend' })).title, '转发测试')
})
