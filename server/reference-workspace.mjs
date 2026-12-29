import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { createReferenceBrowser } from './reference.mjs'
import { callWorker, readAsset } from './reference-remote.mjs'
import { CanvasError, ensure } from './store.mjs'

// 仅接收采集服务生成的 UUID。网页数据、资源地址和工具参数都不能指定磁盘路径。
async function savedCapture(filename, id) {
  ensure(/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id), '参考包 ID 无效')
  const dir = join(dirname(filename), 'references', id)
  const json = async (name) => JSON.parse(await readFile(join(dir, name), 'utf8'))
  try {
    const [png, layout, manifest, activity] = await Promise.all([
      readFile(join(dir, 'reference.png'), 'base64'),
      json('layout.json'),
      json('manifest.json'),
      json('activity.json'),
    ])
    return { ...manifest, ...activity, dir, captureId: id, layout, src: 'data:image/png;base64,' + png }
  } catch {
    throw new CanvasError('参考包不存在或不完整，请重新采集')
  }
}

export function referenceWorkspace(filename, socketPath) {
  // 独立于手动画布浏览器。各会话按随机 ID 隔离，超时后释放截图与元素树。
  const sessions = new Set()
  let rendering = false
  const find = (id) => {
    const run = [...sessions].find((entry) => entry.browser.isActive(id))
    ensure(run, '浏览器会话已关闭或过期，请重新打开网页或使用 captureId')
    return run
  }
  async function navigate(command) {
    const opening = command.action === 'open'
    if (opening) ensure(sessions.size < 3, '已有 3 个浏览器会话，请先关闭不用的会话')
    const run = opening
      ? { browser: createReferenceBrowser(filename, () => sessions.delete(run), socketPath) }
      : find(command.session)
    sessions.add(run)
    try {
      const page = await run.browser.request(command)
      if (page.closed) return page
      if (page.dir) page.captureId = basename(page.dir)
      run.page = page
      return page
    } finally {
      if (!run.browser.isActive(run.page?.session)) sessions.delete(run)
    }
  }
  async function read({ session, captureId }) {
    ensure(!!session !== !!captureId, '请提供 session 或 captureId 其中一个')
    const page = captureId ? await savedCapture(filename, captureId) : find(session).page
    if (socketPath !== undefined) delete page.dir
    return page
  }
  return {
    navigate,
    read,
    asset(page, sha256, offset) {
      const asset = page.assets?.find((entry) => entry.sha256 === sha256)
      return readAsset(filename, page.captureId, asset, offset)
    },
    async render(method, captureId, args) {
      ensure(!rendering, '上一张画框仍在渲染，请稍后重试')
      rendering = true
      try {
        const { src, layout } = await savedCapture(filename, captureId)
        if (socketPath !== undefined)
          return await callWorker(socketPath, '/render', { method, ...args, src, layout })
        const { render } = await import(new URL('scripts/capture-page.mjs', import.meta.url).href)
        return await render(method, { ...args, src, layout })
      } finally {
        rendering = false
      }
    },
    close() {
      for (const run of sessions) void run.browser.close()
      sessions.clear()
    },
  }
}
