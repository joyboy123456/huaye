import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { dirname, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { command, idleMillis, readJson, renderBytes, replyBytes } from './reference-protocol.mjs'
import { CanvasError, ensure } from './store.mjs'

// 只允许连接启动时指定的 Unix socket。不可用时直接报错，画布进程绝不回退到本机 Chromium。
export async function callWorker(socketPath, path, data) {
  ensure(typeof socketPath === 'string' && isAbsolute(socketPath), '未指定隔离浏览器地址')
  const body = JSON.stringify(data)
  ensure(Buffer.byteLength(body) <= renderBytes, '参考图或画框过大，请缩小视口后重试')
  try {
    const response = await new Promise((ok, fail) => {
      request(
        {
          socketPath,
          path,
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(65_000),
          agent: false,
        },
        ok,
      )
        .on('error', fail)
        .end(body)
    })
    let result
    try {
      result = await readJson(response, replyBytes)
    } finally {
      response.destroy()
    }
    ensure(
      response.statusCode === 200 && result && typeof result === 'object',
      typeof result?.error === 'string' ? result.error.slice(0, 160) : '浏览器操作失败',
    )
    return result
  } catch (error) {
    if (error instanceof CanvasError) throw error
    throw new CanvasError('隔离浏览器不可用或已超时，请稍后重试')
  }
}

const assetFile = /^assets\/([a-f\d]{64})\.(?:png|jpg|webp|avif|gif|ico|woff2?|ttf|otf|(?:css|js|svg)\.txt)$/
const hash = (data) => createHash('sha256').update(data).digest('hex')
const invalid = '参考包数据无效，请重新采集'
// 只向画布发送约定字段，忽略容器返回的任何路径、采集 ID 或其他元数据。
const snapshot = z.object({
  session: z.string().uuid(),
  url: z.string(),
  src: z.string().startsWith('data:image/png;base64,iVBORw0KGgo'),
  layout: z.looseObject({ elements: z.array(z.unknown()).max(1500) }),
  network: z.array(z.unknown()).max(500),
  errors: z.number().int().nonnegative(),
  assets: z.array(z.unknown()).max(128).optional(),
  skipped: z.number().int().nonnegative().optional(),
})

// 先校验完整清单和散列，再写入画布进程生成的新目录。网页 URL 和外部路径不参与文件名拼接。
async function saveCapture(filename, { src, layout, url, network, errors, assets, skipped }, pack) {
  ensure(typeof pack?.markup === 'string' && Array.isArray(pack.files) && pack.files.length <= 128, invalid)
  ensure(assets && new Set(assets.map((asset) => asset.file)).size === pack.files.length, invalid)
  const files = new Map()
  let total = 0
  for (const { file, data } of pack.files) {
    const match = typeof file === 'string' && file.match(assetFile)
    ensure(match && typeof data === 'string' && !files.has(file), invalid)
    const bytes = Buffer.from(data, 'base64')
    total += bytes.length
    ensure(bytes.length <= 5_000_000 && total <= 32_000_000 && hash(bytes) === match[1], invalid)
    files.set(file, bytes)
  }
  for (const asset of assets) {
    ensure(
      files.has(asset.file) &&
        asset.sha256 === asset.file.match(assetFile)[1] &&
        asset.bytes === files.get(asset.file).length,
      invalid,
    )
  }
  const id = randomUUID()
  const dir = join(dirname(filename), 'references', id)
  const write = (name, data) => writeFile(join(dir, name), data, { flag: 'wx', mode: 0o600 })
  await mkdir(dirname(dir), { recursive: true, mode: 0o700 })
  await mkdir(dir, { mode: 0o700 })
  await mkdir(join(dir, 'assets'), { mode: 0o700 })
  await write('reference.png', Buffer.from(src.slice('data:image/png;base64,'.length), 'base64'))
  await write('layout.json', JSON.stringify(layout))
  await write('dom.html.txt', pack.markup)
  await write('activity.json', JSON.stringify({ network, errors }))
  for (const [file, bytes] of files) await write(file, bytes)
  await write('manifest.json', JSON.stringify({ url, viewport: layout.viewport, assets, skipped }))
  return id
}

export async function readAsset(filename, captureId, asset, offset) {
  const sha256 = typeof asset?.file === 'string' && asset.file.match(assetFile)?.[1]
  ensure(
    z.string().uuid().safeParse(captureId).success && sha256 && sha256 === asset.sha256,
    '静态资源不存在',
  )
  try {
    const data = await readFile(join(dirname(filename), 'references', captureId, asset.file))
    ensure(data.length <= 5_000_000 && hash(data) === asset.sha256, invalid)
    const value = data.toString('base64')
    ensure(offset <= value.length, 'offset 超过数据长度')
    const end = Math.min(offset + 12000, value.length)
    return {
      type: asset.type,
      encoding: 'base64',
      value: value.slice(offset, end),
      offset,
      nextOffset: end < value.length ? end : null,
      total: value.length,
    }
  } catch (error) {
    if (error instanceof CanvasError) throw error
    throw new CanvasError('静态资源读取失败，请重新采集')
  }
}

export function remoteBrowser(filename, onStop, socketPath) {
  const send = (data) => callWorker(socketPath, '/browser', data)
  let session, idle
  let busy = false
  let disposed = false
  function stop() {
    if (!session) return
    const id = session
    session = undefined
    clearTimeout(idle)
    onStop?.()
    return send({ action: 'close', session: id }).catch(() => {})
  }
  return {
    isActive: (id) => !!session && session === id,
    async request(body) {
      const parsed = command.safeParse(body)
      ensure(parsed.success, '浏览器操作或参数无效，请检查网页地址和视口')
      const op = parsed.data
      ensure(!busy && !disposed, '浏览器正忙或已关闭')
      busy = true
      try {
        if (op.action === 'open') await stop()
        else {
          ensure(session && op.session === session, '浏览器会话已过期或已被替换，请重新打开网页')
          if (op.action === 'close') {
            await stop()
            return { session: op.session, closed: true }
          }
        }
        clearTimeout(idle)
        ensure(!disposed, '服务已关闭')
        let page
        try {
          const result = await send(op)
          const parsedPage = snapshot.safeParse(result)
          ensure(parsedPage.success, invalid)
          page = parsedPage.data
          ensure(!session || session === page.session, invalid)
          session = page.session
          ensure(!disposed, '服务已关闭')
          if (op.action === 'capture') page.captureId = await saveCapture(filename, page, result.pack)
        } catch (error) {
          void stop()
          if (error instanceof CanvasError) throw error
          throw new CanvasError('保存参考包失败，请检查可用空间并重新采集')
        }
        idle = setTimeout(stop, idleMillis).unref()
        return page
      } finally {
        busy = false
      }
    },
    close() {
      disposed = true
      return stop()
    },
  }
}
