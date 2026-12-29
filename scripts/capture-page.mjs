import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { existsSync } from 'node:fs'
import { mkdir, readFile, statfs, writeFile } from 'node:fs/promises'
import { get as httpGet, request } from 'node:http'
import { get as httpsGet } from 'node:https'
import { BlockList } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'

const usage =
  '用法：node "scripts/capture-page.mjs" "https://example.com" --out "新目录" [--width 1440 --height 900 --browser "Chrome 路径"]'
const formats = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
  ['image/gif', 'gif'],
  ['image/svg+xml', 'svg.txt'],
  ['image/x-icon', 'ico'],
  ['font/woff2', 'woff2'],
  ['font/woff', 'woff'],
  ['font/ttf', 'ttf'],
  ['font/otf', 'otf'],
  ['application/font-woff', 'woff'],
  ['application/x-font-ttf', 'ttf'],
  ['text/css', 'css.txt'],
  ['text/javascript', 'js.txt'],
  ['application/javascript', 'js.txt'],
])
const decoders = new Map([
  ['gzip', gunzipSync],
  ['br', brotliDecompressSync],
  ['deflate', inflateSync],
])

export function webAddress(value) {
  const url = URL.parse(value)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
  return url
}

const reserved = new BlockList()
for (const subnet of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '168.63.129.16/32',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '3fff::/20',
]) {
  const [ip, prefix] = subnet.split('/')
  reserved.addSubnet(ip, Number(prefix), ip.includes(':') ? 'ipv6' : 'ipv4')
}

function isPublicIP({ address, family }) {
  return (
    (family === 4 || (family === 6 && /^[23][\da-f]{3}:/i.test(address))) &&
    !reserved.check(address, family === 6 ? 'ipv6' : 'ipv4')
  )
}

// URL 已由 WHATWG 解析器规范化，显式默认端口会被移除。DNS 返回的所有地址仍须逐个校验。
export function publicAddress(url) {
  if (!url || !webAddress(url.href) || url.port || url.href.length > 8192) return false
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '')
  if (host.includes(':')) return isPublicIP({ address: host, family: 6 })
  if (/^[\d.]+$/.test(host)) return isPublicIP({ address: host, family: 4 })
  return host.includes('.') && !/(?:^|\.)(?:localhost|local|internal|home\.arpa)$/i.test(host)
}

// 仅本机模式传入起始源。公网抓取器逐跳验证目的地并固定建连 IP，禁止二次解析和混合内外网结果。
export async function load(url, origin, headers, budget) {
  for (let hop = 0; hop < 6 && url; hop++) {
    if (++budget.count > 320 || budget.bytes > 64_000_000) return
    if (!origin && !publicAddress(url)) return
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const addresses = await lookup(host, { all: true, order: 'ipv4first' })
    if (!origin && !addresses.every(isPublicIP)) return
    const local = url.origin === origin && ['localhost', '127.0.0.1', '::1'].includes(host)
    const address = addresses.find(local ? (ip) => ['127.0.0.1', '::1'].includes(ip.address) : isPublicIP)
    if (!address) return
    const get = url.protocol === 'https:' ? httpsGet : httpGet
    const response = await new Promise((ok, fail) => {
      get(
        url,
        {
          headers,
          agent: false,
          signal: AbortSignal.timeout(10000),
          family: address.family,
          lookup: (_host, _options, callback) => callback(null, address.address, address.family),
        },
        ok,
      ).on('error', fail)
    })
    const { location } = response.headers
    if (response.statusCode >= 300 && response.statusCode < 400) {
      response.destroy()
      if (!location) return
      url = webAddress(new URL(location, url).href)
      continue
    }
    if (response.statusCode !== 200 || Number(response.headers['content-length']) > 8_000_000) {
      response.destroy()
      return
    }
    const parts = []
    let size = 0
    for await (const chunk of response) {
      size += chunk.length
      budget.bytes += chunk.length
      if (size > 8_000_000 || budget.bytes > 64_000_000) return
      parts.push(chunk)
    }
    let body = Buffer.concat(parts)
    const encoding = response.headers['content-encoding']
    if (encoding && encoding !== 'identity') {
      const decode = decoders.get(encoding)
      if (!decode) return
      body = decode(body, { maxOutputLength: 8_000_000 })
      budget.bytes += Math.max(0, body.length - size)
      if (budget.bytes > 64_000_000) return
    }
    return { url, body, headers: response.headers }
  }
}

