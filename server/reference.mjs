import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { command } from './reference-protocol.mjs'
import { remoteBrowser } from './reference-remote.mjs'
import { CanvasError, ensure } from './store.mjs'

// 服务打包为项目根目录的 start.mjs，脚本始终相对该入口定位。
const script = new URL('scripts/browser-session.mjs', import.meta.url)

export function createReferenceBrowser(filename, onStop, socketPath) {
  if (socketPath !== undefined) return remoteBrowser(filename, onStop, socketPath)
  let active
  let busy = false
  let disposed = false

  function stop(reason = '浏览器会话已关闭，请重新打开网页') {
    const current = active
    if (!current) return
    active = undefined
    clearTimeout(current.idle)
    onStop?.()
    current.reply?.({ error: reason })
    const { child } = current
    if (child.connected) child.disconnect()
    // 先让子进程在断开 IPC 时关闭浏览器。仅在子进程无响应时强制终止。
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000).unref()
    return current.closed.finally(() => clearTimeout(timer))
  }

  function launch({ width, height }) {
    const child = fork(script, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    const current = { child, session: randomUUID(), width, height }
    active = current
    const onFailure = () => {
      if (active === current) void stop('浏览器进程已退出，请检查安装包和浏览器依赖后重新打开网页')
    }
    child.on('error', onFailure)
    child.once('disconnect', onFailure)
    child.on('message', (data) => current.reply?.(data))
    current.closed = new Promise((done) => {
      const finish = () => {
        done()
        onFailure()
      }
      // 主动断开 IPC 后可能只有 exit，启动失败时则可能只有 close。
      child.once('exit', finish)
      child.once('close', finish)
    })
  }

  async function request(body) {
    const parsed = command.safeParse(body)
    ensure(
      parsed.success,
      body?.action === 'open'
        ? '请提供网页地址、整数宽度（100–3840）和高度（80–3840）'
        : '浏览器操作或参数无效，请重新打开网页后重试',
    )
    ensure(!busy, '浏览器正在处理上一次操作，请稍后重试')
    busy = true
    try {
      const { session: id, ...op } = parsed.data
      if (op.action === 'open') {
        ensure(op.width * op.height <= 8_300_000, '视口超过 830 万像素，请缩小宽度或高度')
        const url = URL.parse(op.url)
        ensure(
          url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password,
          '请输入不含用户名和密码的 HTTP 或 HTTPS 网页地址',
        )
        op.url = url.href
        await stop()
        ensure(!disposed, '服务已关闭')
        launch(op)
      } else {
        ensure(active && active.session === id, '浏览器会话已过期或已被替换，请重新打开网页')
        if (op.action === 'close') {
          await stop()
          return { session: id, closed: true }
        }
        if (op.action === 'click') ensure(op.x < active.width && op.y < active.height, '请在网页视口内点击')
        if (op.action === 'capture') op.dir = resolve(dirname(filename), 'references', randomUUID())
      }
      const current = active
      clearTimeout(current.idle)
      const answer = await new Promise((done) => {
        const timer = setTimeout(() => stop('网页操作超过 60 秒，请检查网络并重新打开网页'), 60_000)
        current.reply = (data) => {
          clearTimeout(timer)
          current.reply = undefined
          done(data)
        }
        current.child.send(op, (error) => {
          if (error && active === current) void stop('无法连接浏览器，请重新打开网页')
        })
      })
      if (active === current) current.idle = setTimeout(() => stop(), 5 * 60_000).unref()
      if (!answer?.result || typeof answer.result !== 'object' || answer.error) {
        if (op.action === 'open') await stop()
        throw new CanvasError(
          typeof answer?.error === 'string'
            ? answer.error.slice(0, 300)
            : '浏览器未返回有效结果，请重新打开网页',
        )
      }
      return { ...answer.result, session: current.session, dir: op.dir }
    } finally {
      busy = false
    }
  }

  return {
    request,
    isActive: (id) => !!active && active.session === id,
    close() {
      disposed = true
      return stop()
    },
  }
}
