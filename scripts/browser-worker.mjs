import { randomUUID } from 'node:crypto'
import { lstat, unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  command,
  idleMillis,
  readJson,
  rendering,
  renderBytes,
  replyBytes,
} from '../server/reference-protocol.mjs'
import { createSession } from './browser-session.mjs'
import { render } from './capture-page.mjs'

class BrowserError extends Error {}

// 仅处理专用 socket 目录中本进程所属 UID 留下的失效套接字，绝不覆盖普通文件或活跃服务。
async function clearStaleSocket(path) {
  const file = await lstat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!file) return
  if (!file.isSocket() || file.uid !== process.getuid()) throw Error('浏览器套接字路径已被占用')
  const stale = await new Promise((done) => {
    const socket = connect(path)
    socket.once('connect', () => {
      socket.destroy()
      done(false)
    })
    socket.once('error', (error) => done(error.code === 'ECONNREFUSED'))
  })
  const current = await lstat(path)
  if (!stale || file.ino !== current.ino || file.dev !== current.dev) throw Error('浏览器套接字正在使用')
  await unlink(path)
}

export async function startWorker(socketPath, { fetchSocket, chromiumSandbox = true } = {}) {
  if (
    !isAbsolute(socketPath) ||
    (fetchSocket !== undefined && (!isAbsolute(fetchSocket) || fetchSocket === socketPath))
  )
    throw Error('请指定独立的 Unix socket 绝对路径')
  if (!chromiumSandbox && !fetchSocket) throw Error('禁用 Chromium 沙箱需要断网容器与独立抓取器')
  const isolated = { fetchSocket, chromiumSandbox }
  const sessions = new Map()
  let renderingNow = false

  function stop(entry) {
    if (entry.closing) return entry.closing
    clearTimeout(entry.timer)
    entry.closing = entry.session.close().finally(() => sessions.delete(entry.id))
    return entry.closing
  }

  async function browse(op) {
    let entry
    if (op.action === 'open') {
      if (sessions.size >= 3) throw new BrowserError('已有 3 个浏览器会话，请先关闭不用的会话')
      const { width, height } = op
      entry = { id: randomUUID(), width, height, session: createSession(isolated) }
      sessions.set(entry.id, entry)
    } else {
      entry = sessions.get(op.session)
      if (!entry || entry.closing) throw new BrowserError('浏览器会话已过期，请重新打开网页')
      if (entry.busy) throw new BrowserError('浏览器正在处理上一次操作，请稍后重试')
      if (op.action === 'close') {
        await stop(entry)
        return { session: op.session, closed: true }
      }
      if (op.action === 'click' && (op.x >= entry.width || op.y >= entry.height))
        throw new BrowserError('请在网页视口内点击')
    }
    clearTimeout(entry.timer)
    entry.busy = true
    entry.timer = setTimeout(() => void stop(entry), 55_000).unref()
    try {
      const page = await entry.session.run(op)
      if (entry.closing) throw new BrowserError('浏览器会话已关闭')
      clearTimeout(entry.timer)
      entry.timer = setTimeout(() => void stop(entry), idleMillis).unref()
      return { ...page, session: entry.id }
    } catch (error) {
      await stop(entry)
      if (/^(?:仅支持公网|页面加载失败|请输入无账户|视口宽度)/.test(error.message))
        throw new BrowserError(error.message)
      throw new BrowserError('网页操作失败，请检查网页地址或重新打开网页')
    } finally {
      entry.busy = false
    }
  }

  async function handle(req) {
    if (req.method === 'GET' && req.url === '/health') return { ok: true }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      throw new BrowserError('请求无效')
    if (req.url === '/browser') return browse(command.parse(await readJson(req, 16_384)))
    if (req.url !== '/render') throw new BrowserError('请求无效')
    if (renderingNow) throw new BrowserError('上一张画框仍在渲染，请稍后重试')
    renderingNow = true
    try {
      const { method, ...data } = rendering.parse(await readJson(req, renderBytes))
      return await render(method, data, isolated)
    } catch {
      throw new BrowserError('画框渲染失败，请检查参考图和画框尺寸')
    } finally {
      renderingNow = false
    }
  }

  const server = createServer({ requestTimeout: 15000, headersTimeout: 5000 }, async (req, res) => {
    res.setHeader('Connection', 'close')
    res.setHeader('Content-Type', 'application/json')
    try {
      const body = JSON.stringify(await handle(req))
      if (Buffer.byteLength(body) > replyBytes) throw new BrowserError('页面过大，请缩小视口')
      res.end(body)
    } catch (error) {
      res.statusCode = 409
      res.end(JSON.stringify({ error: error instanceof BrowserError ? error.message : '浏览器请求参数无效' }))
    }
  })
  server.maxConnections = 12
  server.maxRequestsPerSocket = 1
  server.setTimeout(65_000)
  await clearStaleSocket(socketPath)
  await new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(socketPath, ok)
  })
  return async () => {
    server.close()
    server.closeAllConnections()
    await Promise.all([...sessions.values()].map(stop))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    options: { 'fetch-socket': { type: 'string' }, 'no-chromium-sandbox': { type: 'boolean' } },
    allowPositionals: true,
  })
  if (positionals.length !== 1) throw Error('请指定浏览器 Unix socket 路径')
  process.umask(0o007)
  const stop = await startWorker(positionals[0], {
    fetchSocket: values['fetch-socket'],
    chromiumSandbox: !values['no-chromium-sandbox'],
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void stop())
}
