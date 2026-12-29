import { start } from './service.mjs'
import { makeServer } from './mcp.mjs'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
const args = process.argv.slice(2)
const stdio = args.includes('--stdio')
const home = args.find((a) => a.startsWith('--data='))?.slice(7) || resolve(homedir(), stdio ? '.huaye-web' : '.huaye')
const port = Number(args.find((a) => a.startsWith('--port='))?.slice(7) || (stdio ? 0 : 41866))
const editorOrigin = args.find((a) => a.startsWith('--editor-origin='))?.slice('--editor-origin='.length)
const reference = args.includes('--reference')
const workerSocket = args.find((a) => a.startsWith('--worker-socket='))?.slice('--worker-socket='.length)
async function run() {
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const app = await start({
    port,
    editorOrigin,
    reference,
    workerSocket,
    filename: resolve(home, 'boards.db'),
    html: readFileSync(new URL('huaye.html', import.meta.url)),
  })
  if (stdio) {
    // stdout 仅供 MCP 协议使用。浏览器编辑地址由画布工具返回。
    const context = app.localMcp()
    let session
    const mcp = makeServer({
      ...context,
      cursor: (...args) => {
        session ??= context.presence.register(mcp.server.getClientVersion()?.name)
        context.presence.move(session, ...args)
      },
    })
    let closed = false
    const stop = () => {
      if (closed) return
      closed = true
      void mcp.close()
      app.close()
    }
    process.stdin.once('end', stop)
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, stop)
    await mcp.connect(new StdioServerTransport())
    return
  }
  console.log(
    '画页  ' +
      app.base +
      '/\nMCP   ' +
      app.base +
      '/mcp\n设计库  ' +
      home +
      (reference ? '\n网页采集已开启。仅在本机采集可信网页，请勿转发此端口。' : '') +
      '\n保持此窗口打开。按 Ctrl+C 退出。',
  )
  if (args.includes('--open')) {
    const cmd =
      process.platform === 'win32'
        ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
        : process.platform === 'darwin'
          ? ['open']
          : ['xdg-open']
    const proc = spawn(cmd[0], [...cmd.slice(1), app.base + '/'], { detached: true, stdio: 'ignore' })
    proc.on('error', () => console.log('请手动打开上方地址'))
    proc.unref()
  }
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => app.close())
}
run().catch((e) => {
  console.error(e.code === 'EADDRINUSE' ? '端口已占用，请确认是否已启动服务' : e.message)
  process.exitCode = 1
})
