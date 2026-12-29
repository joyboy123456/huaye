import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createOAuth } from '../gateway/oauth.mjs'

const origin = 'https://example.test'
const resource = origin + '/mcp'
const redirect = 'http://127.0.0.1:41077/callback'
const scope = 'mcp offline_access'
const registration = {
  client_name: 'Codex',
  redirect_uris: [redirect],
  grant_types: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_method: 'none',
  response_types: ['code'],
  scope,
  application_type: 'native',
}

async function fixture(t, filename = ':memory:') {
  const state = { enabled: true, user: { id: '1', username: '原型设计' } }
  const oauth = createOAuth({ filename, origin, isEnabled: () => state.enabled })
  const server = createServer(async (req, res) => {
    if (req.url === '/mcp') {
      oauth.challenge(res)
      res.writeHead(401)
      return res.end()
    }
    const handled = await oauth.handle(req, res, {
      user: state.user,
      login: path => res.end(path),
      async body(limit) {
        const parts = []
        for await (const chunk of req) parts.push(chunk)
        const buf = Buffer.concat(parts)
        if (buf.length > limit) throw Error('size')
        return buf
      },
    })
    if (!handled) res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    oauth.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const request = (path, opts) => fetch(base + path, { redirect: 'manual', ...opts })
  const form = (path, data, headers = {}) => request(path, { method: 'POST', body: new URLSearchParams(data), headers })
  const register = (input = {}) => request('/oauth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...registration, ...input }),
  })
  const confirm = (csrf, decision = 'allow', headers = { origin }) => form('/oauth/authorize', { csrf, decision }, headers)
  const token = data => form('/oauth/token', data)

  async function client(config = {}) {
    const res = await register(config)
    assert.equal(res.status, 201)
    const { client_id, client_secret, token_endpoint_auth_method } = await res.json()
    assert.ok(client_id)
    assert.equal(client_secret, undefined)
    assert.equal(token_endpoint_auth_method, 'none')
    const verifier = randomBytes(32).toString('base64url')
    const fields = {
      response_type: 'code', client_id, state: 'state&iss=other#1', scope, resource, redirect_uri: redirect,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    }
    const path = (data = {}) => '/oauth/authorize?' + new URLSearchParams({ ...fields, ...data })
    async function approval(data) {
      const res = await request(path(data))
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('x-frame-options'), 'DENY')
      assert.equal(res.headers.get('referrer-policy'), 'same-origin')
      const html = await res.text()
      const csrf = html.match(/name="csrf" value="([^"]+)"/)?.[1]
      assert.ok(csrf)
      return { html, csrf }
    }
    async function code(data) {
      const { csrf } = await approval(data)
      const res = await confirm(csrf)
      assert.equal(res.status, 303)
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
      const destination = new URL(res.headers.get('location'))
      assert.equal(destination.origin + destination.pathname, data?.redirect_uri ?? redirect)
      assert.equal(destination.searchParams.get('iss'), origin)
      assert.equal(destination.searchParams.get('state'), fields.state)
      assert.equal(destination.searchParams.has('access_token'), false)
      return { grant_type: 'authorization_code', client_id, resource, code_verifier: verifier,
        redirect_uri: data?.redirect_uri ?? redirect, code: destination.searchParams.get('code') }
    }
    const refresh = (refresh_token, extra = {}) => token({ client_id, grant_type: 'refresh_token', refresh_token, ...extra })
    return { client_id, path, approval, code, refresh }
  }
  return { oauth, request, state, register, token, form, confirm, client }
}

test('MCP discovery advertises DCR, issuer-bound callbacks and the canonical resource', async t => {
  const { request } = await fixture(t)
  const res = await request('/mcp')
  assert.equal(res.status, 401)
  const path = '/.well-known/oauth-protected-resource'
  assert.equal(res.headers.get('www-authenticate'), `Bearer resource_metadata="${origin}${path}/mcp", scope="mcp"`)
  for (const url of [path, path + '/mcp']) {
    const data = await (await request(url)).json()
    assert.equal(data.resource, resource)
    assert.deepEqual(data.authorization_servers, [origin])
    assert.deepEqual(data.scopes_supported, ['mcp'])
    assert.deepEqual(data.bearer_methods_supported, ['header'])
  }
  const meta = await (await request('/.well-known/oauth-authorization-server')).json()
  assert.equal(meta.issuer, origin)
  assert.equal(meta.authorization_response_iss_parameter_supported, true)
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256'])
  assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none'])
  assert.equal(meta.registration_endpoint, origin + '/oauth/register')
  assert.equal((await request('/oauth/unknown')).status, 404)
  assert.equal((await request('/oauth/token')).status, 405)
  assert.equal((await request('/oauth/register', { method: 'POST', body: '{}' })).status, 415)
  assert.throws(() => createOAuth({ filename: ':memory:', origin: 'http://example.test' }))
})

