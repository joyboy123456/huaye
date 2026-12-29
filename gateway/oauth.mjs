import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const protectedPath = '/.well-known/oauth-protected-resource'
const metadataPath = '/.well-known/oauth-authorization-server'
const endpoints = new Set(['/oauth/authorize', '/oauth/register', '/oauth/token', '/oauth/revoke'])
const formType = 'application/x-www-form-urlencoded'
const accessLifetime = 3600
const grantLifetime = 30 * 86400
const now = () => Math.floor(Date.now() / 1000)
const secret = () => randomBytes(32).toString('base64url')
const hash = value => createHash('sha256').update(value).digest('base64url')
const opaque = /^[A-Za-z0-9_-]{43}$/
const escapeHtml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;')

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
  return true
}

const fail = (res, error = 'invalid_request', status = 400) => json(res, status, { error })

// 按原始字符串校验，避免 URL 解析器将主机别名和相对路径规范化。
function callbackHost(uri, registering = false) {
  const match = typeof uri === 'string' && /^http:\/\/(127\.0\.0\.1|localhost)(?::([1-9]\d{0,4}))?\/callback$/.exec(uri)
  if (!match || (match[2] ? Number(match[2]) > 65535 : !registering)) return null
  return match[1]
}

function parseParams(raw) {
  const params = new URLSearchParams(raw)
  if (new Set(params.keys()).size !== params.size) return null
  return Object.fromEntries(params)
}

function normalizeScope(scope, offline) {
  if (scope === 'mcp') return scope
  if (offline && (scope === 'mcp offline_access' || scope === 'offline_access mcp')) return 'mcp offline_access'
  return null
}

