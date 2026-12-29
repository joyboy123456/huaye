import { createServer, request } from 'node:http'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { readFileSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createOAuth } from './oauth.mjs'

const name = 'huaye.xmyin.com'
const origin = 'https://' + name
const host = '127.0.0.1'
const reads = new Set([
  '/api/open',
  '/api/list',
  '/api/history',
  '/api/events',
  '/api/share-config',
  '/api/thumb',
  '/api/categories',
])
const writes = new Set([
  '/api/reference',
  '/api/save',
  '/api/selection',
  '/api/phrase',
  '/api/render',
  '/api/share-config',
  '/api/category-create',
  '/api/category-update',
  '/api/category-delete',
  '/api/board-category',
  '/api/board-rename',
  '/api/board-duplicate',
  '/api/board-delete',
])
const cookieName = '__Host-Huaye'
const lifetime = 30 * 24 * 60 * 60
const MAX_BODY = 12 * 1024 * 1024
const USERNAME_RE = /^[a-zA-Z0-9._\u4e00-\u9fa5-]{2,32}$/
const SHARE_PAGE_RE = /^\/s\/[A-Za-z0-9_-]{12,64}$/
const SHARE_API_RE = /^\/api\/share\/[A-Za-z0-9_-]{12,64}$/
const MCP_PATH_RE = /^\/mcp\/([A-Za-z0-9_-]{20,128})$/
const MCP_TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/
const common = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'",
}
const sendJson = (res, status, value) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}
const fail = (res, status, error) => sendJson(res, status, { error })
const sha256Buf = (s) => createHash('sha256').update(s).digest()
const sha256Hex = (s) => createHash('sha256').update(s).digest('hex')
async function body(req, limit) {
  let length = 0
  const parts = []
  if (Number(req.headers['content-length']) > limit) throw Error('size')
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    length += part.length
    if (length > limit) throw Error('size')
    parts.push(part)
  }
  return Buffer.concat(parts)
}
function openAuthDb(dbPath, verifier) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dbPath)
  db.exec(`PRAGMA busy_timeout=4000;
    CREATE TABLE IF NOT EXISTS owner(
      id INTEGER PRIMARY KEY CHECK(id=1),
      username TEXT NOT NULL,
      algo TEXT NOT NULL,
      salt TEXT NOT NULL,
      hash TEXT NOT NULL,
      updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mcp_auth(
      id INTEGER PRIMARY KEY CHECK(id=1),
      enabled INTEGER NOT NULL DEFAULT 1,
      token TEXT NOT NULL,
      updated TEXT NOT NULL
    );`)
  const existing = db.prepare('SELECT * FROM owner WHERE id=1').get()
  if (!existing) {
    if (!verifier || verifier.length !== 32) throw Error('Invalid login verifier')
    db.prepare('INSERT INTO owner(id,username,algo,salt,hash,updated) VALUES(1,?,?,?,?,?)').run(
      'admin',
      'sha256',
      '',
      verifier.toString('hex'),
      new Date().toISOString(),
    )
  }
  const existingMcp = db.prepare('SELECT * FROM mcp_auth WHERE id=1').get()
  if (!existingMcp) {
    db.prepare('INSERT INTO mcp_auth(id,enabled,token,updated) VALUES(1,1,?,?)').run(
      randomBytes(24).toString('base64url'),
      new Date().toISOString(),
    )
  }
  const getOwner = () => db.prepare('SELECT * FROM owner WHERE id=1').get()
  const verifyPassword = (owner, secret) => {
    if (!secret) return false
    if (owner.algo === 'scrypt') {
      const derived = scryptSync(secret, owner.salt, 64)
      const stored = Buffer.from(owner.hash, 'hex')
      return derived.length === stored.length && timingSafeEqual(derived, stored)
    }
    const derived = sha256Buf(secret)
    const stored = Buffer.from(owner.hash, 'hex')
    return derived.length === stored.length && timingSafeEqual(derived, stored)
  }
  const setOwner = (username, newPassword) => {
    const salt = randomBytes(16).toString('hex')
    const derived = scryptSync(newPassword, salt, 64).toString('hex')
    db.prepare('UPDATE owner SET username=?,algo=?,salt=?,hash=?,updated=? WHERE id=1').run(
      username,
      'scrypt',
      salt,
      derived,
      new Date().toISOString(),
    )
  }
  const createSession = (now) => {
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now)
    const count = db.prepare('SELECT COUNT(*) AS c FROM sessions').get().c
    if (count >= 64) {
      db.prepare(
        'DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions ORDER BY created_at ASC LIMIT ?)',
      ).run(count - 63)
    }
    const token = randomBytes(32).toString('base64url')
    db.prepare('INSERT INTO sessions(token_hash,expires_at,created_at) VALUES(?,?,?)').run(
      sha256Hex(token),
      now + lifetime * 1000,
      now,
    )
    return token
  }
  const hasSession = (token, now) => {
    if (!token) return false
    const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash=?').get(sha256Hex(token))
    if (!row) return false
    if (row.expires_at <= now) {
      db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256Hex(token))
      return false
    }
    return true
  }
  const deleteSession = (token) => {
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256Hex(token))
  }
  const deleteOtherSessions = (token) => {
    db.prepare('DELETE FROM sessions WHERE token_hash!=?').run(sha256Hex(token || ''))
  }
  const getMcp = () => {
    const row = db.prepare('SELECT enabled,token,updated FROM mcp_auth WHERE id=1').get()
    return {
      enabled: row.enabled === 1,
      token: row.token,
      url: origin + '/mcp/' + row.token,
      bearerUrl: origin + '/mcp',
      updated: row.updated,
    }
  }
  const updateMcp = ({ enabled, rotate } = {}) => {
    const cur = db.prepare('SELECT enabled,token FROM mcp_auth WHERE id=1').get()
    const nextEnabled = typeof enabled === 'boolean' ? (enabled ? 1 : 0) : cur.enabled
    const nextToken = rotate ? randomBytes(24).toString('base64url') : cur.token
    db.prepare('UPDATE mcp_auth SET enabled=?,token=?,updated=? WHERE id=1').run(
      nextEnabled,
      nextToken,
      new Date().toISOString(),
    )
    return getMcp()
  }
  const verifyMcpToken = (candidate) => {
    if (typeof candidate !== 'string' || !MCP_TOKEN_RE.test(candidate)) return false
    const row = db.prepare('SELECT enabled,token FROM mcp_auth WHERE id=1').get()
    if (!row || row.enabled !== 1) return false
    return timingSafeEqual(sha256Buf(candidate), sha256Buf(row.token))
  }
  return {
    getOwner,
    verifyPassword,
    setOwner,
    createSession,
    hasSession,
    deleteSession,
    deleteOtherSessions,
    getMcp,
    updateMcp,
    verifyMcpToken,
    close: () => db.close(),
  }
}

