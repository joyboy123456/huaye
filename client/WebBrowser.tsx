import { useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Globe,
  ImagePlus,
  MousePointer2,
  RefreshCw,
  ScanLine,
  X,
} from 'lucide-react'
import type { Frame } from '../shared/document'
import { authEnabled, friendly, request } from './workspace'
import { download } from './images'
import type { Reference } from './ReferenceBar'
import { subtree, webLayers, webRegion, type WebElement, type WebLayers, type WebLayout } from './webLayers'

type Page = {
  session: string
  url: string
  src: string
  layout: WebLayout & { scrollY: number; truncated: boolean }
  network: { url: string; type: string; status: number | string }[]
  errors: number
  dir?: string
  captureId?: string
  assets?: { url: string; file: string }[]
  skipped?: number
}
type Props = {
  frame?: Frame
  initial: Reference | null
  close: () => void
  attach: (image: Reference, create: boolean, layers?: WebLayers) => void
  component: (width: number, height: number, layers: WebLayers) => void
}
const enabled = document.documentElement.hasAttribute('data-huaye-reference')
const properties = {
  display: '布局',
  flexDirection: '方向',
  gap: '间距',
  padding: '内边距',
  margin: '外边距',
  backgroundColor: '背景',
  color: '文字色',
  fontFamily: '字体',
  fontSize: '字号',
  fontWeight: '字重',
  lineHeight: '行高',
  borderRadius: '圆角',
  border: '边框',
  boxShadow: '阴影',
}
function release(session: string) {
  if (session) void request('reference', { action: 'close', session }).catch(() => {})
}