function renderConsent(res, user, client, request, csrf) {
  const offline = request.scope.includes('offline_access')
  // Chromium 会对表单的 303 目标再次检查 form-action。
  res.setHeader('Content-Security-Policy', `default-src 'none'; form-action 'self' ${request.redirect_uri}; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'`)
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>授权连接 · 画页</title>
<style>
:root{font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color-scheme:dark;color:#f4f4f4;background:#141414}
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:22px 0;background:radial-gradient(#ffffff22 .7px,transparent .9px) center/10px 10px}
main{width:min(440px,92vw);padding:clamp(20px,6vw,32px);background:#1c1c1c;border:1px solid #ffffff12;border-radius:24px;box-shadow:0 14px 64px #0003;overflow-wrap:anywhere}
header,form{display:flex;align-items:center;gap:12px}header{color:#cecfd1;font-weight:600}
h1{font-size:23px;font-weight:600;margin:18px 0 4px}p{margin:10px 0;color:#c3c3c6}strong,bdi,code{color:#f4f4f4}
small{display:block;margin:18px 0;padding:12px 14px;background:#101010;border-radius:12px;line-height:1.9;color:#a9a9a9}
form{margin-top:22px}button{height:44px;border:1px solid #ffffff20;border-radius:12px;background:transparent;color:inherit;flex:1;font:inherit;font-weight:600;cursor:pointer}
button[value=allow]{background:#f0f0f0;color:#151515}button:hover{border-color:#bbb}button[value=allow]:hover{background:#fff}
button:focus-visible{outline:2px solid #bbb;outline-offset:2px}
</style></head><body><main>
<header><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="10" fill="#5057E7"/><path d="m6 17 10-10 5 5-10 10zM14 23 24 13l3 3-10 10z" fill="#fff"/><circle cx="9" cy="9" r="2.1" fill="#b5ffdb"/></svg>画页 · MCP</header>
<h1>允许连接画布吗？</h1>
<p>当前账号　<strong>${escapeHtml(user.username)}</strong><br>客户端　　<bdi>${escapeHtml(client.name)}</bdi>（名称由客户端提供）</p>
<p>允许此客户端读取、创建和修改此账号的所有画布，并使用已启用的 MCP 工具。</p>
<p>${offline ? '允许离线访问，授权最长有效 30 天。' : '授权有效期为 1 小时。'}可在画页中停用 MCP 来撤销授权。</p>
<small>权限范围 <code>${request.scope}</code><br>本机回调 <code>${request.redirect_uri}</code></small>
<p>仅在你刚刚从本机发起连接时允许。</p>
<form method="post" action="/oauth/authorize"><input type="hidden" name="csrf" value="${csrf}">
<button name="decision" value="deny">拒绝</button><button name="decision" value="allow">允许连接</button>
</form></main></body></html>`)
  return true
}

// 网关调用 handle 前会校验 Host 和 HTTPS 代理头。
export function createOAuth({ filename, origin, isEnabled = () => true }) {
  const issuer = new URL(origin)
  if (issuer.origin !== origin || !(issuer.protocol === 'https:' ||
    (issuer.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(issuer.hostname)))) {
    throw new Error('Expected an HTTPS OAuth origin or a local test listener')
  }
  const resource = origin + '/mcp'
  const metadata = {
    issuer: origin,
    authorization_endpoint: origin + '/oauth/authorize',
    token_endpoint: origin + '/oauth/token',
    registration_endpoint: origin + '/oauth/register',
    revocation_endpoint: origin + '/oauth/revoke',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp', 'offline_access'],
    authorization_response_iss_parameter_supported: true,
  }
  const protectedResource = {
    resource,
    authorization_servers: [origin],
    scopes_supported: ['mcp'],
    bearer_methods_supported: ['header'],
  }
  const pending = new Map()
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA busy_timeout=4000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS clients(
      id TEXT PRIMARY KEY, name TEXT NOT NULL, host TEXT NOT NULL,
      offline INTEGER NOT NULL, issued INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS clients_issued ON clients(issued);
    CREATE TABLE IF NOT EXISTS grants(
      code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, client_id TEXT NOT NULL,
      resource TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL,
      scope TEXT NOT NULL, expires INTEGER NOT NULL,
      access_hash TEXT UNIQUE, access_expires INTEGER, refresh_hash TEXT UNIQUE
    );
    CREATE INDEX IF NOT EXISTS grants_user ON grants(user_id);
    CREATE INDEX IF NOT EXISTS grants_expires ON grants(expires);
    CREATE TABLE IF NOT EXISTS spent_refresh(
      token_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES grants(code_hash) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS spent_grant ON spent_refresh(grant_id);
  `)

  function transaction(run) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = run()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function register(res, data) {
    if (!data || typeof data !== 'object') return fail(res, 'invalid_client_metadata')
    const { redirect_uris, grant_types = ['authorization_code'], response_types = ['code'],
      client_name = 'MCP', token_endpoint_auth_method = 'none' } = data
    const host = Array.isArray(redirect_uris) && redirect_uris.length === 1 && callbackHost(redirect_uris[0], true)
    if (!host) return fail(res, 'invalid_redirect_uri')
    if (token_endpoint_auth_method !== 'none' || typeof client_name !== 'string' ||
      !client_name.trim() || client_name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(client_name) ||
      !Array.isArray(response_types) || response_types.length !== 1 || response_types[0] !== 'code' ||
      !Array.isArray(grant_types) || !grant_types.includes('authorization_code') ||
      !grant_types.every(type => metadata.grant_types_supported.includes(type))) return fail(res, 'invalid_client_metadata')
    const refresh = grant_types.includes('refresh_token')
    const scope = normalizeScope(data.scope === undefined ? (refresh ? 'mcp offline_access' : 'mcp') : data.scope, refresh)
    if (!scope) return fail(res, 'invalid_client_metadata')
    const issued = now()
    const id = secret()
    const created = transaction(() => {
      // 公开的动态注册端点按时间窗口限流，无需信任客户端提交的 IP 头。
      if (db.prepare('SELECT COUNT(*) AS n FROM clients WHERE issued>?').get(issued - 600).n >= 30) return false
      db.prepare('DELETE FROM clients WHERE issued<=?').run(issued - 86400)
      db.prepare('DELETE FROM grants WHERE expires<=?').run(issued)
      db.prepare('INSERT INTO clients VALUES(?,?,?,?,?)').run(id, client_name, host, Number(scope.includes('offline_access')), issued)
      return true
    })
    if (!created) {
      res.setHeader('Retry-After', '600')
      return fail(res, 'temporarily_unavailable', 429)
    }
    return json(res, 201, { client_id: id, client_id_issued_at: issued, client_name, redirect_uris,
      grant_types, token_endpoint_auth_method, response_types, scope })
  }

  function authorize(res, ctx, url) {
    const input = parseParams(url.search)
    if (!input || input.response_type !== 'code' || !input.client_id ||
      !input.state || !/^[\x20-\x7e]{1,512}$/.test(input.state) ||
      input.code_challenge_method !== 'S256' || !opaque.test(input.code_challenge)) return fail(res)
    if (input.resource !== resource) return fail(res, 'invalid_target')
    const time = now()
    const client = db.prepare('SELECT * FROM clients WHERE id=? AND issued>?').get(input.client_id, time - 86400)
    if (!client || callbackHost(input.redirect_uri) !== client.host) return fail(res, 'invalid_client')
    input.scope = normalizeScope(input.scope ?? 'mcp', client.offline)
    if (!input.scope) return fail(res, 'invalid_scope')
    if (!ctx.user) {
      ctx.login(url.pathname + url.search)
      return true
    }
    if (!isEnabled(ctx.user.id)) return fail(res, 'access_denied', 403)
    for (const [key, item] of pending) if (item.expires <= time) pending.delete(key)
    if (pending.size >= 64) return fail(res, 'temporarily_unavailable', 429)
    const csrf = secret()
    pending.set(hash(csrf), { input, userId: ctx.user.id, expires: time + 600 })
    return renderConsent(res, ctx.user, client, input, csrf)
  }

  function consent(res, user, { csrf, decision }) {
    if (!user || !csrf || !['allow', 'deny'].includes(decision)) return fail(res, 'access_denied', 403)
    const key = hash(csrf)
    const item = pending.get(key)
    if (!item || item.userId !== user.id || item.expires <= now() || !isEnabled(user.id)) return fail(res, 'access_denied', 403)
    pending.delete(key)
    const { input } = item
    const params = new URLSearchParams({ state: input.state, iss: origin })
    if (decision === 'allow') {
      const code = secret()
      db.prepare(`INSERT INTO grants(code_hash,user_id,client_id,resource,redirect_uri,challenge,scope,expires)
        VALUES(?,?,?,?,?,?,?,?)`).run(hash(code), user.id, input.client_id, resource, input.redirect_uri,
        input.code_challenge, input.scope, now() + 120)
      params.set('code', code)
    } else {
      params.set('error', 'access_denied')
    }
    res.writeHead(303, { Location: input.redirect_uri + '?' + params })
    res.end()
    return true
  }

  function issue(grant, time, expires) {
    const access = secret()
    const refresh = grant.scope.includes('offline_access') ? secret() : null
    const accessExpires = Math.min(time + accessLifetime, expires)
    db.prepare(`UPDATE grants SET access_hash=?, access_expires=?, refresh_hash=?, expires=?
      WHERE code_hash=?`).run(hash(access), accessExpires, refresh && hash(refresh), expires, grant.code_hash)
    return { access_token: access, token_type: 'Bearer', expires_in: accessExpires - time,
      scope: grant.scope, ...(refresh && { refresh_token: refresh }) }
  }

  function exchange(input) {
    const time = now()
    const byCode = input.grant_type === 'authorization_code'
    const tokenHash = hash(byCode ? input.code : input.refresh_token)
    const grant = byCode
      ? db.prepare('SELECT * FROM grants WHERE code_hash=?').get(tokenHash)
      : db.prepare(`SELECT * FROM grants WHERE refresh_hash=? OR code_hash=(
        SELECT grant_id FROM spent_refresh WHERE token_hash=?)`).get(tokenHash, tokenHash)
    if (!grant || grant.client_id !== input.client_id || grant.resource !== resource ||
      grant.expires <= time || !isEnabled(grant.user_id)) return null
    if (input.scope !== undefined && normalizeScope(input.scope, true) !== grant.scope) return null
    if (byCode) {
      if (input.redirect_uri !== grant.redirect_uri || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.code_verifier) ||
        !timingSafeEqual(Buffer.from(hash(input.code_verifier)), Buffer.from(grant.challenge))) return null
      if (!grant.access_hash) {
        return issue(grant, time, time + (grant.scope.includes('offline_access') ? grantLifetime : accessLifetime))
      }
    } else if (grant.refresh_hash === tokenHash) {
      db.prepare('INSERT INTO spent_refresh VALUES(?,?)').run(tokenHash, grant.code_hash)
      return issue(grant, time, grant.expires)
    }
    // 已用授权码或刷新令牌被重放时，撤销此次授权签发的所有令牌。
    db.prepare('DELETE FROM grants WHERE code_hash=?').run(grant.code_hash)
    return null
  }

  function token(res, input) {
    if (!metadata.grant_types_supported.includes(input.grant_type)) return fail(res, 'unsupported_grant_type')
    const byCode = input.grant_type === 'authorization_code'
    if (!input.client_id || !(byCode ? input.code : input.refresh_token)) return fail(res)
    if ((byCode || input.resource !== undefined) && input.resource !== resource) return fail(res, 'invalid_target')
    const result = transaction(() => exchange(input))
    return result ? json(res, 200, result) : fail(res, 'invalid_grant')
  }

  function revoke(res, input) {
    if (!input.token || !input.client_id) return fail(res)
    const key = hash(input.token)
    db.prepare('DELETE FROM grants WHERE client_id=? AND resource=? AND (access_hash=? OR refresh_hash=?)')
      .run(input.client_id, resource, key, key)
    res.writeHead(200)
    res.end()
    return true
  }

  async function handle(req, res, ctx) {
    const path = req.url.split('?', 1)[0]
    const discovery = path === metadataPath || path === protectedPath || path === protectedPath + '/mcp'
    if (!discovery && !endpoints.has(path)) return false
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Pragma', 'no-cache')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const approval = path === '/oauth/authorize'
    if (discovery && ['GET', 'HEAD'].includes(req.method)) return json(res, 200, path === metadataPath ? metadata : protectedResource)
    if (approval && req.method === 'GET') {
      if (req.url.length > 4096) return fail(res)
      return authorize(res, ctx, new URL(req.url, origin))
    }
    if (discovery || req.method !== 'POST') {
      res.setHeader('Allow', discovery ? 'GET, HEAD' : approval ? 'GET, POST' : 'POST')
      return fail(res, 'invalid_request', 405)
    }
    if ((approval || req.headers.origin !== undefined) && req.headers.origin !== origin ||
      req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return fail(res, 'access_denied', 403)
    if (req.url !== path || req.headers.authorization !== undefined) return fail(res)
    const registering = path === '/oauth/register'
    const type = (req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase()
    if (type !== (registering ? 'application/json' : formType)) return fail(res, 'invalid_request', 415)
    let input
    try {
      const raw = (await ctx.body(8192)).toString('utf8')
      input = registering ? JSON.parse(raw) : parseParams(raw)
    } catch {
      return fail(res)
    }
    if (!input || input.client_secret !== undefined) return fail(res)
    if (registering) return register(res, input)
    if (approval) return consent(res, ctx.user, input)
    return path === '/oauth/token' ? token(res, input) : revoke(res, input)
  }

  function authenticate(token) {
    if (typeof token !== 'string' || !opaque.test(token)) return null
    const row = db.prepare('SELECT user_id FROM grants WHERE access_hash=? AND resource=? AND access_expires>?')
      .get(hash(token), resource, now())
    return row && isEnabled(row.user_id) ? row.user_id : null
  }

  function challenge(res) {
    res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${origin}${protectedPath}/mcp", scope="mcp"`)
  }

  function revokeUser(userId) {
    for (const [key, item] of pending) if (item.userId === userId) pending.delete(key)
    db.prepare('DELETE FROM grants WHERE user_id=?').run(userId)
  }

  return { handle, authenticate, challenge, revokeUser, close: () => db.close() }
}