export function portal({
  verifier,
  dbPath = ':memory:',
  port = 41867,
  upstreamPort = 41866,
  downloadDir = '/plugins',
}) {
  const upstreamHost = host + ':' + upstreamPort
  const auth = openAuthDb(dbPath, verifier)
  const oauth = createOAuth({
    filename: dbPath === ':memory:' ? dbPath : dirname(dbPath) + '/oauth.db',
    origin,
    isEnabled: (id) => id === '1' && auth.getMcp().enabled,
  })
  const failures = new Map()
  const login = readFileSync(new URL('./login.html', import.meta.url), 'utf8')
  async function attachment(req, res, file, type) {
    let data
    try {
      data = await readFile(downloadDir + '/' + file)
    } catch {
      return fail(res, 404, '安装包暂不可用')
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Disposition': 'attachment; filename="' + file + '"',
      'Content-Length': data.length,
    })
    res.end(req.method === 'HEAD' ? undefined : data)
  }
  const renderLogin = (res, msg = '', code = 200, id = null, next = '') => {
    res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin' })
    const suffix = next
      ? '?next=' + encodeURIComponent(next)
      : id && /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(id)
        ? '?id=' + id
        : ''
    const owner = auth.getOwner()
    const isDefault = owner.algo === 'sha256' && owner.username === 'admin'
    const placeholder = isDefault ? '输入账号（默认 admin）' : '输入账号'
    const userValue = isDefault ? 'admin' : ''
    res.end(
      login
        .replace(
          '<!--purpose-->',
          next ? '登录后请核对并授权 Codex 访问你的画布。' : '登录后管理你的个人画库和原型。',
        )
        .replace('<!--result-->', msg)
        .replace('<!--userPlaceholder-->', placeholder)
        .replace('<!--userValue-->', userValue)
        .replace('action="/login"', 'action="/login' + suffix + '"'),
    )
  }
  function getSession(req) {
    const match = (req.headers.cookie || '').split(/;\s*/).find((s) => s.startsWith(cookieName + '='))
    return match ? match.slice(cookieName.length + 1) : ''
  }
  async function route(req, res) {
    for (const [k, v] of Object.entries(common)) res.setHeader(k, v)
    if (
      req.headers.host !== name ||
      !req.url.startsWith('/') ||
      req.url.startsWith('//') ||
      /[\\\r\n]/.test(req.url)
    )
      return fail(res, 404, '未找到页面')
    const [path] = req.url.split('?')
    const page = path === '/'
    const sharePage = SHARE_PAGE_RE.test(path)
    const shareApi = SHARE_API_RE.test(path)
    const mcpMatch = MCP_PATH_RE.exec(path)
    const mcpRoute = path === '/mcp' || path.startsWith('/mcp/')
    const authRead = path === '/auth/me' || path === '/auth/mcp'
    const authWrite = path === '/auth/password' || path === '/auth/logout-others' || path === '/auth/mcp'
    const oauthRoute = path.startsWith('/oauth/') || path.startsWith('/.well-known/')
    const tablet = path === '/download/huaye-tablet.apk'
    const download = tablet || path === '/download/huaye-codex.zip' || path === '/download/huaye-desktop.zip'
    if (
      !page &&
      !download &&
      !oauthRoute &&
      !sharePage &&
      !shareApi &&
      !mcpRoute &&
      !reads.has(path) &&
      !writes.has(path) &&
      !authRead &&
      !authWrite &&
      path !== '/login' &&
      path !== '/logout'
    )
      return fail(res, 404, '未找到页面')
    if (req.headers['x-forwarded-proto'] !== 'https') {
      if ((!page && !sharePage) || !['GET', 'HEAD'].includes(req.method))
        return fail(res, 403, '请通过 HTTPS 访问')
      res.writeHead(308, { Location: origin + req.url })
      return res.end()
    }
    res.setHeader('Strict-Transport-Security', 'max-age=86400')

    // 仅平板安装包允许从外部链接直接下载，其他文件仍须登录。
    if (tablet) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD')
        return fail(res, 405, '当前操作不支持此方法')
      }
      return attachment(req, res, 'huaye-tablet.apk', 'application/vnd.android.package-archive')
    }

    if (oauthRoute) {
      const loggedIn = auth.hasSession(getSession(req), Date.now())
      const done = await oauth.handle(req, res, {
        user: loggedIn ? { id: '1', username: auth.getOwner().username } : null,
        login: (next) => renderLogin(res, '', 200, null, next),
        body: (limit) => body(req, limit),
      })
      if (!done && !res.headersSent) fail(res, 404, '未找到页面')
      return
    }
    // 浏览器 Cookie 只用于画页登录与授权页；MCP 仅接受令牌。
    if (mcpRoute) {
      if (req.headers.origin !== undefined && req.headers.origin !== origin)
        return fail(res, 403, '不支持跨站操作')
      const addr = 'mcp:' + String(req.headers['cf-connecting-ip'] || 'local').slice(0, 65)
      const now = Date.now()
      for (const [ip, record] of failures) if (record.until <= now) failures.delete(ip)
      const state = failures.get(addr) || { until: now + 600000, tries: 0 }
      if (state.tries >= 20 || failures.size > 5000) return fail(res, 429, '尝试过多，请稍后再试')
      const pathToken = mcpMatch ? mcpMatch[1] : path === '/mcp' ? '' : null
      const rawAuth = req.headers.authorization
      let bearerToken = ''
      if (rawAuth !== undefined) {
        const bm = /^\s*Bearer\s+([A-Za-z0-9_-]{20,128})\s*$/i.exec(String(rawAuth))
        bearerToken = bm ? bm[1] : null
      }
      const invalidFormat =
        pathToken === null || bearerToken === null || (pathToken && bearerToken && pathToken !== bearerToken)
      const candidate = invalidFormat ? '' : pathToken || bearerToken
      if (
        !candidate ||
        (!auth.verifyMcpToken(candidate) && !(path === '/mcp' && oauth.authenticate(candidate) === '1'))
      ) {
        if (rawAuth !== undefined || path !== '/mcp') {
          state.tries++
          failures.set(addr, state)
        }
        oauth.challenge(res)
        return fail(res, 401, '请登录并授权画页，或检查远程 MCP 是否启用')
      }
      failures.delete(addr)
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        return fail(res, 405, 'POST only')
      }
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
        return fail(res, 415, '需要 JSON')
      const payload = await body(req, MAX_BODY)
      const rawAccept = String(req.headers.accept || '')
      const accept =
        rawAccept.includes('application/json') && rawAccept.includes('text/event-stream')
          ? rawAccept
          : 'application/json, text/event-stream'
      const headers = {
        host: upstreamHost,
        'accept-encoding': 'identity',
        'content-type': req.headers['content-type'],
        accept,
        'content-length': payload.length,
        ...(req.headers['mcp-session-id'] ? { 'mcp-session-id': String(req.headers['mcp-session-id']) } : {}),
        ...(req.headers['mcp-protocol-version']
          ? { 'mcp-protocol-version': String(req.headers['mcp-protocol-version']) }
          : {}),
      }
      const upstream = request(
        { hostname: host, port: upstreamPort, path: '/mcp', method: 'POST', headers },
        (reply) => {
          res.statusCode = reply.statusCode
          for (const k of ['content-type', 'mcp-protocol-version', 'mcp-session-id', 'allow'])
            if (reply.headers[k]) res.setHeader(k, reply.headers[k])
          reply.on('error', () => res.destroy())
          reply.pipe(res)
        },
      )
      upstream.setTimeout(75000, () => upstream.destroy())
      upstream.on('error', () => {
        if (res.headersSent) res.destroy()
        else fail(res, 502, '画页服务暂时不可用')
      })
      res.on('close', () => upstream.destroy())
      upstream.end(payload)
      return
    }

    if (req.headers.origin !== undefined && req.headers.origin !== origin)
      return fail(res, 403, '请在画页域名下操作')
    if (
      !page &&
      !sharePage &&
      req.headers['sec-fetch-site'] &&
      req.headers['sec-fetch-site'] !== 'same-origin'
    )
      return fail(res, 403, '请在画页域名下操作')
    const method = req.method
    const allowBoth = path === '/api/share-config' || path === '/auth/mcp'
    const post = allowBoth
      ? method === 'POST'
      : writes.has(path) || authWrite || path === '/login' || path === '/logout'
    if (allowBoth) {
      if (method !== 'GET' && method !== 'POST') return fail(res, 405, '当前操作不支持此方法')
    } else if (post ? method !== 'POST' : method !== 'GET' && method !== 'HEAD') {
      return fail(res, 405, '当前操作不支持此方法')
    }
    if (post && req.headers.origin !== origin) return fail(res, 403, '页面已过期，请刷新')

    // Public read-only share routes (no login required)
    if (sharePage || shareApi) {
      const upstream = request(
        {
          hostname: host,
          port: upstreamPort,
          path: req.url,
          method: method === 'HEAD' ? 'GET' : method,
          headers: { host: upstreamHost, 'accept-encoding': 'identity' },
        },
        (reply) => {
          res.statusCode = reply.statusCode
          for (const k of ['content-type', 'content-security-policy', 'permissions-policy'])
            if (reply.headers[k]) res.setHeader(k, reply.headers[k])
          reply.on('error', () => res.destroy())
          if (method === 'HEAD') {
            reply.resume()
            res.end()
            return
          }
          reply.pipe(res)
        },
      )
      upstream.setTimeout(30000, () => upstream.destroy())
      upstream.on('error', () => {
        if (res.headersSent) res.destroy()
        else fail(res, 502, '画页服务暂时不可用')
      })
      res.on('close', () => upstream.destroy())
      upstream.end()
      return
    }

    // Single-owner login
    if (path === '/login') {
      const params = new URL(req.url, origin).searchParams
      const next = params.get('next') || ''
      if (next && (!next.startsWith('/oauth/authorize?') || /[\r\n\\#]/.test(next) || next.length > 6500))
        return fail(res, 400, '授权跳转无效')
      const addr = String(req.headers['cf-connecting-ip'] || 'local').slice(0, 65)
      const now = Date.now()
      for (const [ip, record] of failures) if (record.until <= now) failures.delete(ip)
      const state = failures.get(addr) || { until: now + 600000, tries: 0 }
      if (state.tries >= 10 || failures.size > 5000) return renderLogin(res, '尝试过多，请稍后再试。', 429)
      if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type'] || ''))
        return fail(res, 415, '请使用登录页')
      const input = new URLSearchParams((await body(req, 1200)).toString('utf8'))
      const owner = auth.getOwner()
      const rawUser = (input.get('username') || '').trim()
      const secret = (input.get('password') ?? input.get('code') ?? '').trim()
      const userOk = rawUser ? rawUser === owner.username : input.has('code') && owner.algo === 'sha256'
      if (!userOk || !auth.verifyPassword(owner, secret)) {
        state.tries++
        failures.set(addr, state)
        return renderLogin(res, '账号或密码不正确，请检查后重试。', 401, params.get('id'), next)
      }
      failures.delete(addr)
      auth.deleteSession(getSession(req))
      const session = auth.createSession(now)
      const id = new URL(req.url, origin).searchParams.get('id')
      const target = next || (id && /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(id) ? '/?id=' + id : '/')
      res.writeHead(303, {
        'Set-Cookie':
          cookieName + '=' + session + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + lifetime,
        Location: target,
      })
      return res.end()
    }

    const key = getSession(req)
    if (path === '/logout') {
      auth.deleteSession(key)
      res.writeHead(303, {
        'Set-Cookie': cookieName + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
        Location: '/',
      })
      return res.end()
    }

    if (!auth.hasSession(key, Date.now())) {
      if (page) return renderLogin(res, '', 200, new URL(req.url, origin).searchParams.get('id'))
      return fail(res, 401, '请重新登录画页')
    }

    if (download) return attachment(req, res, path.split('/').at(-1), 'application/zip')
    if (authRead && method === 'GET') {
      if (path === '/auth/mcp') return sendJson(res, 200, auth.getMcp())
      const owner = auth.getOwner()
      return sendJson(res, 200, { username: owner.username, needsPasswordChange: owner.algo === 'sha256' })
    }
    if (
      post &&
      (req.headers['x-huaye'] !== 'canvas' ||
        !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
    )
      return fail(res, 403, '请使用画布操作')

    if (authWrite) {
      let data = {}
      try {
        data = JSON.parse((await body(req, 4096)).toString('utf8') || '{}')
      } catch {
        return fail(res, 400, '请求格式错误')
      }
      if (path === '/auth/mcp') {
        if (data.enabled === false || data.rotate === true) oauth.revokeUser('1')
        return sendJson(
          res,
          200,
          auth.updateMcp({
            enabled: typeof data.enabled === 'boolean' ? data.enabled : undefined,
            rotate: data.rotate === true,
          }),
        )
      }
      if (path === '/auth/logout-others') {
        auth.deleteOtherSessions(key)
        return sendJson(res, 200, { ok: true })
      }
      const owner = auth.getOwner()
      const username = typeof data.username === 'string' ? data.username.trim() : owner.username
      const currentPassword = typeof data.currentPassword === 'string' ? data.currentPassword.trim() : ''
      const newPassword = typeof data.newPassword === 'string' ? data.newPassword.trim() : ''
      if (!USERNAME_RE.test(username)) return fail(res, 400, '账号需为 2-32 位字母、数字、中文或 ._-')
      if (newPassword.length < 8 || newPassword.length > 128) return fail(res, 400, '新密码需为 8-128 位')
      if (!auth.verifyPassword(owner, currentPassword)) return fail(res, 403, '当前密码不正确')
      auth.setOwner(username, newPassword)
      oauth.revokeUser('1')
      auth.deleteOtherSessions(key)
      return sendJson(res, 200, { ok: true, username })
    }

    const payload = post ? await body(req, MAX_BODY) : null
    const headers = { host: upstreamHost, 'accept-encoding': 'identity' }
    if (post)
      Object.assign(headers, {
        origin: 'http://' + upstreamHost,
        'x-huaye': 'canvas',
        'content-type': 'application/json',
        'content-length': payload.length,
      })
    const upstream = request(
      { hostname: host, port: upstreamPort, path: req.url, method: post ? 'POST' : 'GET', headers },
      (reply) => {
        res.statusCode = reply.statusCode
        for (const k of ['content-type', 'content-security-policy', 'permissions-policy'])
          if (reply.headers[k]) res.setHeader(k, reply.headers[k])
        reply.on('error', () => res.destroy())
        if (page && reply.statusCode === 200) {
          const chunks = []
          reply.on('data', (chunk) => chunks.push(chunk))
          reply.on('end', () => {
            const html = Buffer.concat(chunks)
              .toString()
              .replace(
                '<html lang="zh-CN" data-huaye-live',
                '<html lang="zh-CN" data-huaye-live data-huaye-auth',
              )
            res.end(html)
          })
        } else {
          if (path === '/api/events') {
            res.setHeader('X-Accel-Buffering', 'no')
            res.flushHeaders()
            const check = setInterval(() => {
              if (!auth.hasSession(key, Date.now())) res.end()
            }, 30000)
            res.once('close', () => clearInterval(check))
          }
          reply.pipe(res)
        }
      },
    )
    upstream.setTimeout(path === '/api/reference' ? 75000 : 45000, () => upstream.destroy())
    upstream.on('error', () => {
      if (res.headersSent) res.destroy()
      else fail(res, 502, '画页服务暂时不可用')
    })
    res.on('close', () => upstream.destroy())
    upstream.end(payload)
  }
  const server = createServer({ requestTimeout: 30000, headersTimeout: 15000 }, (req, res) =>
    route(req, res).catch(() => {
      if (res.headersSent) return res.destroy()
      fail(res, 400, '请求无效或过大')
    }),
  )
  server.on('close', () => {
    oauth.close()
    auth.close()
  })
  return server.listen(port, host)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const verifier = Buffer.from(readFileSync('/owner.sha256', 'utf8').trim(), 'hex')
  const dbPath = process.env.PORTAL_DB || '/portal-data/auth.db'
  portal({
    verifier,
    dbPath,
    port: Number(process.env.PORT || 41867),
    upstreamPort: Number(process.env.UPSTREAM_PORT || 41866),
  })
}
