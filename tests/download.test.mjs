import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { request } from 'node:http'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { portal } from '../gateway/portal.mjs'

test('安卓包可直接下载，插件和画库仍需登录', async (t) => {
  const downloadDir = mkdtempSync(join(tmpdir(), 'huaye-download-'))
  const app = portal({ port: 0, verifier: randomBytes(32), downloadDir })
  t.after(() => app.close())
  await once(app, 'listening')
  function get(path, method = 'GET', headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port: app.address().port, path, method,
        headers: { host: 'huaye.xmyin.com', 'x-forwarded-proto': 'https', ...headers },
      }, async (res) => {
        const chunks = []
        for await (const chunk of res) chunks.push(chunk)
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
      })
      req.on('error', reject)
      req.end()
    })
  }
  const url = '/download/huaye-tablet.apk'
  assert.ok((await get('/')).body.includes('href="' + url + '"'))
  assert.equal((await get(url)).status, 404)
  const bytes = randomBytes(256)
  writeFileSync(join(downloadDir, 'huaye-tablet.apk'), bytes)
  const file = await get(url, 'GET', { 'sec-fetch-site': 'cross-site' })
  assert.equal(file.status, 200)
  assert.deepEqual(file.body, bytes)
  assert.equal(file.headers['content-type'], 'application/vnd.android.package-archive')
  assert.equal(file.headers['content-disposition'], 'attachment; filename="huaye-tablet.apk"')
  const head = await get(url, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.headers['content-length'], String(bytes.length))
  assert.equal(head.body.length, 0)
  assert.equal((await get(url, 'POST')).status, 405)
  assert.equal((await get(url, 'GET', { 'x-forwarded-proto': 'http' })).status, 403)
  assert.equal((await get('/download/other.apk')).status, 404)
  for (const path of ['/download/huaye-desktop.zip', '/download/huaye-codex.zip', '/api/list']) {
    assert.equal((await get(path)).status, 401)
  }
})
