import { createServer } from 'node:http'
import { lstat, unlink } from 'node:fs/promises'
import { load, publicAddress, webAddress } from './scripts/capture-page.mjs'

// 唯一有网络的网页抓取进程，不挂载画库或账号库，也不执行网页脚本。
const socket = '/io/fetch.sock'
process.umask(0o007)
const stale = await lstat(socket).catch((e) => {
  if (e.code !== 'ENOENT') throw e
})
if (stale?.isSocket() && stale.uid === process.getuid()) await unlink(socket)
const userAgent =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36'
let running = 0
const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
  const finish = (status, data = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' })
    res.end(JSON.stringify(data))
  }
  if (req.method === 'GET' && req.url === '/health') return finish(200, { ok: true })
  if (req.method !== 'POST' || req.url !== '/fetch' || req.headers['content-type'] !== 'application/json')
    return finish(404)
  if (running >= 24) return finish(429)
  running++
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      if ((size += chunk.length) > 12288) return finish(413)
      chunks.push(chunk)
    }
    const input = JSON.parse(Buffer.concat(chunks).toString())
    const url = webAddress(input.url)
    if (!publicAddress(url)) return finish(403)
    const accept =
      typeof input.accept === 'string' && /^[ -~]{1,1024}$/.test(input.accept) ? input.accept : '*/*'
    const result = await load(
      url,
      null,
      {
        accept,
        'user-agent': userAgent,
        'accept-encoding': 'identity',
      },
      { count: 0, bytes: 0 },
    )
    if (!result || /^(audio|video)\//i.test(result.headers['content-type'] || '')) return finish(403)
    const headers = {}
    for (const key of ['content-type', 'access-control-allow-origin', 'content-security-policy'])
      if (typeof result.headers[key] === 'string') headers[key] = result.headers[key]
    return finish(200, { url: result.url.href, body: result.body.toString('base64'), headers })
  } catch {
    return finish(502)
  } finally {
    running--
  }
})
server.maxConnections = 48
server.setTimeout(27000)
server.listen(socket)
