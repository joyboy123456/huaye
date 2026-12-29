import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { openBrowser } from './capture-page.mjs'

// 每个会话使用独立 Chromium 和请求记录。容器只返回内存中的采集包。
export function createSession(isolated) {
  let browser, launching
  let closed = false
  const network = []
  let errors = 0
  function publicPath(raw) {
    const url = URL.parse(raw)
    return url && ['https:', 'http:'].includes(url.protocol) ? url.origin + url.pathname : ''
  }

  function onPage(page) {
    function record(request, status) {
      const url = publicPath(request.url())
      if (url && network.length < 500) network.push({ url, type: request.resourceType(), status })
    }
    page.on('response', (r) => record(r.request(), r.status()))
    page.on('requestfailed', (request) => record(request, 'failed'))
    // 控制台可能包含令牌或用户内容，默认只保留错误数。
    page.on('pageerror', () => errors++)
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors++
    })
  }

  async function run({ action, url, width, height, x, y, delta, dir }) {
    if (action === 'open') {
      browser = await openBrowser({
        url,
        width,
        height,
        onPage,
        isolated: isolated && {
          ...isolated,
          onBrowser: (handle) => {
            launching = handle
            if (closed) void handle.close().catch(() => {})
          },
        },
      })
      launching = undefined
      if (closed) {
        await browser.close()
        throw Error('浏览器已关闭，请重新打开网址')
      }
    }
    if (!browser) throw Error('浏览器已关闭，请重新打开网址')
    const { page } = browser
    const navigation = { waitUntil: 'domcontentloaded', timeout: 15000 }
    if (action === 'back') await page.goBack(navigation)
    if (action === 'reload') await page.reload(navigation)
    if (action === 'click') await page.mouse.click(x, y)
    if (action === 'scroll') await page.mouse.wheel(0, delta)
    if (action !== 'open' && action !== 'capture') {
      await page.waitForTimeout(250)
      await page.waitForLoadState('domcontentloaded', { timeout: 12000 })
    }
    if (!publicPath(page.url())) throw Error('只能浏览 HTTP 或 HTTPS 网页，请重新打开网址')
    let layout, png, manifest, pack
    if (action === 'capture') {
      const result = await browser.capture(isolated ? undefined : dir)
      ;({ layout, png, manifest, pack } = result)
      if (!isolated)
        await writeFile(join(dir, 'activity.json'), JSON.stringify({ network, errors }, null, 2), {
          flag: 'wx',
        })
    } else {
      layout = await browser.layout()
      png = await browser.screenshot()
    }
    return {
      src: 'data:image/png;base64,' + png.toString('base64'),
      url: publicPath(page.url()),
      layout,
      network,
      errors,
      pack,
      assets: manifest?.assets,
      skipped: manifest?.skipped,
    }
  }

  return {
    run,
    async close() {
      closed = true
      await (browser || launching)?.close().catch(() => {})
    },
  }
}

if (process.send && basename(process.argv[1] ?? '') === 'browser-session.mjs') {
  const session = createSession()
  process.on('message', async (command) => {
    try {
      const result = await session.run(command)
      if (process.connected) process.send({ result })
    } catch (err) {
      const error = /^\p{Script=Han}/u.test(err.message)
        ? err.message.slice(0, 240)
        : '浏览器操作失败，请检查页面是否仍能访问，或重新打开网址'
      if (process.connected) process.send({ error })
    }
  })
  process.on('disconnect', async () => {
    await session.close()
    process.exit(0)
  })
}
