import { memo, useLayoutEffect, useEffect, useRef, useState, useImperativeHandle, type Ref } from 'react'
import {
  Frame as FrameIcon,
  Maximize,
  Minus,
  Plus,
  Play,
  Hand,
  MousePointer2,
  Shapes,
  LayoutGrid,
  Pencil,
  X,
  Scan,
  Type,
  PenTool,
  StickyNote,
  Square,
  Image,
  PanelsTopLeft,
  Circle,
} from 'lucide-react'
import { solveSnap } from '../../vetta/canvas/snap'
import { nodeRect, LayerFace } from '../Surface'
import { covers } from '../covers'
import {
  label,
  newLayer,
  type Doc,
  type Frame,
  type Selection,
  type NodeData,
  frameOf,
} from '../../shared/document'
import { center, distance, fit, zoom, visible, type Point, type View } from './viewport'

type Props = {
  doc: Doc
  selection: Selection
  select: (s: Selection) => void
  update: (id: string, values: Partial<NodeData>) => void
  add: (type: 'rect' | 'text' | 'ellipse') => void
  draw: (frame: string, node: NodeData) => void
  notes: () => void
  components: () => void
  upload: () => void
  pages: () => void
  inspecting: boolean
  edit: () => void
  insert: () => void
  preview: (id: string) => void
  frozen: boolean
  controls: Ref<Controls>
}
export type Controls = { focus: (id?: string) => void; scale: (factor: number) => void }
type Mode = 'pan' | 'select' | 'pen'

function Thumbnail({ frame, assets }: { frame: Frame; assets: Doc['assets'] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!
    const ctx = el.getContext('2d')!
    const scale = Math.min(1, 400 / Math.max(frame.width, frame.height))
    el.width = Math.max(1, Math.round(frame.width * scale))
    el.height = Math.max(1, Math.round(frame.height * scale))
    ctx.scale(scale, scale)
    const images = new Map<string, HTMLImageElement>()
    let raf = 0
    const draw = () => {
      raf = 0
      ctx.clearRect(0, 0, frame.width, frame.height)
      for (const n of frame.nodes) {
        if (n.hidden) continue
        ctx.globalAlpha = n.opacity ?? 1
        if (n.fill) {
          ctx.fillStyle = n.fill
          ctx.fillRect(n.x, n.y, n.width, n.height)
        }
        if (n.type === 'image') {
          const src = n.asset ? assets[n.asset] : covers[n.picture || 'blank']
          const img = images.get(src)
          if (!img) {
            const item = new window.Image()
            item.onload = () => {
              if (!raf) raf = requestAnimationFrame(draw)
            }
            item.src = src
            images.set(src, item)
          } else if (img.naturalWidth) {
            const s = Math.max(n.width / img.width, n.height / img.height)
            ctx.drawImage(
              img,
              (img.width - n.width / s) / 2,
              (img.height - n.height / s) / 2,
              n.width / s,
              n.height / s,
              n.x,
              n.y,
              n.width,
              n.height,
            )
          }
        }
        if (n.text) {
          ctx.fillStyle = n.color || '#242833'
          ctx.font = (n.weight || 400) + ' ' + (n.size || 16) + 'px sans-serif'
          ctx.textAlign = n.align || 'left'
          ctx.textBaseline = 'middle'
          ctx.fillText(
            n.text.slice(0, 120),
            n.x + (n.align === 'center' ? n.width / 2 : n.align === 'right' ? n.width : 0),
            n.y + n.height / 2,
            n.width,
          )
        }
      }
    }
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      images.forEach((img) => {
        img.onload = null
      })
    }
  }, [frame, assets])
  return <canvas ref={ref} style={{ width: '100%', height: '100%' }} />
}

function Handles({ item }: { item: Frame | NodeData }) {
  return (
    <div className="handles">
      {['tl', 'tr', 'bl', 'br'].map((c) => (
        <span key={c} className={c} data-corner={c} />
      ))}
      <strong>
        {Math.round(item.width)} × {Math.round(item.height)}
      </strong>
    </div>
  )
}