test('DCR only accepts public clients and literal loopback callbacks, with bounded registration volume', async t => {
  const { register, client } = await fixture(t)
  for (const uri of [
    'https://example.org/callback', 'http://127.1:10/callback', 'http://2130706433:10/callback',
    'http://localhost.evil.test:10/callback', 'http://localhost@evil.test:10/callback',
    'http://a@127.0.0.1:10/callback', 'http://localhost:0/callback', 'http://localhost:65536/callback',
    'http://localhost:1234/path/../callback', redirect + '/other', redirect + '#test', redirect + '?next=abc',
  ]) {
    const res = await register({ redirect_uris: [uri] })
    assert.equal(res.status, 400, uri)
    assert.equal((await res.json()).error, 'invalid_redirect_uri')
  }
  for (const data of [{ redirect_uris: [] }, { token_endpoint_auth_method: 'client_secret_post' },
    { grant_types: ['password'] }, { scope: 'admin' }, { response_types: ['token'] }, { client_name: 'a\nb' }]) {
    assert.equal((await register(data)).status, 400)
  }
  const loopback = await client({ redirect_uris: ['http://127.0.0.1/callback'] })
  await loopback.approval()
  const local = await client({ redirect_uris: ['http://localhost:32111/callback'] })
  await local.approval({ redirect_uri: 'http://localhost:32111/callback' })
  for (let i = 2; i < 30; i++) assert.equal((await register()).status, 201)
  const limit = await register()
  assert.equal(limit.status, 429)
  assert.ok(limit.headers.get('retry-after'))
})

