import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
export async function environment(home = mkdtempSync(join(tmpdir(), 'huaye-')), args = []) {
  const processHandle = spawn(process.execPath, ['start.mjs', '--port=0', '--data=' + home, ...args], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const reader = createInterface({ input: processHandle.stdout })
  const base = await new Promise((yes, no) => {
    processHandle.on('exit', () => no(Error('Server closed')))
    reader.on('line', (line) => {
      const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)
      if (url) yes(url[0])
    })
  })
  const clients = []
  async function connect() {
    const c = new Client({ name: 'huaye-test', version: '1' })
    await c.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp')))
    clients.push(c)
    const raw = (name, args) => c.callTool({ name: 'canvas_' + name, arguments: args })
    const call = async (name, args) => {
      const r = await raw(name, args)
      assert(!r.isError, r.content[0].text)
      return JSON.parse(r.content[0].text)
    }
    return { call, raw, tools: async () => c.listTools() }
  }
  const post = (kind, args, origin = base) =>
    fetch(base + '/api/' + kind, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'X-Huaye': 'canvas' },
      body: JSON.stringify(args),
    })
  return {
    base,
    connect,
    post,
    close: async () => {
      await Promise.all(clients.map((c) => c.close()))
      if (processHandle.exitCode === null) {
        const closed = new Promise((ok) => processHandle.once('exit', ok))
        processHandle.kill('SIGTERM')
        await closed
      }
    },
  }
}