const Art = memo(function Art({
  frame: f,
  assets,
  selected,
  reduced,
}: {
  frame: Frame
  assets: Doc['assets']
  selected?: string
  reduced: boolean
}) {
  return (
    <article
      className={'frame' + (selected === f.id ? ' selected' : '')}
      data-frame={f.id}
      data-reduced={reduced}
      style={{ left: f.x, top: f.y, width: f.width, height: f.height, borderRadius: f.radius }}
    >
      <div className="frame-label">
        <span>
          <FrameIcon size={15} />
          {f.title}
        </span>
        <button data-play={f.id} title={'预览' + f.title}>
          <Play size={15} fill="currentColor" />
        </button>
      </div>
      <div className="paper" style={{ background: f.fill || 'white' }}>
        {reduced ? (
          <Thumbnail frame={f} assets={assets} />
        ) : (
          f.nodes.map((n) =>
            n.hidden ? null : (
              <div
                key={n.id}
                data-layer={n.id}
                className={n.id === selected ? 'selected' : ''}
                style={nodeRect(n)}
              >
                <LayerFace key={String(n.active)} node={n} assets={assets} />
              </div>
            ),
          )
        )}
      </div>
      {selected === f.id && <Handles item={f} />}
      {selected &&
        f.nodes
          .filter((n) => n.id === selected && !n.hidden)
          .map((n) => (
            <div key={n.id} className="outline" data-layer={n.id} style={nodeRect(n)}>
              {!n.locked && <Handles item={n} />}
            </div>
          ))}
    </article>
  )
})

