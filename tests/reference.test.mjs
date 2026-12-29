import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { environment } from './env.mjs'

const input = { action: 'open', url: 'https://example.org/', width: 1440, height: 900 }

test('URL capture requires explicit local opt-in and cannot run with an external editor', async (t) => {
  const app = await environment()
  t.after(app.close)
  assert.doesNotMatch(await (await fetch(app.base)).text(), /<html [^>]*data-huaye-reference/)
  assert.equal((await app.post('reference', input)).status, 403)
  await assert.rejects(environment(undefined, ['--reference', '--editor-origin=https://example.org']))
})

test('capture requires a direct editor request, a web URL and a bounded integer viewport', async (t) => {
  const app = await environment(undefined, ['--reference'])
  t.after(app.close)
  assert.match(await (await fetch(app.base)).text(), /<html [^>]*data-huaye-live data-huaye-reference/)
  const share = await (await fetch(app.base + '/s/abcdefghijklm')).text()
  assert.match(share, /<html [^>]*data-huaye-share=/)
  assert.doesNotMatch(share, /<html [^>]*data-huaye-reference/)

  const headers = { origin: app.base, 'content-type': 'application/json', 'x-huaye': 'canvas' }
  for (const extra of [{ 'x-forwarded-for': '127.0.0.1' }, { 'x-huaye': '' }, { origin: 'null' }]) {
    const response = await fetch(app.base + '/api/reference', {
      method: 'POST',
      headers: { ...headers, ...extra },
      body: JSON.stringify(input),
    })
    assert.equal(response.status, 403)
  }
  const host = '127.0.0.1:1'
  const status = await new Promise((resolve, reject) => {
    const req = request(
      app.base + '/api/reference',
      {
        method: 'POST',
        headers: { ...headers, host, origin: 'http://' + host },
      },
      (res) => {
        res.resume()
        resolve(res.statusCode)
      },
    )
    req.on('error', reject)
    req.end(JSON.stringify(input))
  })
  assert.equal(status, 403)

  for (const bad of [
    { url: 'file:///example' },
    { url: 'https://user:secret@example.org/' },
    { width: 99 },
    { height: 79 },
    { width: 100.5 },
    { height: '300' },
    { width: 3841 },
    { height: 3841 },
    { width: 3840, height: 2162 },
    { out: './outside' },
  ]) {
    const response = await app.post('reference', { ...input, ...bad })
    assert.equal(response.status, 409)
    assert.match((await response.json()).error, /网页地址|视口/)
  }

  for (const body of [
    { action: 'capture', session: '00000000-0000-4000-8000-000000000000', dir: '../outside' },
    { action: 'capture', session: '00000000-0000-4000-8000-000000000000' },
    { action: 'scroll', delta: 100 },
    { action: 'open', session: 'invalid' },
    { action: 'evaluate', code: '1' },
  ]) {
    assert.equal((await app.post('reference', body)).status, 409)
  }
})
