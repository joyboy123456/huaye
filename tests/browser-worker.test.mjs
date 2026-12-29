import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWorker } from '../scripts/browser-worker.mjs'
import { load, publicAddress, webAddress } from '../scripts/capture-page.mjs'

test('公网试图访问本机、私网、元数据和保留地址时，在连接前拒绝', async () => {
  for (const raw of [
    'file:///etc/hosts',
    'https://user:pass@example.org',
    'http://127.1',
    'http://0x7f000001',
    'http://localhost.',
    'http://example.localhost',
    'https://host.docker.internal/',
    'http://metadata',
    'http://169.254.169.254',
    'http://100.100.100.200/',
    'http://168.63.129.16',
    'https://10.0.0.1',
    'http://172.16.1.9',
    'http://192.168.0.1',
    'http://example.org:8080',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
    'http://[fd00:ec2::254]',
    'http://[fe80::1]',
    'http://[2001:db8::1]',
    'http://[2002:7f00:1::1]',
    'http://[64:ff9b::a00:1]',
    'http://[3fff::1]',
  ]) {
    const url = webAddress(raw)
    assert.equal(publicAddress(url), false, raw)
    assert.equal(await load(url, null, {}, { count: 0, bytes: 0 }), undefined)
  }
  for (const raw of ['https://example.org:443', 'http://1.1.1.1', 'https://[2606:4700:4700::1111]'])
    assert.equal(publicAddress(webAddress(raw)), true)
})

test(
  'Unix worker 校验请求、拒绝路径注入和覆盖其他服务',
  { skip: process.platform === 'win32' },
  async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'huaye-worker-'))
    const socketPath = join(home, 'browser.sock')
    const plain = join(home, 'existing')
    await writeFile(plain, 'untouched')
    await assert.rejects(startWorker(plain))
    assert.equal(await readFile(plain, 'utf8'), 'untouched')
    await assert.rejects(startWorker(socketPath, { chromiumSandbox: false }))
    await assert.rejects(startWorker(socketPath, { fetchSocket: '' }))
    const stop = await startWorker(socketPath)
    t.after(stop)
    await assert.rejects(startWorker(socketPath))
    const call = (path, data) =>
      new Promise((ok, fail) => {
        request(
          {
            socketPath,
            path,
            method: data ? 'POST' : 'GET',
            headers: { 'content-type': 'application/json' },
          },
          (res) => {
            res.resume()
            ok(res.statusCode)
          },
        )
          .on('error', fail)
          .end(JSON.stringify(data))
      })
    assert.equal(await call('/health'), 200)
    const open = { action: 'open', url: 'https://example.test', width: 200, height: 100 }
    for (const op of [
      { ...open, dir: '/tmp' },
      { ...open, isolated: false },
      { ...open, browser: '/bin/true' },
      { ...open, url: 'http://localhost' },
      { ...open, url: 'https://example.test:8080' },
      { ...open, width: 3840, height: 3840 },
      { ...open, url: 'x'.repeat(17_000) },
      { action: 'capture', session: '00000000-0000-4000-8000-000000000000', dir: '../unsafe' },
    ])
      assert.equal(await call('/browser', op), 409)
    assert.equal(await call('/render', { method: 'evaluate', code: '1' }), 409)
    assert.equal(await call('/browser'), 409)
    assert.equal(await call('/health'), 200)
  },
)