function pointers(
  root: HTMLElement,
  api: {
    view: () => View
    set: (view: View) => void
    props: () => Props
    mode: () => Mode
    focus: (frame: string) => void
  },
) {
  const points = new Map<number, Point>()
  const position = (e: MouseEvent) => {
    const rect = root.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  let origin: Point,
    initial: View,
    span = 1,
    tapped = false
  let hit: HTMLElement | null = null
  let lastTap: { id: string; point: Point; time: number } | undefined
  let drag:
    | {
        el: HTMLElement
        item: Frame | NodeData
        frame: Frame
        values: Partial<NodeData>
        transform: string
        corner?: string
        css: string
        peer?: HTMLElement
      }
    | undefined
  let stroke: { f: Frame; points: Point[]; preview: SVGPolylineElement } | undefined
  function ink(point: Point) {
    if (!stroke || stroke.points.length >= 1500) return
    const { f, points, preview } = stroke
    const p = { x: (point.x - initial.x) / initial.k - f.x, y: (point.y - initial.y) / initial.k - f.y }
    if (points.length && distance(p, points[points.length - 1]) * initial.k < 2) return
    points.push(p)
    const xy = preview.ownerSVGElement!.createSVGPoint()
    xy.x = p.x + f.x
    xy.y = p.y + f.y
    preview.points.appendItem(xy)
  }
  function resetDrag() {
    if (stroke) stroke.preview.points.clear()
    stroke = undefined
    if (drag) {
      drag.el.style.cssText = drag.css
      if (drag.peer) drag.peer.style.cssText = drag.css
      const label = drag.el.querySelector('.handles strong')
      if (label) label.textContent = Math.round(drag.item.width) + ' × ' + Math.round(drag.item.height)
    }
    drag = undefined
  }
  function start() {
    const [a, b] = points.values()
    initial = api.view()
    origin = b ? center(a, b) : a
    span = b ? distance(a, b) : 1
  }
  root.onpointerdown = (e) => {
    if (e.button !== 0 && e.button !== 1) return
    root.setPointerCapture(e.pointerId)
    points.set(e.pointerId, position(e))
    resetDrag()
    start()
    tapped = points.size === 1 && e.button === 0
    hit = tapped ? (e.target as HTMLElement) : null
    const el = hit?.closest<HTMLElement>('[data-layer], [data-frame]')
    const props = api.props()
    if (!el || props.frozen || hit?.closest('[data-play]')) return
    const f = props.doc.frames.find((f) => f.id === el.closest<HTMLElement>('[data-frame]')?.dataset.frame)
    if (!f || el.dataset.reduced === 'true') return
    if (api.mode() === 'pen') {
      stroke = { f, points: [], preview: root.querySelector('polyline.ink')! }
      ink(origin)
      return
    }
    const corner = hit?.closest<HTMLElement>('[data-corner]')?.dataset.corner
    if (api.mode() !== 'select' && !corner) return
    const item = f.nodes.find((n) => n.id === el.dataset.layer) || f
    if ('type' in item && item.locked) return
    const peer =
      'type' in item
        ? (el
            .closest('article')
            ?.querySelector<HTMLElement>(
              (corner ? '.paper ' : '.outline') + '[data-layer="' + item.id + '"]',
            ) ?? undefined)
        : undefined
    drag = {
      el,
      item,
      frame: f,
      corner,
      values: {},
      css: el.style.cssText,
      transform: el.style.transform,
      peer,
    }
  }
  root.onpointermove = (e) => {
    if (!points.has(e.pointerId)) return
    points.set(e.pointerId, position(e))
    const [a, b] = points.values()
    const current = b ? center(a, b) : a
    if (tapped && distance(current, origin) < 5) return
    tapped = false
    if (drag) {
      const { item, corner, frame, el } = drag
      const dx = Math.round((current.x - origin.x) / initial.k)
      const dy = Math.round((current.y - origin.y) / initial.k)
      if (corner) {
        const left = corner.includes('l'),
          top = corner.includes('t')
        const width = Math.max(item === frame ? 100 : 2, item.width + (left ? -dx : dx))
        const height = Math.max(item === frame ? 80 : 2, item.height + (top ? -dy : dy))
        const x = item.x + (left ? item.width - width : 0),
          y = item.y + (top ? item.height - height : 0)
        drag.values = { x, y, width, height }
        Object.assign(el.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' })
        const label = el.querySelector('.handles strong')
        if (label) label.textContent = Math.round(width) + ' × ' + Math.round(height)
      } else {
        const targets =
          item === frame
            ? api.props().doc.frames.filter((f) => f !== item)
            : [
                { x: 0, y: 0, width: frame.width, height: frame.height },
                ...frame.nodes.filter((n) => n !== item && !n.hidden),
              ]
        const snap = solveSnap({
          moving: { ...item, x: item.x + dx, y: item.y + dy },
          targets,
          threshold: 3 / initial.k,
        })
        const mx = dx + (snap.x?.offset ?? 0),
          my = dy + (snap.y?.offset ?? 0)
        drag.values = { x: item.x + mx, y: item.y + my }
        drag.el.style.transform = 'translate(' + mx + 'px,' + my + 'px) ' + drag.transform
      }
      if (drag.peer) drag.peer.style.cssText = el.style.cssText
    } else if (stroke) ink(current)
    else api.set(zoom(initial, origin, current, b ? distance(a, b) / span : 1))
  }
  function end(e: PointerEvent) {
    if (!points.delete(e.pointerId)) return
    const props = api.props()
    if (points.size) start()
    else if (e.type === 'pointerup') {
      const f = hit?.closest<HTMLElement>('[data-frame]')
      const id = f?.dataset.frame
      const node = hit?.closest<HTMLElement>('[data-layer]')?.dataset.layer
      if (stroke && !props.frozen) {
        const { points, f } = stroke
        if (points.length > 1) {
          const x = Math.min(...points.map((p) => p.x)),
            y = Math.min(...points.map((p) => p.y))
          const width = Math.max(1, Math.max(...points.map((p) => p.x)) - x),
            height = Math.max(1, Math.max(...points.map((p) => p.y)) - y)
          const path: [number, number][] = points.map((p) => [
            Math.round(((p.x - x) * 1000) / width),
            Math.round(((p.y - y) * 1000) / height),
          ])
          props.draw(f.id, newLayer('path', x, y, { width, height, path, color: '#3988FF', border: 3 }))
        }
      } else if (tapped && hit?.closest('[data-play]') && id) props.preview(id)
      else if (tapped && f?.dataset.reduced === 'true' && id) api.focus(id)
      else if (!props.frozen && (tapped || drag)) {
        if (drag && Object.keys(drag.values).length) props.update(drag.item.id, drag.values)
        props.select(
          id ? (node ? { kind: 'dom', frameId: id, ids: [node] } : { kind: 'frames', ids: [id] }) : null,
        )
        if (tapped && id) {
          const time = performance.now()
          if (lastTap?.id === id && time - lastTap.time < 330 && distance(lastTap.point, origin) < 16) {
            api.focus(id)
            lastTap = undefined
          } else lastTap = { id, time, point: origin }
        } else lastTap = undefined
      }
    }
    resetDrag()
    tapped = false
  }
  root.onpointerup = root.onpointercancel = root.onlostpointercapture = end
  root.onwheel = (e) => {
    e.preventDefault()
    const at = position(e)
    api.set(zoom(api.view(), at, at, Math.exp(-e.deltaY * 0.002)))
  }
  return () => {
    resetDrag()
    root.onpointerdown =
      root.onpointermove =
      root.onpointerup =
      root.onpointercancel =
      root.onlostpointercapture =
        null
    root.onwheel = null
  }
}

export function Stage(props: Props) {
  const { doc, selection, select, frozen } = props
  const [mode, setMode] = useState<Mode>('pan')
  const current = frameOf(doc, selection)
  const selected = current?.nodes.find((n) => n.id === selection?.ids[0])
  const root = useRef<HTMLDivElement>(null),
    plane = useRef<HTMLDivElement>(null),
    percent = useRef<HTMLButtonElement>(null)
  const ref = useRef(props),
    tool = useRef(mode)
  ref.current = props
  tool.current = mode
  const camera = useRef<View>({ x: 0, y: 0, k: 1 })
  const [items, render] = useState<ReturnType<typeof visible>>([])
  const signature = useRef('')
  const autoFit = useRef<string | null>('')
  const raf = useRef(0)
  const settle = useRef(0)
  const labelScale = useRef(0)
  function syncLabels(k: number) {
    window.clearTimeout(settle.current)
    if (labelScale.current === k) return
    labelScale.current = k
    plane.current!.style.setProperty('--inv', String(1 / k))
  }
  function paint(force = false, moving = false) {
    cancelAnimationFrame(raf.current)
    raf.current = 0
    const view = camera.current
    const el = root.current!
    const { clientWidth: w, clientHeight: h } = el
    const { doc, selection } = ref.current
    const pinned = frameOf(doc, selection)?.id || autoFit.current || undefined
    const targets = visible(doc.frames, view, w, h, pinned)
    const next = targets.map((t) => t.frame.id + (t.reduced ? ':' : '')).join(',')
    if (force || next !== signature.current) {
      signature.current = next
      render(targets)
    }
    plane.current!.style.transform = 'translate3d(' + view.x + 'px,' + view.y + 'px,0) scale(' + view.k + ')'
    // 连续缩放时优先合成画布，避免每个触点触发全树的 CSS 变量重算。
    const ratio = view.k / labelScale.current
    if (moving && ratio > 0.7 && ratio < 1.4) {
      window.clearTimeout(settle.current)
      if (ratio !== 1) settle.current = window.setTimeout(() => syncLabels(camera.current.k), 90)
    } else syncLabels(view.k)
    const value = (view.k < 0.1 ? (view.k * 100).toFixed(1) : Math.round(view.k * 100)) + '%'
    if (percent.current!.textContent !== value) percent.current!.textContent = value
  }
  function set(view: View) {
    autoFit.current = null
    camera.current = view
    if (!raf.current) raf.current = requestAnimationFrame(() => paint(false, true))
  }
  function focus(id = '') {
    const el = root.current!
    const frames = ref.current.doc.frames
    const target = frames.find((f) => f.id === id || f.nodes.some((n) => n.id === id))
    autoFit.current = target?.id || ''
    camera.current = fit(target ? [target] : frames, el.clientWidth, el.clientHeight)
    if (
      (target || frames.length === 1) &&
      el.clientWidth >= 660 &&
      el.getBoundingClientRect().left > 0 &&
      !ref.current.inspecting
    ) {
      const margin = (el.clientWidth - (target || frames[0]).width * camera.current.k) / 2
      camera.current.x -= Math.max(0, Math.min(margin - 86, el.getBoundingClientRect().left / 2 + 16))
    }
    paint()
  }
  function scale(factor: number) {
    const el = root.current!
    const middle = { x: el.clientWidth / 2, y: el.clientHeight / 2 }
    set(zoom(camera.current, middle, middle, factor))
  }
  useImperativeHandle(props.controls, () => ({ focus, scale }))
  useLayoutEffect(() => {
    const el = root.current!
    let width = el.clientWidth,
      height = el.clientHeight
    focus()
    const ro = new ResizeObserver(() => {
      if (autoFit.current !== null) focus(autoFit.current)
      else {
        const v = camera.current
        set({ ...v, x: v.x + (el.clientWidth - width) / 2, y: v.y + (el.clientHeight - height) / 2 })
      }
      width = el.clientWidth
      height = el.clientHeight
    })
    ro.observe(el)
    const stop = pointers(el, {
      view: () => camera.current,
      set,
      props: () => ref.current,
      mode: () => tool.current,
      focus,
    })
    return () => {
      stop()
      ro.disconnect()
      cancelAnimationFrame(raf.current)
      window.clearTimeout(settle.current)
    }
  }, [])
  useLayoutEffect(() => paint(true), [doc, selection])
  return (
    <section className="stage">
      <div className={'viewport ' + mode} ref={root} onContextMenu={(e) => e.preventDefault()}>
        <div className="plane" ref={plane}>
          {items.map(({ frame, reduced }) => (
            <Art
              key={frame.id}
              frame={frame}
              reduced={reduced}
              selected={current === frame ? selection?.ids[0] : undefined}
              assets={doc.assets}
            />
          ))}
          <svg className="ink-overlay">
            <polyline
              className="ink"
              stroke="#3988FF"
              strokeWidth="3"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      </div>
      {!doc.frames.length && (
        <div className="blank">
          <LayoutGrid size={34} />
          <h2>从一张画框开始</h2>
          <p>添加空白画框，或让 AI 生成页面</p>
          <button className="primary" onClick={props.insert} disabled={frozen}>
            <Plus />
            添加画框
          </button>
        </div>
      )}
      <div className="palette float">
        <button
          title="选择与拖动"
          disabled={frozen}
          className={mode === 'select' ? 'active' : ''}
          onClick={() => setMode('select')}
        >
          <MousePointer2 />
        </button>

        <button title="添加矩形" disabled={frozen} onClick={() => props.add('rect')}>
          <Square />
        </button>
        <button title="添加椭圆" disabled={frozen} onClick={() => props.add('ellipse')}>
          <Circle />
        </button>
        <button
          title="画笔"
          disabled={frozen || !doc.frames.length}
          className={mode === 'pen' ? 'active' : ''}
          onClick={() => setMode('pen')}
        >
          <PenTool />
        </button>
        <button title="添加文字" disabled={frozen} onClick={() => props.add('text')}>
          <Type />
        </button>
        <button title="添加画框" disabled={frozen} onClick={props.insert}>
          <FrameIcon />
        </button>
        <button title="批注" disabled={frozen} onClick={props.notes}>
          <StickyNote />
        </button>
        <button title="平移画布" className={mode === 'pan' ? 'active' : ''} onClick={() => setMode('pan')}>
          <Hand />
        </button>
        <button title="基础组件" disabled={frozen} onClick={props.components}>
          <Shapes />
        </button>
        <button title="插入图片" disabled={frozen} onClick={props.upload}>
          <Image />
        </button>
        <button title="画框列表" onClick={props.pages}>
          <PanelsTopLeft />
        </button>
      </div>
      <div className="zoom float">
        <button title="缩小" onClick={() => scale(1 / 1.25)}>
          <Minus />
        </button>
        <button ref={percent} title="原始大小" onClick={() => scale(1 / camera.current.k)} />
        <button title="放大" onClick={() => scale(1.25)}>
          <Plus />
        </button>
        <i />
        <button title="适应全部" onClick={() => focus()}>
          <Maximize />
        </button>
      </div>
      {selected && current && !props.inspecting && !frozen && (
        <div className="selection float">
          <button onClick={props.edit} title="编辑属性">
            <Pencil />
            <span>{selected ? label(selected) : current.title}</span>
          </button>
          <button title="聚焦画框" onClick={() => focus(current.id)}>
            <Scan />
          </button>
          <button title="取消选择" onClick={() => select(null)}>
            <X />
          </button>
        </div>
      )}
    </section>
  )
}