// 断网容器只向专用抓取器发送 URL 和 Accept，不转发页面提供的凭据、代理或目标地址。
async function fetchThroughSocket(socketPath, url, accept, budget) {
  if (!publicAddress(url) || ++budget.count > 320 || budget.bytes >= 64_000_000) return
  const response = await new Promise((ok, fail) => {
    request(
      {
        socketPath,
        path: '/fetch',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        agent: false,
      },
      ok,
    )
      .on('error', fail)
      .end(JSON.stringify({ url: url.href, accept: accept.slice(0, 1024) }))
  })
  if (response.statusCode !== 200) {
    response.destroy()
    return
  }
  const parts = []
  let size = 0
  for await (const chunk of response) {
    if ((size += chunk.length) > 11_000_000) return
    parts.push(chunk)
  }
  const result = JSON.parse(Buffer.concat(parts).toString())
  const final = webAddress(result.url)
  if (!publicAddress(final) || typeof result.body !== 'string') return
  const body = Buffer.from(result.body, 'base64')
  budget.bytes += body.length
  if (body.length > 8_000_000 || budget.bytes > 64_000_000) return
  return { url: final, body, headers: result.headers }
}

export async function launch(executablePath, isolated) {
  const { chromium } = await import('playwright-core').catch(() => {
    throw Error('需要项目中的 playwright-core，请先在画页源码目录安装开发依赖。')
  })
  // 拦截器之外的浏览器请求统一走不可用代理，防止弹窗、重定向等绕过同源和 IP 检查。
  const args = [
    '--proxy-server=http://127.0.0.1:1',
    '--proxy-bypass-list=<-loopback>',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ]
  if (isolated)
    args.push('--host-resolver-rules=MAP * ~NOTFOUND', '--disable-quic', '--renderer-process-limit=3')
  // 大视口和并行会话会产生较多临时像素缓冲。Linux 共享内存充足时用 Chromium 原生路径。
  const shm = process.platform === 'linux' && (await statfs('/dev/shm').catch(() => null))
  const options = {
    args,
    ...(isolated && { chromiumSandbox: isolated.chromiumSandbox !== false, timeout: 15000 }),
    ignoreDefaultArgs: shm && shm.bavail * shm.bsize >= 512 * 1024 * 1024 ? ['--disable-dev-shm-usage'] : [],
  }
  try {
    return await chromium.launch({ executablePath, ...options })
  } catch {
    if (executablePath) throw Error('无法启动指定的浏览器，请检查 --browser 路径。')
  }
  const paths = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map((p) => join(p, 'Google/Chrome/Application/chrome.exe')),
  ]
  const local = paths.find(existsSync)
  if (!local) throw Error('未找到 Chrome / Chromium，请用 --browser 指定可执行文件路径。')
  return chromium.launch({ executablePath: local, ...options })
}

