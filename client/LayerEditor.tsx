import { useRef, useState, useEffect, type ReactNode, type PointerEvent as PE } from 'react'
import {
  type Doc,
  type Frame,
  type Selection,
  type Rect,
  type Kind,
  type NodeData,
  defaults,
  newLayer,
  label,
} from '../shared/document'
import { LayerFace, nodeRect, layerStyle } from './Surface'
import { type ViewportController } from '../vetta/canvas/use-viewport'
import { boundsOf, solveSnap, describeSnap, NO_SNAP, type SnapDecoration } from '../vetta/canvas/snap'
import { SnapGuides } from '../vetta/canvas/SnapGuides'

type Point = { x: number; y: number }
export type Edit = (fn: (d: Doc) => void) => void
export type NoteSeed = { x: number; y: number; frame: string; node?: string }
interface Drag {
  pointer: number
  at: Point
  ids: string[]
  edge: string
  origins: Map<string, NodeData>
  bounds: Rect
  create?: NodeData
  path?: Point[]
  lasso?: boolean
  shift: boolean
}
interface Ghost {
  nodes: NodeData[]
  rect?: Rect
  guides?: SnapDecoration
}
interface Props {
  doc: Doc
  frame: Frame
  view: ViewportController
  passive: boolean
  selection: Selection
  select: (s: Selection) => void
  edit: Edit
  tool: string
  setTool: (s: string) => void
  note: (p: NoteSeed) => void
  textId: string
  typing: (id: string) => void
  onNote: (id: string) => void
  elementActions: ReactNode
  notesVisible: boolean
}
const px = (n: number) => Math.round(n)
const covers = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
const between = (a: Point, b: Point) => ({
  x: px(Math.min(a.x, b.x)),
  y: px(Math.min(a.y, b.y)),
  width: Math.max(1, px(Math.abs(a.x - b.x))),
  height: Math.max(1, px(Math.abs(a.y - b.y))),
})
function shape(n: NodeData, at: Point, now: Point, shift: boolean): NodeData {
  const rect = between(at, now)
  if (n.type === 'line') return { ...n, x: rect.x, y: at.y, width: rect.width }
  if (shift) rect.height = rect.width
  return { ...n, ...rect }
}
function sketch(n: NodeData, points: Point[]): NodeData {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const min = { x: Math.min(...xs), y: Math.min(...ys) },
    max = { x: Math.max(...xs), y: Math.max(...ys) }
  const box = between(min, max)
  return {
    ...n,
    ...box,
    path: points.map((p) => [px(((p.x - min.x) * 1000) / box.width), px(((p.y - min.y) * 1000) / box.height)]),
  }
}
function typingAllowed(n: NodeData) {
  return ['text', 'button', 'input', 'select', 'checkbox', 'rect'].includes(n.type)
}
function InlineEdit({ n, finish }: { n: NodeData; finish: (s: string) => void }) {
  const done = useRef(false)
  const end = (s: string) => {
    if (!done.current) {
      done.current = true
      finish(s)
    }
  }
  return (
    <textarea
      data-inline
      autoFocus
      defaultValue={n.text}
      aria-label="编辑文字"
      maxLength={5000}
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') end(n.text || '')
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          end(e.currentTarget.value)
        }
      }}
      onBlur={(e) => end(e.currentTarget.value)}
      style={{
        ...layerStyle(n),
        position: 'absolute',
        left: 0,
        top: 0,
        display: 'block',
        border: 'none',
        background: n.fill && n.fill !== 'transparent' ? n.fill : 'white',
        color: n.color === '#FFFFFF' && !n.fill ? '#172231' : n.color,
        outline: '2px solid var(--accent)',
        resize: 'none',
        padding: 2,
        userSelect: 'text',
      }}
    />
  )
}
export function LayerEditor({
  doc,
  frame,
  view,
  passive,
  selection,
  select,
  edit,
  tool,
  setTool,
  note,
  textId,
  typing,
  onNote,
  elementActions,
  notesVisible,
}: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [ghost, show] = useState<Ghost>({ nodes: [] })
  const live = useRef<Ghost>({ nodes: [] })
  const set = (g: Ghost) => {
    live.current = g
    show(g)
  }
  const selected = selection?.kind === 'dom' && selection.frameId === frame.id ? selection.ids : []
  const point = (e: PE) => {
    const r = surface.current!.getBoundingClientRect(),
      zoom = view.viewportRef.current.zoom
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }
  }
  const pick = (ids: string[]) =>
    select(ids.length ? { kind: 'dom', frameId: frame.id, ids } : { kind: 'frames', ids: [frame.id] })
  const cancel = () => {
    drag.current = null
    set({ nodes: [] })
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drag.current) cancel()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  useEffect(() => {
    if (drag.current) cancel()
  }, [frame])
  const find = (p: Point) => [...frame.nodes].reverse().find((n) => !n.hidden && !n.locked && covers(n, p))
  const last = useRef({ when: 0, id: '' })
  function start(e: PE<HTMLDivElement>) {
    if (passive || e.button !== 0) return
    e.stopPropagation()
    const p = point(e)
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-element]')
    const edge = (e.target as HTMLElement).dataset.edge || 'move'
    const hit = frame.nodes.find((n) => n.id === target?.dataset.element && !n.locked) || find(p)
    if (tool === 'note') {
      note({ frame: frame.id, node: hit?.id, x: px(p.x), y: px(p.y) })
      setTool('select')
      return
    }
    if (textId) (document.activeElement as HTMLElement)?.blur()
    surface.current?.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    let ids: string[] = [],
      create: NodeData | undefined,
      lasso = false
    if (tool !== 'select') {
      const type = (tool === 'selectbox' ? 'select' : tool) as Kind
      if (!defaults[type]) return
      const w = Math.min(defaults[type].width || 120, frame.width),
        h = Math.min(defaults[type].height || 40, frame.height)
      create = newLayer(type, px(Math.min(p.x, frame.width - w)), px(Math.min(p.y, frame.height - h)), {
        width: w,
        height: h,
      })
    } else if (hit) {
      if (
        edge === 'move' &&
        !e.shiftKey &&
        last.current.id === hit.id &&
        performance.now() - last.current.when < 350 &&
        typingAllowed(hit)
      ) {
        e.preventDefault()
        last.current.id = ''
        pick([hit.id])
        typing(hit.id)
        return
      }
      last.current = { when: performance.now(), id: hit.id }
      if (e.shiftKey && selected.includes(hit.id)) {
        pick(selected.filter((id) => id !== hit.id))
        return
      }
      ids = e.shiftKey ? [...selected, hit.id] : selected.includes(hit.id) ? selected : [hit.id]
      pick(ids)
    } else {
      lasso = true
      ids = e.shiftKey ? selected : []
      pick(ids)
    }
    const origins = new Map(frame.nodes.filter((n) => ids.includes(n.id) && !n.locked).map((n) => [n.id, n]))
    drag.current = {
      pointer: e.pointerId,
      at: p,
      ids,
      origins,
      edge,
      bounds: boundsOf([...origins.values()]) || { ...p, width: 0, height: 0 },
      create,
      lasso,
      shift: e.shiftKey,
      path: tool === 'path' ? [p] : undefined,
    }
  }
  function move(e: PE<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    const p = point(e),
      dx = px(p.x - d.at.x),
      dy = px(p.y - d.at.y),
      zoom = view.viewportRef.current.zoom
    if (Math.hypot(dx, dy) * zoom < 2 && !live.current.nodes.length && !live.current.rect) return
    last.current.id = ''
    if (d.lasso) {
      set({ nodes: [], rect: between(d.at, p) })
      return
    }
    if (d.create) {
      if (d.path && d.path.length < 5000) d.path.push(p)
      set({ nodes: [d.path ? sketch(d.create, d.path) : shape(d.create, d.at, p, e.shiftKey)] })
      return
    }
    const orig = [...d.origins.values()]
    if (d.edge !== 'move' && orig.length === 1) {
      const n = orig[0],
        west = d.edge.includes('w'),
        north = d.edge.includes('n')
      let width = Math.max(4, n.width + (west ? -dx : dx)),
        height = Math.max(2, n.height + (north ? -dy : dy))
      if (e.shiftKey) height = Math.max(2, px((width * n.height) / n.width))
      set({
        nodes: [
          {
            ...n,
            x: west ? n.x + n.width - width : n.x,
            y: north ? n.y + n.height - height : n.y,
            width,
            height,
          },
        ],
      })
      return
    }
    const targets: Rect[] = [
      { x: 0, y: 0, width: frame.width, height: frame.height },
      ...frame.nodes.filter((n) => !d.ids.includes(n.id) && !n.hidden),
    ]
    const moved = { ...d.bounds, x: d.bounds.x + dx, y: d.bounds.y + dy }
    const snap = e.ctrlKey || e.metaKey ? NO_SNAP : solveSnap({ moving: moved, targets, threshold: 5 / zoom })
    const sx = snap.x?.offset || 0,
      sy = snap.y?.offset || 0
    set({
      nodes: orig.map((n) => ({ ...n, x: n.x + dx + sx, y: n.y + dy + sy })),
      guides: describeSnap({ ...moved, x: moved.x + sx, y: moved.y + sy }, targets, snap),
    })
  }
  function finish(e: PE<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    const g = live.current
    cancel()
    if (d.lasso) {
      const b = g.rect
      if (b)
        pick([
          ...new Set([
            ...d.ids,
            ...frame.nodes
              .filter(
                (n) => !n.hidden && !n.locked && covers(b, { x: n.x + n.width / 2, y: n.y + n.height / 2 }),
              )
              .map((n) => n.id),
          ]),
        ])
      return
    }
    if (d.create) {
      const n = g.nodes[0] || d.create
      if (d.path && !n.path) return
      edit((draft) => {
        draft.frames.find((f) => f.id === frame.id)!.nodes.push(n)
      })
      pick([n.id])
      if (n.type !== 'path') setTool('select')
      if (n.type === 'text') typing(n.id)
    } else if (g.nodes.length)
      edit((draft) => {
        const f = draft.frames.find((x) => x.id === frame.id)!
        f.nodes = f.nodes.map((n) => g.nodes.find((x) => x.id === n.id) || n)
      })
  }
  const nodes = frame.nodes.map((n) => ghost.nodes.find((x) => x.id === n.id) || n)
  const focus =
    selected.length === 1 && elementActions && !ghost.nodes.length && !view.interacting
      ? frame.nodes.find((n) => n.id === selected[0] && !n.hidden)
      : null
  if (drag.current?.create && ghost.nodes.length) nodes.push(ghost.nodes[0])
  return (
    <div
      ref={surface}
      className="surface"
      data-surface={frame.id}
      tabIndex={-1}
      style={{ pointerEvents: passive ? 'none' : 'auto' }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={cancel}
    >
      {nodes
        .filter((n) => !n.hidden)
        .map((n) => {
          const active = selected.includes(n.id)
          return (
            <div
              key={n.id}
              data-element={n.id}
              data-name={label(n)}
              className={'object ' + (active ? 'active ' : '') + (n.locked ? 'locked' : '')}
              style={nodeRect(n)}
            >
              <div style={{ width: '100%', height: '100%', pointerEvents: 'none' }}>
                <LayerFace node={n} assets={doc.assets} />
              </div>
              {active &&
                !n.locked &&
                selected.length === 1 &&
                tool === 'select' &&
                textId !== n.id &&
                ['nw', 'ne', 'se', 'sw'].map((edge) => (
                  <span key={edge} data-edge={edge} className={'objectHandle edge-' + edge} />
                ))}
              {textId === n.id && (
                <InlineEdit
                  n={n}
                  finish={(text) => {
                    typing('')
                    if (text !== n.text)
                      edit((draft) => {
                        draft.frames.find((f) => f.id === frame.id)!.nodes.find((o) => o.id === n.id)!.text =
                          text
                      })
                  }}
                />
              )}
            </div>
          )
        })}
      {focus && (
        <div
          className="elementActions"
          style={{
            left: Math.max(0, Math.min(focus.x + focus.width, frame.width)),
            top: focus.y * view.viewport.zoom < 35 ? focus.y + focus.height : focus.y,
            transform:
              'scale(var(--vetd-lscale)) translate(' +
              ((focus.x + focus.width) * view.viewport.zoom < 150 ? '0%' : '-100%') +
              (focus.y * view.viewport.zoom < 35 ? ', 7px)' : ', calc(-100% - 7px))'),
            transformOrigin: '0 0',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {elementActions}
        </div>
      )}
      {ghost.rect && (
        <div
          className="marquee"
          style={{ left: ghost.rect.x, top: ghost.rect.y, width: ghost.rect.width, height: ghost.rect.height }}
        />
      )}
      {ghost.guides && <SnapGuides {...ghost.guides} scale={1 / view.viewport.zoom} />}
      {notesVisible &&
        doc.comments.map((c, i) =>
          c.frame === frame.id && !c.done ? (
            <button
              key={c.id}
              className="noteDot"
              title={c.text}
              style={{ left: c.x, top: c.y }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onNote(c.id)}
            >
              {i + 1}
            </button>
          ) : null,
        )}
    </div>
  )
}
