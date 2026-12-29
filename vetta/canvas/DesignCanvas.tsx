// Derived from Open Vetta, Copyright 2026 Vetta, Apache-2.0.
// Modified: browser document session, native layer surfaces and toolbar slots.
// Retains upstream marquee, viewport, snapping, drag scheduling and frame geometry.
import {
  memo,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
  type RefObject,
  type ReactNode,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { type Selection as CanvasSelection, type Frame, type Doc } from '../../shared/document'
import { CanvasDotGlow } from './CanvasDotGlow'
import { FrameView, type FrameDragEdge } from './FrameView'
import { type Placement } from './arrange'
import { SnapGuides } from './SnapGuides'
import {
  boundsOf,
  describeSnap,
  NO_SNAP,
  type SnapDecoration,
  type SnapEdge,
  type SnapRect,
  type SnapSolution,
  solveSnap,
} from './snap'
import { inverseScale, useViewport, fitViewport, type ViewportController } from './use-viewport'

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Below this the marquee counts as a click, not a drag. */
const MARQUEE_MIN = 4
/** frame 的最小尺寸（世界单位），改尺寸拖过头时钳在这儿。 */
const MIN_WIDTH = 100
const MIN_HEIGHT = 80
/**
 * 吸附容差，单位是**屏幕**像素：换算成世界单位要除以 zoom，这样缩到 10% 还是放到
 * 400%，手感都是「鼠标移到差不多这么近就吸上」。
 */
const SNAP_THRESHOLD_PX = 8

function selectedFrameIds(selection: CanvasSelection): string[] {
  if (!selection) return []
  return selection.kind === 'frames' ? selection.ids : [selection.frameId]
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

/**
 * 把手柄的指针位移作用到原始矩形上（含最小尺寸钳制），结果取整。
 *
 * 注意 `edge.includes("e")`：`"ne"` 也含 "e"，右上角本来就要同时动右边和上边，
 * 靠的正是这个；南北向则由下面两个显式判断分管。
 */
function applyResize(origin: SnapRect, edge: Exclude<FrameDragEdge, 'move'>, dx: number, dy: number): SnapRect {
  let { x, y, width, height } = origin
  if (edge.includes('e')) width = origin.width + dx
  if (edge.includes('s')) height = origin.height + dy
  if (edge.includes('w')) {
    width = origin.width - dx
    x = origin.x + dx
  }
  if (edge === 'nw' || edge === 'ne') {
    height = origin.height - dy
    y = origin.y + dy
  }
  if (width < MIN_WIDTH) {
    if (edge.includes('w')) x -= MIN_WIDTH - width
    width = MIN_WIDTH
  }
  if (height < MIN_HEIGHT) {
    if (edge === 'nw' || edge === 'ne') y -= MIN_HEIGHT - height
    height = MIN_HEIGHT
  }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

/** 改尺寸时哪几条线参与吸附：静态查表，避免拖拽每帧分配对象和数组。 */
const RESIZE_SNAP_EDGES: Record<
  Exclude<FrameDragEdge, 'move'>,
  { x: readonly SnapEdge[]; y: readonly SnapEdge[] }
> = {
  nw: { x: ['start'], y: ['start'] },
  ne: { x: ['end'], y: ['start'] },
  sw: { x: ['start'], y: ['end'] },
  se: { x: ['end'], y: ['end'] },
  e: { x: ['end'], y: [] },
  s: { x: [], y: ['end'] },
}

const CREATE_MARQUEE_SNAP_EDGES: { x: readonly SnapEdge[]; y: readonly SnapEdge[] } = {
  x: ['start'],
  y: ['start'],
}

const EMPTY_SET: ReadonlySet<string> = new Set()
function sameSnapDecoration(a: SnapDecoration | null, b: SnapDecoration | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.guides.length !== b.guides.length || a.gaps.length !== b.gaps.length) return false
  for (let i = 0; i < a.guides.length; i += 1) {
    const ga = a.guides[i]
    const gb = b.guides[i]
    if (ga.axis !== gb.axis || ga.position !== gb.position || ga.from !== gb.from || ga.to !== gb.to)
      return false
  }
  for (let i = 0; i < a.gaps.length; i += 1) {
    const ga = a.gaps[i]
    const gb = b.gaps[i]
    if (ga.axis !== gb.axis || ga.at !== gb.at || ga.from !== gb.from || ga.to !== gb.to) return false
  }
  return true
}
/**
 * 把吸附修正量落到改尺寸的结果上：动的是被拖的那条边，所以西/北向要同时改起点和
 * 尺寸。修正后跌破最小尺寸的轴整条放弃（连同它的引导线），宁可不吸也不缩过头。
 */
function applyResizeSnap(
  rect: SnapRect,
  edge: Exclude<FrameDragEdge, 'move'>,
  snap: SnapSolution,
): { rect: SnapRect; snap: SnapSolution } {
  const next = { ...rect }
  const applied: SnapSolution = { ...snap }
  if (snap.x) {
    if (edge.includes('w')) {
      next.x += snap.x.offset
      next.width -= snap.x.offset
    } else {
      next.width += snap.x.offset
    }
    if (next.width < MIN_WIDTH) {
      next.x = rect.x
      next.width = rect.width
      applied.x = null
    }
  }
  if (snap.y) {
    if (edge === 'nw' || edge === 'ne') {
      next.y += snap.y.offset
      next.height -= snap.y.offset
    } else {
      next.height += snap.y.offset
    }
    if (next.height < MIN_HEIGHT) {
      next.y = rect.y
      next.height = rect.height
      applied.y = null
    }
  }
  return { rect: next, snap: applied }
}
export interface Controls {
  view: ViewportController
  fit: (id?: string) => void
}
interface Props {
  doc: Doc
  selection: CanvasSelection
  setSelection: Dispatch<SetStateAction<CanvasSelection>>
  tool: string
  setTool: (v: string) => void
  controls: RefObject<Controls | null>
  onPlace: (p: Map<string, Partial<Frame>>) => void
  onAdd: (rect: Rect) => string
  onRename: (frame: Frame) => void
  onPlay: (id: string) => void
  render: (f: Frame, v: ViewportController, passive: boolean) => ReactNode
  frameActions: (frame: Frame, view: ViewportController) => ReactNode
  footer: (view: ViewportController, fit: (id?: string) => void) => ReactNode
}
export const DesignCanvas = memo(function DesignCanvas({
  doc,
  selection,
  setSelection,
  tool,
  setTool,
  controls,
  onPlace,
  onAdd,
  onRename,
  onPlay,
  render,
  frameActions,
  footer,
}: Props) {
  const manifest = doc
  const manifestRef = useRef(manifest)
  manifestRef.current = manifest
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const [spaceHeld, setSpaceHeld] = useState(false)
  const panActive = tool === 'hand' || spaceHeld
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [moveDelta, setMoveDelta] = useState<{ dx: number; dy: number } | null>(null)
  const moveDeltaRef = useRef(moveDelta)
  moveDeltaRef.current = moveDelta
  /** 改尺寸拖拽期间的实时矩形。提交前不落 manifest，只下发给那一个 FrameView。 */
  const [resizeRect, setResizeRect] = useState<{ frameId: string; rect: SnapRect } | null>(null)
  const resizeRectRef = useRef(resizeRect)
  resizeRectRef.current = resizeRect
  /** 当前要画的吸附引导线与缝隙标注，只在拖拽/拉框期间非 null。 */
  const [snapView, setSnapView] = useState<SnapDecoration | null>(null)
  const updateSnapView = useCallback((next: SnapDecoration | null): void => {
    setSnapView((current) => (sameSnapDecoration(current, next) ? current : next))
  }, [])
  const marqueeRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    worldStart: { x: number; y: number }
    activated: boolean
    mode: 'create' | 'select'
    /** 新建拉框时的吸附候选，起手时快照一次。 */
    targets: SnapRect[]
  } | null>(null)
  const marqueeLatestRef = useRef<Rect | null>(null)
  const marqueeRafRef = useRef<number>(0)
  const pendingMarqueeMoveRef = useRef<{ clientX: number; clientY: number; bypassSnap: boolean } | null>(null)
  const dragRafRef = useRef<number>(0)
  const pendingDragDeltaRef = useRef<{ dx: number; dy: number; bypassSnap: boolean } | null>(null)
  /**
   * 进行中的 frame 拖拽（移动或改尺寸）。几何全在这儿：origins 是起手时的原始矩形，
   * targets 是同一时刻快照下来的吸附候选（可见视口内、不在拖动集合里的 frame）。
   */
  const dragRef = useRef<{
    edge: FrameDragEdge
    origins: Map<string, SnapRect>
    /** 移动时是整组包围盒，改尺寸时就是被拖那个 frame 的原始矩形。 */
    originBounds: SnapRect
    primaryId: string
    targets: SnapRect[]
  } | null>(null)
  const view = useViewport({ initial: { x: 0, y: 0, zoom: 1 } })
  const { viewport, viewportRef, containerRef, worldRef, sizeRef, toWorld } = view
  const fit = useCallback(
    (id?: string) => {
      const el = containerRef.current
      if (!el) return
      const list = manifestRef.current.frames.filter((f) => !id || id === f.id)
      const next = fitViewport(
        boundsOf(list),
        { width: el.clientWidth, height: el.clientHeight },
        Math.min(
          el.clientHeight * 0.22,
          el.clientWidth < 500 ? 32 : id && list[0]?.width > 800 ? Math.min(el.clientWidth * 0.12, 174) : 93,
        ),
        id ? 1.4 : 1.1,
      )
      view.commitViewport(next ?? { x: 0, y: 0, zoom: 1 })
    },
    [view.commitViewport],
  )
  useLayoutEffect(() => {
    controls.current = { view, fit }
  })
  useLayoutEffect(() => {
    fit(doc.frames.length > 2 ? doc.entry || doc.frames[0]?.id : undefined)
  }, [fit, doc.id])
  useEffect(() => {
    const host = containerRef.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      view.applyWheel(e)
    }
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) {
        e.preventDefault()
        setSpaceHeld(true)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false)
    }
    const clear = () => setSpaceHeld(false)
    host.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      host.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [view.applyWheel])
  const session = useMemo(
    () => ({
      updateFramePlacement(id: string, patch: Partial<Frame>) {
        onPlace(new Map([[id, patch]]))
      },
      updateFramePlacements(patches: Map<string, Placement>) {
        onPlace(patches)
      },
    }),
    [onPlace],
  )
  /** Click / shift-click a frame. Shift toggles membership; a plain click replaces. */
  const selectFrame = useCallback((frameId: string, additive: boolean): void => {
    setSelection((current) => {
      if (!additive) {
        if (current?.kind === 'frames' && current.ids.length === 1 && current.ids[0] === frameId) return current
        return { kind: 'frames', ids: [frameId] }
      }
      const base = current ? (current.kind === 'frames' ? current.ids : [current.frameId]) : []
      if (!base.includes(frameId)) return { kind: 'frames', ids: [...base, frameId] }
      const next = base.filter((id) => id !== frameId)
      return next.length > 0 ? { kind: 'frames', ids: next } : null
    })
  }, [])
  const snapTargetsOf = useCallback((exclude: ReadonlySet<string>): SnapRect[] => {
    const vp = viewportRef.current
    const { width, height } = sizeRef.current
    const visible: Rect = {
      x: -vp.x / vp.zoom,
      y: -vp.y / vp.zoom,
      width: width / vp.zoom,
      height: height / vp.zoom,
    }
    return manifestRef.current.frames
      .filter((frame) => !exclude.has(frame.id) && intersects(visible, frame))
      .map((frame) => ({ x: frame.x, y: frame.y, width: frame.width, height: frame.height }))
  }, [])

  /** 世界单位的吸附容差（屏幕像素 ÷ 当前缩放）。 */
  const snapThreshold = useCallback((): number => SNAP_THRESHOLD_PX / viewportRef.current.zoom, [])
  const onBackgroundPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    containerRef.current?.focus()
    // 右键交给上下文菜单（空白处则什么都不做），别捕获指针起手平移/框选。
    if (event.button !== 0) return
    if (panActive) {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      view.beginPan(event.pointerId, event.clientX, event.clientY)
      return
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    const mode = tool === 'frame' ? 'create' : 'select'
    const world = toWorld(event.clientX, event.clientY)
    marqueeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      worldStart: world,
      activated: false,
      mode,
      // 框选不吸附（它不产生几何，只是选东西），只有新建才需要候选。
      targets: mode === 'create' ? snapTargetsOf(EMPTY_SET) : [],
    }
    marqueeLatestRef.current = null
    // Select tool on empty canvas: drop the current selection unless extending it.
    if (tool !== 'frame' && !event.shiftKey) {
      setSelection((current) => (current === null ? current : null))
    }
  }

  const flushMarqueeMove = useCallback(
    (clientX: number, clientY: number, bypassSnap: boolean): void => {
      const mq = marqueeRef.current
      if (!mq) return
      const start = mq.worldStart
      const now = toWorld(clientX, clientY)
      // 新建时吸的是跟着指针跑的那个角：把它当成 0×0 的矩形去求解，起手那个角不动。
      const snap =
        mq.mode === 'create' && !bypassSnap
          ? solveSnap({
              moving: { x: now.x, y: now.y, width: 0, height: 0 },
              targets: mq.targets,
              threshold: snapThreshold(),
              edges: CREATE_MARQUEE_SNAP_EDGES,
            })
          : NO_SNAP
      const cornerX = now.x + (snap.x?.offset ?? 0)
      const cornerY = now.y + (snap.y?.offset ?? 0)
      const rect = {
        x: Math.min(start.x, cornerX),
        y: Math.min(start.y, cornerY),
        width: Math.abs(cornerX - start.x),
        height: Math.abs(cornerY - start.y),
      }
      marqueeLatestRef.current = rect
      setMarquee(rect)
      updateSnapView(snap.x || snap.y ? describeSnap(rect, mq.targets, snap) : null)
    },
    [toWorld, snapThreshold, updateSnapView],
  )

  const onBackgroundPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // 平移只改外层那一个 transform，不进 state（见 use-viewport）。
    if (view.panMove(event.pointerId, event.clientX, event.clientY)) return
    const mq = marqueeRef.current
    if (mq && event.pointerId === mq.pointerId) {
      // 纯空白点击不挂载框选层：移动超过 2px 才进入框选态。
      if (
        !mq.activated &&
        Math.abs(event.clientX - mq.startX) <= 2 &&
        Math.abs(event.clientY - mq.startY) <= 2
      ) {
        return
      }
      mq.activated = true
      const bypassSnap = event.metaKey || event.ctrlKey
      if (marqueeRafRef.current === 0) {
        flushMarqueeMove(event.clientX, event.clientY, bypassSnap)
        marqueeRafRef.current = window.requestAnimationFrame(() => {
          marqueeRafRef.current = 0
          const queued = pendingMarqueeMoveRef.current
          pendingMarqueeMoveRef.current = null
          if (queued && marqueeRef.current) {
            flushMarqueeMove(queued.clientX, queued.clientY, queued.bypassSnap)
          }
        })
      } else {
        pendingMarqueeMoveRef.current = { clientX: event.clientX, clientY: event.clientY, bypassSnap }
      }
    }
  }

  const onBackgroundPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (view.endPan(event.pointerId)) return
    const mq = marqueeRef.current
    if (!mq || event.pointerId !== mq.pointerId) return
    if (marqueeRafRef.current !== 0) {
      window.cancelAnimationFrame(marqueeRafRef.current)
      marqueeRafRef.current = 0
    }
    const queued = pendingMarqueeMoveRef.current
    pendingMarqueeMoveRef.current = null
    if (queued) flushMarqueeMove(queued.clientX, queued.clientY, queued.bypassSnap)
    marqueeRef.current = null
    const rect = marqueeLatestRef.current
    marqueeLatestRef.current = null
    setMarquee((current) => (current === null ? current : null))
    updateSnapView(null)
    if (!rect) return

    if (mq.mode === 'create') {
      setTool('select')
      if (rect.width >= 40 && rect.height >= 40) {
        const id = onAdd({
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.max(100, Math.round(rect.width)),
          height: Math.max(80, Math.round(rect.height)),
        })
        setSelection({ kind: 'frames', ids: [id] })
      }
      return
    }

    if (rect.width < MARQUEE_MIN && rect.height < MARQUEE_MIN) return
    const hits = manifest.frames.filter((frame) => intersects(rect, frame)).map((frame) => frame.id)
    if (hits.length === 0) return
    setSelection((current) => {
      const base = event.shiftKey && current ? selectedFrameIds(current) : []
      const ids = [...new Set([...base, ...hits])]
      return { kind: 'frames', ids }
    })
  }

  /** Grab the placement of every frame that will travel with this drag. */
  const beginDrag = useCallback(
    (frameId: string, edge: FrameDragEdge, additive: boolean): void => {
      const already = selectionRef.current?.kind === 'dom' ? [] : selectedFrameIds(selectionRef.current)
      let ids: string[]
      if (edge !== 'move') {
        // 手柄只对单选出现，起手先把选中收敛到它，后续的提交/引导线才有唯一主体。
        setSelection({ kind: 'frames', ids: [frameId] })
        ids = [frameId]
      } else if (additive) {
        selectFrame(frameId, true)
        ids = already.includes(frameId) ? already.filter((id) => id !== frameId) : [...already, frameId]
      } else if (already.includes(frameId)) {
        // Dragging a member of the current selection moves the whole group.
        ids = already
      } else {
        setSelection({ kind: 'frames', ids: [frameId] })
        ids = [frameId]
      }
      const origins = new Map<string, SnapRect>()
      for (const id of ids) {
        const frame = manifestRef.current.frames.find((entry) => entry.id === id)
        if (frame) origins.set(id, { x: frame.x, y: frame.y, width: frame.width, height: frame.height })
      }
      const originBounds = boundsOf([...origins.values()])
      if (!originBounds) return
      dragRef.current = {
        edge,
        origins,
        originBounds,
        primaryId: frameId,
        targets: snapTargetsOf(new Set(origins.keys())),
      }
    },
    [selectFrame, snapTargetsOf],
  )

  /**
   * 拖拽进行中：把原始指针位移换算成实时几何，顺带求吸附。
   *
   * 没吸上的轴照旧取整（frame 坐标一向是整数），吸上的轴用精确值——中线对齐在宽度
   * 奇偶不同时就是 .5，取整回去等于差 1px 没对上，引导线会显得在撒谎。
   */
  const applyDragDeltaNow = useCallback(
    (dx: number, dy: number, bypassSnap: boolean): void => {
      const drag = dragRef.current
      if (!drag) return
      const threshold = snapThreshold()
      if (drag.edge === 'move') {
        const moved = { ...drag.originBounds, x: drag.originBounds.x + dx, y: drag.originBounds.y + dy }
        const snap = bypassSnap ? NO_SNAP : solveSnap({ moving: moved, targets: drag.targets, threshold })
        const finalDx = snap.x ? dx + snap.x.offset : Math.round(dx)
        const finalDy = snap.y ? dy + snap.y.offset : Math.round(dy)
        const prev = moveDeltaRef.current
        if (!prev || prev.dx !== finalDx || prev.dy !== finalDy) {
          const nextDelta = { dx: finalDx, dy: finalDy }
          moveDeltaRef.current = nextDelta
          setMoveDelta(nextDelta)
        }
        const snapped = {
          ...drag.originBounds,
          x: drag.originBounds.x + finalDx,
          y: drag.originBounds.y + finalDy,
        }
        updateSnapView(snap.x || snap.y ? describeSnap(snapped, drag.targets, snap) : null)
        return
      }
      const edge = drag.edge
      const raw = applyResize(drag.originBounds, edge, dx, dy)
      const solution = bypassSnap
        ? NO_SNAP
        : solveSnap({ moving: raw, targets: drag.targets, threshold, edges: RESIZE_SNAP_EDGES[edge] })
      const { rect, snap } = applyResizeSnap(raw, edge, solution)
      const prev = resizeRectRef.current
      if (
        !prev ||
        prev.frameId !== drag.primaryId ||
        prev.rect.x !== rect.x ||
        prev.rect.y !== rect.y ||
        prev.rect.width !== rect.width ||
        prev.rect.height !== rect.height
      ) {
        const nextResize = { frameId: drag.primaryId, rect }
        resizeRectRef.current = nextResize
        setResizeRect(nextResize)
      }
      updateSnapView(snap.x || snap.y ? describeSnap(rect, drag.targets, snap) : null)
    },
    [snapThreshold, updateSnapView],
  )

  const handleDragDelta = useCallback(
    (dx: number, dy: number, bypassSnap: boolean): void => {
      if (!dragRef.current) return
      if (dragRafRef.current === 0) {
        applyDragDeltaNow(dx, dy, bypassSnap)
        dragRafRef.current = window.requestAnimationFrame(() => {
          dragRafRef.current = 0
          const queued = pendingDragDeltaRef.current
          pendingDragDeltaRef.current = null
          if (queued && dragRef.current) applyDragDeltaNow(queued.dx, queued.dy, queued.bypassSnap)
        })
      } else {
        pendingDragDeltaRef.current = { dx, dy, bypassSnap }
      }
    },
    [applyDragDeltaNow],
  )

  const commitDrag = useCallback((): void => {
    if (dragRafRef.current !== 0) {
      window.cancelAnimationFrame(dragRafRef.current)
      dragRafRef.current = 0
    }
    const queued = pendingDragDeltaRef.current
    pendingDragDeltaRef.current = null
    if (queued && dragRef.current) applyDragDeltaNow(queued.dx, queued.dy, queued.bypassSnap)

    const drag = dragRef.current
    dragRef.current = null
    const delta = moveDeltaRef.current
    const resize = resizeRectRef.current
    moveDeltaRef.current = null
    resizeRectRef.current = null
    setMoveDelta(null)
    setResizeRect(null)
    updateSnapView(null)
    if (!drag) return
    if (drag.edge === 'move') {
      if (!delta || (delta.dx === 0 && delta.dy === 0)) return
      const patches = new Map<string, Placement>()
      for (const [id, origin] of drag.origins)
        patches.set(id, { x: origin.x + delta.dx, y: origin.y + delta.dy })
      session.updateFramePlacements(patches)
      return
    }
    if (!resize) return
    session.updateFramePlacement(resize.frameId, resize.rect)
  }, [session, applyDragDeltaNow, updateSnapView])
  useEffect(
    () => () => {
      if (marqueeRafRef.current !== 0) window.cancelAnimationFrame(marqueeRafRef.current)
      if (dragRafRef.current !== 0) window.cancelAnimationFrame(dragRafRef.current)
    },
    [],
  )

  /** 圆角手柄松手：只落 manifest（圆角是画布显示，不改 tsx）。 */
  const commitRadius = useCallback(
    (frameId: string, radius: number): void => {
      session.updateFramePlacement(frameId, { radius })
    },
    [session],
  )

  /** FrameView 拖动/缩放要把指针位移换算成世界位移，但 zoom 不作为 prop 下发。 */
  const getZoom = useCallback((): number => viewportRef.current.zoom, [])
  const worldStyle = useMemo(
    () =>
      ({
        transform: view.worldTransform,
        transformOrigin: '0 0',
        // frame 标题与手柄按它反向缩放。走 CSS 变量而不是 prop：否则每个 wheel
        // tick 都要重渲染全部 FrameView，而这里只是改一个元素的 style。
        '--vetd-lscale': inverseScale(viewport.zoom),
        // 刻意不加 will-change / translateZ：这一层的包围盒覆盖所有 frame，
        // 动辄上万像素，强行提升成合成层会超出 GPU 纹理上限，合成器降级后
        // 整窗口撕裂闪烁。让浏览器自己决定要不要提升。
      }) as CSSProperties,
    [view.worldTransform, viewport.zoom],
  )
  const chosen = selection?.kind === 'frames' ? selection.ids : []
  const cancel = () => {
    marqueeRef.current = null
    setMarquee(null)
    updateSnapView(null)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <>
      <div
        className={
          'vetd-canvas-bg ' +
          (view.interacting ? 'vetd-interacting ' : '') +
          (moveDelta || resizeRect || marquee ? 'vetd-dragging ' : '') +
          (panActive ? 'panning' : tool !== 'select' ? 'drawing' : '')
        }
        ref={containerRef}
        role="application"
        aria-label="设计画布"
        tabIndex={-1}
        onPointerDown={onBackgroundPointerDown}
        onPointerMove={onBackgroundPointerMove}
        onPointerUp={onBackgroundPointerUp}
        onPointerCancel={(e) => {
          view.endPan(e.pointerId)
          cancel()
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <CanvasDotGlow />
        <div ref={worldRef} className="world" style={worldStyle}>
          {doc.frames.map((frame) => (
            <FrameView
              key={frame.id}
              frame={frame}
              getZoom={getZoom}
              selected={chosen.includes(frame.id)}
              interactive={tool === 'select' && !panActive}
              resizable={chosen.length === 1}
              actions={
                chosen.length === 1 &&
                chosen[0] === frame.id &&
                !view.interacting &&
                !panActive &&
                !moveDelta &&
                !resizeRect &&
                tool === 'select'
                  ? frameActions(frame, view)
                  : null
              }
              moveDelta={dragRef.current?.origins.has(frame.id) ? moveDelta : null}
              resizeRect={resizeRect?.frameId === frame.id ? resizeRect.rect : null}
              play={() => onPlay(frame.id)}
              rename={() => onRename(frame)}
              onDragStart={beginDrag}
              onDragDelta={handleDragDelta}
              onDragEnd={commitDrag}
              onRadiusCommit={commitRadius}
            >
              {render(frame, view, panActive || tool === 'frame')}
            </FrameView>
          ))}
          {marquee && (
            <div
              className="marquee"
              style={{ left: marquee.x, top: marquee.y, width: marquee.width, height: marquee.height }}
            />
          )}
          {snapView ? (
            <SnapGuides guides={snapView.guides} gaps={snapView.gaps} scale={1 / viewport.zoom} />
          ) : null}
        </div>
      </div>
      {footer(view, fit)}
    </>
  )
})