export function WebBrowser({ frame, initial, close, attach, component }: Props) {
  const [url, setUrl] = useState(initial && /^https?:\/\//.test(initial.label) ? initial.label : '')
  const [width, setWidth] = useState(initial?.width || 1440)
  const [height, setHeight] = useState(initial?.height || 900)
  const [page, setPage] = useState<Page>()
  const [file, setFile] = useState(initial)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [inspect, setInspect] = useState(true)
  const [resources, setResources] = useState(false)
  const [selection, select] = useState<WebElement>()
  const [hover, setHover] = useState<WebElement>()
  const [copied, setCopied] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const session = useRef('')
  const mounted = useRef(true)
  const scrollTimer = useRef(0)
  const wheel = useRef(0)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(scrollTimer.current)
      release(session.current)
    }
  }, [])
  const elements = page?.layout.elements || []
  const parent = elements.find((n) => n.id === selection?.parent)
  const marked = hover || selection
  const reference: Reference | null = page
    ? {
        ...page.layout.viewport,
        label: page.url,
        src: page.src,
        dir: page.dir,
        captureId: page.captureId,
        count: page.assets?.length,
        elements: elements.length,
      }
    : file
  const matches = frame && reference && frame.width === reference.width && frame.height === reference.height

  async function browse(action: string, args: Record<string, unknown> = {}) {
    if (busy) return
    setBusy(action)
    setError('')
    setHover(undefined)
    clearTimeout(scrollTimer.current)
    wheel.current = 0
    try {
      const result: Page = await request(
        'reference',
        action === 'open' ? { action, url, width, height } : { action, session: session.current, ...args },
      )
      if (!mounted.current) return release(result.session)
      session.current = result.session
      setPage(result)
      setCopied(false)
      setFile(null)
      if (action === 'open' || action === 'back' || action === 'click') setUrl(result.url)
      select(
        action === 'capture'
          ? result.layout.elements.find((n) => n.selector === selection?.selector)
          : undefined,
      )
      if (action === 'capture') setResources(true)
    } catch (e) {
      setError(friendly(e))
    } finally {
      setBusy('')
    }
  }

  async function loadImage(input: File) {
    setError('')
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(input.type) || input.size > 24e6)
        throw Error('请选择 24 MB 以内的 PNG、JPG 或 WebP')
      const src = await new Promise<string>((ok, fail) => {
        const reader = new FileReader()
        reader.onload = () => ok(String(reader.result))
        reader.onerror = () => fail(Error('无法读取截图'))
        reader.readAsDataURL(input)
      })
      const image = new Image()
      image.src = src
      await image.decode()
      const { naturalWidth: w, naturalHeight: h } = image
      if (w < 100 || h < 80 || w > 9000 || h > 9000 || w * h > 8300000)
        throw Error('截图至少 100 × 80，最长边 9000，最多 830 万像素')
      release(session.current)
      session.current = ''
      setFile({ src, width: w, height: h, label: input.name })
      setPage(undefined)
      select(undefined)
      setHover(undefined)
      setResources(false)
    } catch (e) {
      setError(friendly(e))
    }
  }
  function pointer(e: MouseEvent<HTMLDivElement>, click: boolean) {
    if (!page || busy) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) * page.layout.viewport.width) / r.width
    const y = ((e.clientY - r.top) * page.layout.viewport.height) / r.height
    if (!inspect) {
      if (click) void browse('click', { x, y })
      return
    }
    const el = elements.findLast((n) => x >= n.x && x < n.x + n.width && y >= n.y && y < n.y + n.height)
    if (click) {
      select(el)
      setCopied(false)
      setResources(false)
    } else setHover(el)
  }

  async function extract(root?: WebElement) {
    if (!page || !reference) return
    setBusy('extract')
    setError('')
    try {
      const { box, width, height } = webRegion(page.layout, root?.id)
      const layers = await webLayers(subtree(elements, root), page.src, box, page.layout.background)
      if (!mounted.current) return
      if (root) component(width, height, layers)
      else attach(reference, true, layers)
    } catch (e) {
      setError(friendly(e))
    } finally {
      setBusy('')
    }
  }
  async function copyComponent() {
    if (!selection) return
    const json = JSON.stringify({ url: page?.url, elements: subtree(elements, selection) }, null, 2)
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
    } catch {
      download('component.json', new Blob([json], { type: 'application/json' }))
    }
  }
  return (
    <div className="shade">
      <section className="webBrowser" role="dialog" aria-modal aria-label="网页还原浏览器">
        <header>
          <strong>
            <Globe size={16} />
            网页还原
          </strong>
          <button title="后退" disabled={!page || !!busy} onClick={() => browse('back')}>
            <ArrowLeft />
          </button>
          <button title="重新加载" disabled={!page || !!busy} onClick={() => browse('reload')}>
            <RefreshCw />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void browse('open')
            }}
          >
            <input
              aria-label="网页地址"
              required
              type="url"
              disabled={!enabled || !!busy}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={enabled ? 'https:// 输入可访问的网页地址' : '本机浏览器未启用'}
            />
            <input
              aria-label="视口宽度"
              type="number"
              min={100}
              max={3840}
              required
              value={width || ''}
              onChange={(e) => setWidth(+e.target.value)}
            />
            ×
            <input
              aria-label="视口高度"
              type="number"
              min={80}
              max={3840}
              required
              value={height || ''}
              onChange={(e) => setHeight(+e.target.value)}
            />
            <button aria-label="打开网页" className="primary" disabled={!enabled || !!busy}>
              打开
              <ArrowRight />
            </button>
          </form>
          <button title="导入截图" disabled={!!busy} onClick={() => upload.current?.click()}>
            <ImagePlus />
          </button>
          <input
            ref={upload}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const selected = e.target.files?.[0]
              if (selected) void loadImage(selected)
              e.target.value = ''
            }}
          />
          <button title="关闭浏览器" onClick={close}>
            <X />
          </button>
        </header>
        <div className="webWork">
          <div className="webViewport">
            {reference ? (
              <div
                className="webImage"
                data-inspect={inspect}
                style={{
                  width: `min(100cqw, calc(100cqh * ${reference.width / reference.height}), ${reference.width}px)`,
                  aspectRatio: reference.width + ' / ' + reference.height,
                }}
                onMouseMove={(e) => pointer(e, false)}
                onMouseLeave={() => setHover(undefined)}
                onClick={(e) => pointer(e, true)}
                onWheel={(e) => {
                  if (!page || busy || e.ctrlKey) return
                  wheel.current += e.deltaY
                  clearTimeout(scrollTimer.current)
                  scrollTimer.current = window.setTimeout(() => {
                    const delta = Math.min(10000, Math.max(-10000, Math.round(wheel.current)))
                    if (delta) void browse('scroll', { delta })
                  }, 90)
                }}
              >
                <img alt="网页视口" src={reference.src} draggable={false} />
                {marked && inspect && (
                  <div
                    className="webMark"
                    style={{
                      left: (marked.x * 100) / reference.width + '%',
                      top: (marked.y * 100) / reference.height + '%',
                      width: (marked.width * 100) / reference.width + '%',
                      height: (marked.height * 100) / reference.height + '%',
                    }}
                  />
                )}
              </div>
            ) : (
              <div className="webIntro">
                <ScanLine size={36} />
                <h2>{enabled ? '打开网页，提取设计' : '用参考图对照画框'}</h2>
                {enabled ? (
                  <p>
                    {authEnabled ? '在地址栏输入你有权访问的公开网页地址。' : '在地址栏输入已获授权的公开网页或本机开发地址。'}
                    <br />
                    浏览时可以滚动和点击，切换到选取模式查看元素。
                  </p>
                ) : (
                  <p>
                    如需直接浏览和提取网页，在本机画页项目目录运行
                    <br />
                    <code>npm run reference</code>，从新打开的页面进入。
                  </p>
                )}
                <button className="secondary" onClick={() => upload.current?.click()}>
                  <ImagePlus />
                  导入截图
                </button>
              </div>
            )}
            {busy && (
              <div className="webBusy" role="status">
                {busy === 'capture' ? '正在保存参考包…' : '正在处理…'}
              </div>
            )}
          </div>
          <div className="webInspector">
            <div className="webSwitch">
              <button aria-pressed={!inspect} onClick={() => setInspect(false)}>
                <MousePointer2 />
                浏览
              </button>
              <button aria-pressed={inspect} onClick={() => setInspect(true)}>
                <ScanLine />
                选取
              </button>
            </div>
            {page ? (
              <>
                <div className="webTabs">
                  <button aria-pressed={!resources} onClick={() => setResources(false)}>
                    元素 · {elements.length}
                  </button>
                  <button aria-pressed={resources} onClick={() => setResources(true)}>
                    网络 · {page.network.length}
                  </button>
                </div>
                <div className="webInfo">
                  {resources ? (
                    <>
                      <p>控制台及脚本错误 {page.errors} 条</p>
                      {(page.captureId || page.dir) && (
                        <p>
                          已保存 {page.assets?.length} 项，跳过 {page.skipped} 项<br />
                          {page.captureId && '采集 ID '}<code>{page.captureId || page.dir}</code>
                        </p>
                      )}
                      {page.network.map((n, i) => (
                        <div key={i} className="webReq" title={n.url}>
                          <small>
                            {n.status} · {n.type}
                          </small>
                          <span>{n.url}</span>
                        </div>
                      ))}
                    </>
                  ) : selection ? (
                    <>
                      <div className="webHeading">
                        <strong>&lt;{selection.tag}&gt;</strong>
                        <button
                          disabled={!parent}
                          onClick={() => {
                            select(parent)
                            setCopied(false)
                          }}
                        >
                          选择父级 ↑
                        </button>
                      </div>
                      <p>{selection.text?.slice(0, 100)}</p>
                      <div className="webCoords">
                        {(['x', 'y', 'width', 'height'] as const).map((key, i) => (
                          <span key={key}>
                            {'XYWH'[i]} {Math.round(selection[key])}
                          </span>
                        ))}
                      </div>
                      <button className="secondary" onClick={copyComponent}>
                        {copied ? <Check /> : <Copy />}
                        {copied ? '已复制' : '复制组件 JSON'}
                      </button>
                      <button className="primary" disabled={!!busy} onClick={() => extract(selection)}>
                        提取组件到画布
                      </button>
                      <dl>
                        {Object.entries(properties).map(([key, name]) => (
                          <div key={key}>
                            <dt>{name}</dt>
                            <dd>{selection.style[key]}</dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  ) : (
                    <>
                      <p>
                        {inspect
                          ? '点击网页中的元素，查看样式或提取组件。'
                          : '点击网页操作控件，滚动以加载更多内容。'}
                      </p>
                      {page.layout.truncated && <p>元素较多，当前仅列出部分节点。</p>}
                      {elements.map((el) => (
                        <button
                          key={el.id}
                          className="webRow"
                          onClick={() => {
                            setInspect(true)
                            select(el)
                            setCopied(false)
                          }}
                          onMouseEnter={() => setHover(el)}
                          onMouseLeave={() => setHover(undefined)}
                        >
                          <small>{el.tag}</small>
                          <span>{el.text || el.id}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="webInfo">
                <strong>参考视口</strong>
                {[
                  [1440, 900],
                  [1280, 720],
                  [390, 844],
                ].map(([w, h]) => (
                  <button
                    className="webRow"
                    key={w}
                    onClick={() => {
                      setWidth(w)
                      setHeight(h)
                    }}
                  >
                    {w} × {h}
                  </button>
                ))}
                {frame && (
                  <button
                    className="webRow"
                    onClick={() => {
                      setWidth(frame.width)
                      setHeight(frame.height)
                    }}
                  >
                    使用当前画框尺寸
                  </button>
                )}
                <p>参考图仅在当前编辑页显示。对照使用原始尺寸，不会拉伸截图。</p>
              </div>
            )}
            {reference && (
              <div className="webActions">
                <small>
                  {reference.width} × {reference.height} px{' '}
                  {page ? ' · 滚动 ' + Math.round(page.layout.scrollY) + ' px' : ''}
                </small>
                {page && (
                  <>
                    <button disabled={!!busy} className="secondary" onClick={() => browse('capture')}>
                      <Download />
                      {authEnabled ? '保存云端参考包' : '保存本机参考包'}
                    </button>
                    <button disabled={!!busy} className="primary" onClick={() => extract()}>
                      整屏转图层并对照
                    </button>
                  </>
                )}
                <button className="secondary" disabled={!!busy} onClick={() => attach(reference, !matches)}>
                  {matches ? '对照当前画框' : '新建同尺寸画框对照'}
                </button>
              </div>
            )}
          </div>
        </div>
        <footer>
          {error ? (
            <span role="alert">{error}</span>
          ) : enabled ? (
            '独立只读浏览器 · 不使用已有登录状态 · 仅提取当前可见内容 · 图层转换为近似结果'
          ) : (
            '截图对照模式 · 参考图不会进入分享和导出'
          )}
        </footer>
      </section>
    </div>
  )
}