// 在隔离页面中采样。只读取元素直接包含的文字，避免重复整棵子树或读取表单值。
function measure() {
  const keys = [
    'display',
    'position',
    'zIndex',
    'flexDirection',
    'alignItems',
    'justifyContent',
    'gap',
    'gridTemplateColumns',
    'padding',
    'margin',
    'backgroundColor',
    'color',
    'opacity',
    'border',
    'borderRadius',
    'boxShadow',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'lineHeight',
    'letterSpacing',
    'textAlign',
    'textDecoration',
    'whiteSpace',
    'objectFit',
    'objectPosition',
    'transform',
    'overflow',
    'boxSizing',
    'backgroundPosition',
    'backgroundSize',
    'backgroundRepeat',
  ]
  const elements = []
  const result = {
    viewport: { width: innerWidth, height: innerHeight },
    background: [document.documentElement, document.body].map((el) => getComputedStyle(el).backgroundColor),
    pageSize: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    scrollX,
    scrollY,
    elements,
  }
  const ids = new Map()
  const selectors = new Map([[document.body, 'body']])
  const selectorFor = (el) => {
    if (selectors.has(el)) return selectors.get(el)
    const parent = el.parentElement
    const position = Array.prototype.indexOf.call(parent.children, el) + 1
    const selector = selectorFor(parent) + ' > ' + el.localName + ':nth-child(' + position + ')'
    selectors.set(el, selector)
    return selector
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
  let visited = 0
  for (let el = walker.currentNode; el; el = walker.nextNode()) {
    if (++visited > 20000 || elements.length >= 1500) return { ...result, truncated: true }
    const { x, y, width, height } = el.getBoundingClientRect()
    if (!width || !height || x >= innerWidth || y >= innerHeight || x + width <= 0 || y + height <= 0)
      continue
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
    const id = 'e' + (elements.length + 1)
    ids.set(el, id)
    let ancestor = el.parentElement
    while (ancestor && !ids.has(ancestor)) ancestor = ancestor.parentElement
    const tag = el.localName
    const node = {
      id,
      parent: ids.get(ancestor) ?? null,
      tag,
      selector: selectorFor(el).slice(0, 1500),
      x,
      y,
      width,
      height,
    }
    node.attributes = {}
    for (const key of ['id', 'class', 'role', 'alt']) {
      const value = el.getAttribute(key)
      if (value) node.attributes[key] = value.slice(0, 300)
    }
    if (!el.closest('input,textarea,select,[contenteditable]')) {
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join('')
        .trim()
        .slice(0, 600)
      if (text) node.text = text
    }
    if (tag === 'img') {
      const src = URL.parse(el.currentSrc)
      if (src && ['http:', 'https:'].includes(src.protocol)) node.src = src.origin + src.pathname
    }
    const style = getComputedStyle(el)
    node.style = Object.fromEntries(keys.map((k) => [k, style[k].slice(0, 180)]))
    const background = style.backgroundImage
    if (/^(linear|radial|conic)-gradient\(/.test(background) && !background.includes('url('))
      node.style.backgroundImage = background.slice(0, 512)
    const image = URL.parse(background.match(/^url\("([^"]+)"\)$/)?.[1] ?? '')
    if (image && ['http:', 'https:'].includes(image.protocol))
      node.backgroundSrc = image.origin + image.pathname
    elements.push(node)
  }
  return { ...result, truncated: false }
}

// 另存渲染后的语义结构，避免把事件处理器、表单值、内嵌脚本或请求参数交给 Agent。
function visibleMarkup(elements) {
  const root = document.createElement('div')
  const parents = new Map()
  for (const { id, parent, tag, text, attributes } of elements) {
    if (
      !/^[a-z][a-z0-9]*$/.test(tag) ||
      ['script', 'style', 'template', 'iframe', 'object', 'embed'].includes(tag)
    )
      continue
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
    node.dataset.ref = id
    if (text) node.textContent = text
    ;(parents.get(parent) || root).append(node)
    parents.set(id, node)
  }
  return root.innerHTML
}

async function saveAssets(requests, write) {
  const assets = []
  const known = new Map()
  let bytes = 0
  for (const request of requests) {
    const url = webAddress(request.url())
    const response = await request.response()
    if (!url || !response?.ok()) continue
    const headers = response.headers()
    const type = headers['content-type']?.split(';')[0].trim().toLowerCase()
    const ext = formats.get(type)
    if (!ext || Number(headers['content-length']) > 5_000_000) continue
    if (/^\/(?:api|graphql)(?:\/|$)/i.test(url.pathname)) continue
    if (ext === 'js.txt' && !/\.m?js$/i.test(url.pathname)) continue
    if (ext === 'css.txt' && !/\.css$/i.test(url.pathname)) continue
    const data = await response.body().catch(() => null)
    if (!data?.length || data.length > 5_000_000) continue
    const sha256 = createHash('sha256').update(data).digest('hex')
    if (!known.has(sha256)) {
      if (bytes + data.length > 32_000_000) continue
      const file = 'assets/' + sha256 + '.' + ext
      await write(file, data)
      bytes += data.length
      known.set(sha256, file)
    }
    assets.push({ file: known.get(sha256), url: url.origin + url.pathname, type, bytes: data.length, sha256 })
  }
  return assets
}

// 不传递请求的 Cookie、Authorization 和响应的 Set-Cookie。浏览器只收到已检查的内容。
async function intercept(page, origin, fetchSocket) {
  const budget = { count: 0, bytes: 0 }
  const context = page.context()
  context.on('page', (popup) => void popup.close().catch(() => {}))
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', async (route) => {
    const req = route.request()
    try {
      if (req.method() !== 'GET' || req.frame() !== page.mainFrame() || req.resourceType() === 'media')
        return await route.abort()
      const { accept, 'user-agent': userAgent } = req.headers()
      const url = webAddress(req.url())
      const data = fetchSocket
        ? await fetchThroughSocket(fetchSocket, url, accept || '*/*', budget)
        : await load(
            url,
            origin,
            {
              accept: accept || '*/*',
              'user-agent': userAgent || 'Chrome',
              'accept-encoding': 'identity',
            },
            budget,
          )
      if (!data) return await route.abort()
      // 由浏览器按新 URL 重新导航，避免把跳转后的页面呈现在旧来源下。
      if (req.isNavigationRequest() && req.url() !== data.url.href) {
        const target = JSON.stringify(data.url.href).replaceAll('<', '\\u003c')
        return await route.fulfill({
          contentType: 'text/html',
          body: '<script>location.replace(' + target + ')</script>',
        })
      }
      const headers = {}
      for (const key of ['content-type', 'access-control-allow-origin', 'content-security-policy'])
        if (data.headers[key]) headers[key] = data.headers[key]
      await route.fulfill({ headers, body: data.body })
    } catch {
      await route.abort().catch(() => {})
    }
  })
}

async function settle(page) {
  await page.evaluate(async () => {
    const images = [...document.images].filter((img) => {
      const r = img.getBoundingClientRect()
      return r.top < innerHeight && r.left < innerWidth && r.right > 0 && r.bottom > 0
    })
    await Promise.race([
      Promise.allSettled([document.fonts.ready, ...images.map((img) => img.decode())]),
      new Promise((done) => setTimeout(done, 5000)),
    ])
  })
}

export async function openBrowser({
  url,
  width = 1440,
  height = 900,
  browser: executablePath,
  onPage,
  isolated,
}) {
  const start = webAddress(url)
  if (!start) throw Error('请输入无账户密码的 HTTP(S) 网页地址。')
  if (isolated && !publicAddress(start)) throw Error('仅支持公网 HTTP 或 HTTPS 网页的默认端口。')
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 100 ||
    width > 3840 ||
    height < 80 ||
    height > 3840 ||
    width * height > 8_300_000
  )
    throw Error('视口宽度需在 100 至 3840，高度 80 至 3840，面积不超过 830 万像素。')
  const browser = await launch(executablePath, isolated)
  try {
    isolated?.onBrowser?.(browser)
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      acceptDownloads: false,
      serviceWorkers: 'block',
    })
    await intercept(page, isolated ? null : start.origin, isolated?.fetchSocket)
    const requests = []
    let seen = 0
    page.on('requestfinished', (req) => {
      if (!['image', 'font', 'script', 'stylesheet'].includes(req.resourceType())) return
      if (++seen <= 128) requests.push(req)
    })
    await onPage?.(page)
    const response = await page.goto(start.href, { waitUntil: 'load', timeout: 25000 }).catch(() => null)
    if (!response?.ok() || !webAddress(page.url())) throw Error('页面加载失败，请检查地址和访问权限。')
    await settle(page)
    const layout = () => page.evaluate(measure)
    const screenshot = () =>
      page.screenshot({
        caret: 'hide',
        animations: 'disabled',
        timeout: 10000,
        style:
          'input,textarea,select,[contenteditable],[contenteditable] * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }',
      })
    async function capture(out) {
      if (out && existsSync(out)) throw Error('输出路径已存在，请指定新的目录以保留原文件。')
      await settle(page)
      const final = webAddress(page.url())
      if (!final) throw Error('当前页面无法采集。')
      const png = await screenshot()
      const sample = await layout()
      const markup = await page.evaluate(visibleMarkup, sample.elements)
      const files = []
      const write = (name, data) => writeFile(join(out, name), data, { flag: 'wx' })
      if (out) {
        await mkdir(dirname(out), { recursive: true })
        await mkdir(out)
        await mkdir(join(out, 'assets'))
        await write('reference.png', png)
        await write('layout.json', JSON.stringify(sample, null, 2))
        await write('dom.html.txt', markup)
      }
      const total = seen
      const assets = await saveAssets(
        requests.slice(),
        out ? write : (file, data) => files.push({ file, data: data.toString('base64') }),
      )
      const manifest = {
        url: final.origin + final.pathname,
        viewport: sample.viewport,
        assets,
        skipped: total - assets.length,
      }
      if (out) await write('manifest.json', JSON.stringify(manifest, null, 2))
      return { layout: sample, manifest, png, pack: out ? undefined : { markup, files } }
    }
    return { page, layout, screenshot, capture, close: () => browser.close() }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// 还原和验收只在独立的离线页面执行，绝不把画布、素材或工具注入目标站。
