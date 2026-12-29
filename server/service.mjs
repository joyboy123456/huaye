import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { database, ensure, CanvasError } from './store.mjs'
import { serveMcp, version } from './mcp.mjs'
import { createPresence } from './presence.mjs'
import { createReferenceBrowser } from './reference.mjs'
import { referenceWorkspace } from './reference-workspace.mjs'
import { ID, selectionOf } from '../shared/document.ts'
const choice = z.union([
  z.object({ kind: z.literal('frames'), ids: z.array(ID) }),
  z.object({ kind: z.literal('dom'), frameId: ID, ids: z.array(ID) }),
  z.null(),
])
const ShareToken = z.string().regex(/^[A-Za-z0-9_-]{12,64}$/)
const CatId = z.string().regex(/^cat_[a-f0-9]{12}$/)
const HexColor = z.string().regex(/^#[\da-fA-F]{6}$/)
const ShareConfig = z
  .object({
    id: ID,
    enabled: z.boolean().optional(),
    rev: z.union([version, z.null()]).optional(),
    rotate: z.boolean().optional(),
  })
  .strict()
function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}
const max = 12 * 1024 * 1024
// A loopback TCP tunnel preserves the browser's Host, including its local port.
// Never infer a trusted origin from forwarding headers.
function localOrigin(host) {
  const match = /^(?:localhost|127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})$/i.exec(host ?? '')
  if (!match || Number(match[1]) > 65535) return null
  return 'http://' + host.toLowerCase()
}
async function data(req) {
  let size = 0
  const chunks = []
  ensure(Number(req.headers['content-length'] || 0) <= max, '请求体过大')
  for await (const buf of req.iterator({ destroyOnReturn: false })) {
    size += buf.length
    ensure(size <= max, '文件太大')
    chunks.push(buf)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new CanvasError('JSON 格式错误')
  }
}
export async function start({ filename, port, html, seed = true, editorOrigin, reference = false, workerSocket }) {
  // Only a startup option can change editor links. The actual listener and MCP remain on loopback.
  if (editorOrigin !== undefined) {
    ensure(!reference, '网页采集仅限本机，--reference 不能与 --editor-origin 同用')
    const parsed = new URL(editorOrigin)
    ensure(parsed.protocol === 'https:' && parsed.origin === editorOrigin, '画布链接必须为 HTTPS 源地址')
  }
  if (workerSocket !== undefined)
    ensure(editorOrigin && !reference && workerSocket.startsWith('/'), '公网采集需使用独立浏览器服务')
  const enabled = !!(reference || workerSocket)
  const db = database(filename, { seed })
  const page = String(html).replace('<html lang="zh-CN">', '<html lang="zh-CN" data-huaye-live>')
  const referencePage = enabled && page.replace('data-huaye-live>', 'data-huaye-live data-huaye-reference>')
  const browser = enabled ? createReferenceBrowser(filename, undefined, workerSocket) : null
  const browserTools = enabled ? referenceWorkspace(filename, workerSocket) : null
  const clients = new Map(),
    selections = new Map(),
    jobs = new Map()
  function emit(id, event) {
    const peers = clients.get(id)
    if (!peers) return 0
    for (const res of peers) res.write('data: ' + JSON.stringify(event) + '\n\n')
    return peers.size
  }
  const presence = createPresence(emit)
  function selected(id, rev) {
    const item = selections.get(id)
    return item?.rev === rev && clients.has(id) ? item.selection : null
  }
  async function capture(id, rev, frame) {
    ensure(clients.has(id), '没有打开的画布，请先打开 ' + (editorOrigin ?? base) + '/?id=' + id)
    const job = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        jobs.delete(job)
        reject(new CanvasError('未能截图，请保持画布打开并结束文字编辑'))
      }, 8500)
      jobs.set(job, {
        id,
        rev,
        finish(data) {
          clearTimeout(timer)
          jobs.delete(job)
          resolve(data)
        },
      })
      emit(id, { type: 'render', job, frame, rev })
    })
  }
  let base
  const mcpContext = (direct) => ({
    db,
    presence,
    browserTools: direct ? browserTools : null,
    base: editorOrigin ?? base,
    emit,
    selected,
    capture,
    connected: (id) => clients.get(id)?.size || 0,
  })
  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' data: blob:; img-src data: blob:; font-src data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    )
    const origin = localOrigin(req.headers.host)
    if (
      !origin ||
      (req.headers.origin !== undefined && req.headers.origin !== origin) ||
      !req.url.startsWith('/') ||
      req.url.startsWith('//')
    )
      return send(res, 403, { error: '请从本地服务打开' })
    const url = new URL(req.url, base),
      path = url.pathname
    const direct = origin === base && !Object.keys(req.headers).some((key) =>
      /^(?:forwarded$|x-forwarded-|x-real-ip$|via$)/.test(key),
    )
    if (path === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(direct && referencePage ? referencePage : page)
      return
    }
    const sharePage = path.match(/^\/s\/([A-Za-z0-9_-]{12,64})$/)
    if (sharePage && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        page.replace(
          '<html lang="zh-CN" data-huaye-live>',
          '<html lang="zh-CN" data-huaye-live data-huaye-share="' + sharePage[1] + '">',
        ),
      )
      return
    }
    if (req.headers['sec-fetch-site'] && !['none', 'same-origin'].includes(req.headers['sec-fetch-site']))
      return send(res, 403, { error: '禁止跨站访问' })
    if (path === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    if (path === '/mcp' && req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return send(res, 405, { error: 'POST only' })
    }
    if (req.method === 'GET') {
      const shareApi = path.match(/^\/api\/share\/([A-Za-z0-9_-]{12,64})$/)
      if (shareApi) {
        try {
          return send(res, 200, db.readShare(ShareToken.parse(shareApi[1])))
        } catch (e) {
          if (e instanceof CanvasError) return send(res, 404, { error: e.message })
          throw e
        }
      }
      if (path === '/api/list') return send(res, 200, db.list())
      if (path === '/api/categories') return send(res, 200, db.listCategories())
      if (!['/api/open', '/api/history', '/api/events', '/api/share-config', '/api/thumb'].includes(path))
        return send(res, 404, { error: '页面不存在' })
      const id = ID.parse(url.searchParams.get('id'))
      if (path === '/api/thumb') {
        const data = db.thumb(id)
        if (url.searchParams.get('rev') === String(data.rev))
          res.setHeader('Cache-Control', 'private, max-age=3600')
        return send(res, 200, data)
      }
      if (path === '/api/share-config') return send(res, 200, db.getShare(id))
      if (path === '/api/history') return send(res, 200, db.history(id))
      if (path === '/api/open') {
        const opened = db.read(
          id,
          url.searchParams.has('rev') ? version.parse(Number(url.searchParams.get('rev'))) : undefined,
        )
        if (!url.searchParams.has('rev')) db.touchBoard(id)
        return send(res, 200, opened)
      }
      const current = db.read(id)
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      })
      const peers = clients.get(id) || new Set()
      peers.add(res)
      clients.set(id, peers)
      res.write(
        'data: ' + JSON.stringify({ type: 'update', rev: current.rev, approved: current.approved }) + '\n\n',
      )
      presence.replay(id, (event) => res.write('data: ' + JSON.stringify(event) + '\n\n'))
      const timer = setInterval(() => res.write(': keep-alive\n\n'), 15000)
      res.on('close', () => {
        clearInterval(timer)
        peers.delete(res)
        if (!peers.size) {
          clients.delete(id)
          selections.delete(id)
        }
      })
      return
    }
    if (req.method === 'POST') {
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
        return send(res, 415, { error: '需要 JSON' })
      const v = await data(req)
      if (path === '/mcp') return serveMcp(req, res, v, mcpContext(direct))
      if (req.headers.origin !== origin || req.headers['x-huaye'] !== 'canvas')
        return send(res, 403, { error: '请从画布操作' })
      if (path === '/api/reference') {
        if (!browser) return send(res, 403, { error: '请在本机用 node start.mjs --reference 开启网页采集' })
        if (!direct) return send(res, 403, { error: '请在本机直接打开启动窗口显示的画布地址' })
        return send(res, 200, await browser.request(v))
      }
      if (path === '/api/save') {
        const info = db.save(v.doc, z.number().int().nonnegative().parse(v.base), '画布')
        emit(info.id, { type: 'update', rev: info.rev, approved: info.approved })
        return send(res, 200, info)
      }
      if (path === '/api/share-config') {
        const cfg = ShareConfig.parse(v)
        return send(res, 200, db.saveShare(cfg.id, cfg))
      }
      if (path === '/api/category-create') {
        const parsed = z.object({ name: z.string().trim().min(1).max(32), color: HexColor.optional() }).strict().parse(v)
        return send(res, 200, db.createCategory(parsed.name, parsed.color))
      }
      if (path === '/api/category-update') {
        const parsed = z
          .object({ id: CatId, name: z.string().trim().min(1).max(32).optional(), color: HexColor.optional() })
          .strict()
          .parse(v)
        return send(res, 200, db.updateCategory(parsed.id, parsed))
      }
      if (path === '/api/category-delete') {
        const parsed = z.object({ id: CatId }).strict().parse(v)
        return send(res, 200, db.deleteCategory(parsed.id))
      }
      if (path === '/api/board-category') {
        const parsed = z.object({ id: ID, categoryId: z.union([CatId, z.null()]) }).strict().parse(v)
        return send(res, 200, db.setBoardCategory(parsed.id, parsed.categoryId))
      }
      if (path === '/api/board-rename') {
        const parsed = z.object({ id: ID, title: z.string().trim().min(1).max(70) }).strict().parse(v)
        const info = db.renameBoard(parsed.id, parsed.title)
        emit(info.id, { type: 'update', rev: info.rev, approved: info.approved })
        return send(res, 200, info)
      }
      if (path === '/api/board-duplicate') {
        const parsed = z.object({ id: ID }).strict().parse(v)
        return send(res, 200, db.duplicateBoard(parsed.id))
      }
      if (path === '/api/board-delete') {
        const parsed = z.object({ id: ID }).strict().parse(v)
        const result = db.deleteBoard(parsed.id)
        presence.clear(parsed.id)
        return send(res, 200, result)
      }
      const id = ID.parse(v.id),
        rev = version.parse(v.rev)
      if (path === '/api/selection') {
        const s = db.read(id)
        if (s.rev === rev) selections.set(id, { rev, selection: selectionOf(s.doc, choice.parse(v.selection)) })
        return send(res, 200, { ok: s.rev === rev })
      }
      if (path === '/api/phrase') return send(res, 200, { phrase: db.issue(id, rev) })
      if (path === '/api/render') {
        const job = jobs.get(v.job)
        if (
          job &&
          job.id === id &&
          job.rev === rev &&
          db.read(id).rev === rev &&
          typeof v.data === 'string' &&
          /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(v.data)
        )
          job.finish(v.data)
        return send(res, 200, { ok: true })
      }
    }
    send(res, 404, { error: '没有这个操作' })
  }
  const server = createServer({ requestTimeout: 30000 }, (req, res) =>
    handle(req, res).catch((e) => {
      if (res.headersSent) return res.end()
      if (e instanceof CanvasError) return send(res, 409, { error: e.message })
      if (e instanceof z.ZodError)
        return send(res, 400, { error: '参数格式有误 ' + e.issues[0].path.join('.') })
      send(res, 400, { error: '本次未保存，请检查输入、可用磁盘和稿件内容' })
    }),
  )
  await new Promise((ok, no) => {
    server.once('error', (e) => {
      db.close()
      no(e)
    })
    server.listen(port, '127.0.0.1', () => {
      base = 'http://127.0.0.1:' + server.address().port
      ok()
    })
  })
  return {
    base,
    localMcp: () => mcpContext(true),
    close() {
      presence.clear()
      void browser?.close()
      browserTools?.close()
      server.closeAllConnections()
      server.close()
      db.close()
    },
  }
}