test('authorization validates the target before login, escapes untrusted names, and requires explicit same-origin consent', async t => {
  const { client, state, request, confirm } = await fixture(t)
  const { path, approval } = await client({ client_name: '<script>client</script>' })
  const user = state.user
  state.user = null
  for (const fields of [
    { client_id: 'other' }, { response_type: 'token' }, { state: '' }, { code_challenge_method: 'plain' },
    { code_challenge: 'bad' }, { resource: '' }, { resource: origin }, { scope: 'admin' },
    { redirect_uri: 'http://localhost:41077/callback' }, { redirect_uri: redirect + '#bad' },
  ]) {
    const res = await request(path(fields))
    assert.equal(res.status, 400)
    assert.equal(res.headers.has('location'), false)
  }
  assert.equal((await request(path() + '&state=other')).status, 400)
  assert.equal(await (await request(path())).text(), path())
  state.user = user
  const { csrf, html } = await approval()
  assert.ok(html.includes(user.username) && html.includes(scope) && html.includes(redirect))
  assert.ok(html.includes('&lt;script&gt;client&lt;/script&gt;') && !html.includes('<script>'))
  assert.equal((await confirm(csrf, 'allow', {})).status, 403)
  assert.equal((await confirm(csrf, 'allow', { origin: 'https://evil.test' })).status, 403)
  assert.equal((await confirm(csrf, 'allow', { origin, 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await confirm('wrong')).status, 403)
  state.user = { id: 'other', username: '访客' }
  assert.equal((await confirm(csrf)).status, 403)
  state.user = user
  const denied = await confirm(csrf, 'deny')
  assert.equal(denied.status, 303)
  const params = new URL(denied.headers.get('location')).searchParams
  assert.equal(params.get('error'), 'access_denied')
  assert.equal(params.get('iss'), origin)
  assert.equal(params.get('state'), 'state&iss=other#1')
  assert.equal(params.has('code'), false)
  assert.equal((await confirm(csrf)).status, 403)
})

test('PKCE exchange binds client, callback and resource, single-use codes cannot mint another grant', async t => {
  const { oauth, client, token } = await fixture(t)
  const { code } = await client()
  const input = await code()
  for (const invalid of [
    { client_id: 'other' }, { code_verifier: 'a'.repeat(43) }, { redirect_uri: 'http://127.0.0.1:1234/callback' },
    { resource: origin }, { resource: '' }, { scope: 'admin' },
  ]) assert.equal((await token({ ...input, ...invalid })).status, 400)
  const res = await token(input)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const grant = await res.json()
  assert.equal(grant.expires_in, 3600)
  assert.equal(grant.token_type, 'Bearer')
  assert.equal(oauth.authenticate(grant.access_token), '1')
  assert.equal(oauth.authenticate(grant.refresh_token), null)
  assert.equal(oauth.authenticate(input.code), null)
  assert.equal((await token(input)).status, 400)
  assert.equal(oauth.authenticate(grant.access_token), null)
  const short = await (await token(await code({ scope: 'mcp' }))).json()
  assert.equal(short.refresh_token, undefined)
  assert.equal(oauth.authenticate(short.access_token), '1')
})

test('refresh rotates both credentials, detects replay and permits revocation by either current token', async t => {
  const { oauth, client, token, form } = await fixture(t)
  const { client_id, code, refresh } = await client()
  const grant = await (await token(await code())).json()
  for (const override of [{ client_id: 'other' }, { resource: origin }, { scope: 'mcp admin' }]) {
    assert.equal((await refresh(grant.refresh_token, override)).status, 400)
  }
  const next = await (await refresh(grant.refresh_token, { resource })).json()
  assert.notEqual(grant.refresh_token, next.refresh_token)
  assert.equal(oauth.authenticate(grant.access_token), null)
  assert.equal(oauth.authenticate(next.access_token), '1')
  const latest = await (await refresh(next.refresh_token)).json()
  assert.equal(oauth.authenticate(latest.access_token), '1')
  assert.equal((await refresh(grant.refresh_token)).status, 400)
  assert.equal(oauth.authenticate(latest.access_token), null)
  assert.equal((await refresh(latest.refresh_token)).status, 400)
  for (const key of ['access_token', 'refresh_token']) {
    const active = await (await token(await code())).json()
    await form('/oauth/revoke', { client_id: 'other', token: active[key] })
    assert.equal(oauth.authenticate(active.access_token), '1')
    const res = await form('/oauth/revoke', { client_id, token: active[key] })
    assert.equal(res.status, 200)
    assert.equal(oauth.authenticate(active.access_token), null)
    assert.equal((await refresh(active.refresh_token)).status, 400)
  }
})

test('disabling MCP blocks all stages and user revocation invalidates pending and issued credentials', async t => {
  const { oauth, client, token, request, state, confirm } = await fixture(t)
  const { path, approval, code, refresh } = await client()
  const grant = await (await token(await code())).json()
  const pendingCode = await code()
  const { csrf } = await approval()
  state.enabled = false
  assert.equal((await request(path())).status, 403)
  assert.equal((await confirm(csrf)).status, 403)
  assert.equal((await token(pendingCode)).status, 400)
  assert.equal((await refresh(grant.refresh_token)).status, 400)
  assert.equal(oauth.authenticate(grant.access_token), null)
  oauth.revokeUser('1')
  state.enabled = true
  assert.equal((await confirm(csrf)).status, 403)
  assert.equal((await token(pendingCode)).status, 400)
  assert.equal((await refresh(grant.refresh_token)).status, 400)
  assert.equal(oauth.authenticate(grant.access_token), null)
})

test('consent, codes, access and absolute offline grants expire, rotation never extends consent', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { oauth, client, token, confirm } = await fixture(t)
  const { approval, code, refresh } = await client()
  const grant = await (await token(await code())).json()
  const { csrf } = await approval()
  const pendingCode = await code()
  t.mock.timers.tick(120000)
  assert.equal((await token(pendingCode)).status, 400)
  t.mock.timers.tick(480000)
  assert.equal((await confirm(csrf)).status, 403)
  t.mock.timers.tick(3000000)
  assert.equal(oauth.authenticate(grant.access_token), null)
  t.mock.timers.tick((30 * 86400 - 3600 - 10) * 1000)
  const last = await (await refresh(grant.refresh_token)).json()
  assert.equal(last.expires_in, 10)
  t.mock.timers.tick(10000)
  assert.equal(oauth.authenticate(last.access_token), null)
  assert.equal((await refresh(last.refresh_token)).status, 400)
})

test('persistent grants store digests only and cannot cross resource origins', async t => {
  const filename = join(mkdtempSync(join(tmpdir(), 'huaye-oauth-')), 'oauth.db')
  const { client, token } = await fixture(t, filename)
  const { code } = await client()
  const input = await code()
  const grant = await (await token(input)).json()
  const bytes = readFileSync(filename)
  for (const value of [input.code, input.code_verifier, grant.access_token, grant.refresh_token]) {
    assert.equal(bytes.includes(value), false)
  }
  const other = createOAuth({ filename, origin: 'https://other.test' })
  const same = createOAuth({ filename, origin })
  t.after(() => { other.close(); same.close() })
  assert.equal(other.authenticate(grant.access_token), null)
  assert.equal(same.authenticate(grant.access_token), '1')
})