export async function render(method, data, isolated) {
  const browser = await launch(undefined, isolated)
  const deadline = setTimeout(() => void browser.close().catch(() => {}), 25000)
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1, serviceWorkers: 'block' })
    page.once('crash', () => void browser.close().catch(() => {}))
    const html = await readFile(new URL('reference-runtime.html', import.meta.url))
    const origin = 'https://huaye.invalid/'
    await page.route('**/*', (route) =>
      route.request().url() === origin
        ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
        : route.abort(),
    )
    await page.context().routeWebSocket('**/*', (socket) => socket.close())
    await page.goto(origin)
    if (method === 'layers') return await page.evaluate((data) => window.huayeReference.layers(data), data)
    const { frame, assets, ...source } = data
    const viewport = { width: frame.width, height: frame.height }
    if (!Number.isInteger(frame.width) || !Number.isInteger(frame.height))
      throw Error('对比画框须使用整数像素宽高')
    await page.setViewportSize(viewport)
    await page.evaluate((data) => window.huayeReference.render(data), { frame, assets })
    // 与源网页使用同一套 Chromium 原生截图路径，避免 SVG 中转改变字体和边缘抗锯齿。
    const actual =
      'data:image/png;base64,' +
      (await page.screenshot({ caret: 'hide', animations: 'disabled' })).toString('base64')
    const result = await page.evaluate((data) => window.huayeReference.compare(data), {
      ...source,
      frame: viewport,
      actual,
    })
    return { ...result, actual }
  } catch (error) {
    if (!browser.isConnected()) throw Error('画框渲染中断或超时，请检查可用内存和临时磁盘空间')
    throw error
  } finally {
    clearTimeout(deadline)
    await browser.close()
  }
}

async function main() {
  const arg = { type: 'string' }
  const { values, positionals } = parseArgs({
    options: { out: arg, width: arg, height: arg, browser: arg, help: { type: 'boolean' } },
    allowPositionals: true,
  })
  if (values.help) return console.log(usage)
  if (positionals.length !== 1 || !values.out) throw Error(usage)
  const out = resolve(values.out)
  if (existsSync(out)) throw Error('输出路径已存在，请指定新的目录以保留原文件。')
  const ctx = await openBrowser({
    url: positionals[0],
    width: Number(values.width ?? 1440),
    height: Number(values.height ?? 900),
    browser: values.browser,
  })
  try {
    const { layout, manifest } = await ctx.capture(out)
    console.log(
      '采集完成',
      out,
      '· 可见元素',
      layout.elements.length,
      '· 静态资源',
      manifest.assets.length,
      '· 跳过',
      manifest.skipped,
    )
  } finally {
    await ctx.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((err) => {
    console.error(err.message)
    process.exitCode = 1
  })
