// Derived from Open Vetta, Copyright 2026 Vetta (Apache-2.0).
// Changed: render editable React layers in place of the desktop raster/iframe host.
import {
  memo,
  useEffect,
  useState,
  useRef,
  useCallback,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { frameRadius } from '../vetd/manifest-types'
import { FrameRadiusHandles } from './FrameRadiusHandles'
import type { Frame, Rect } from '../../shared/document'
import { Play } from 'lucide-react'
type ResizeEdge = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 's'
/** 一次拖拽在改什么：整体位置，还是某条边/某个角。 */
export type FrameDragEdge = ResizeEdge | 'move'
interface DragState {
  pointerId: number
  startX: number
  startY: number
  edge: FrameDragEdge
}
const ALL_HANDLES: readonly { edge: ResizeEdge; className: string }[] = [
  { edge: 'nw', className: '-left-1 -top-1 cursor-nwse-resize' },
  { edge: 'ne', className: '-right-1 -top-1 cursor-nesw-resize' },
  { edge: 'sw', className: '-bottom-1 -left-1 cursor-nesw-resize' },
  { edge: 'se', className: '-bottom-1 -right-1 cursor-nwse-resize' },
  { edge: 'e', className: '-right-1 top-1/2 -translate-y-1/2 cursor-ew-resize' },
  { edge: 's', className: '-bottom-1 left-1/2 -translate-x-1/2 cursor-ns-resize' },
]
interface Props {
  frame: Frame
  interactive: boolean
  resizable: boolean
  selected: boolean
  getZoom: () => number
  resizeRect: Rect | null
  moveDelta: { dx: number; dy: number } | null
  onDragStart: (id: string, edge: FrameDragEdge, add: boolean) => void
  onDragDelta: (dx: number, dy: number, bypass: boolean) => void
  onDragEnd: () => void
  onRadiusCommit: (id: string, value: number) => void
  play: () => void
  rename: () => void
  actions: ReactNode
  children: ReactNode
}
export const FrameView = memo(function FrameView({
  frame,
  interactive,
  resizable,
  selected,
  getZoom,
  resizeRect,
  moveDelta,
  onDragStart,
  onDragDelta,
  onDragEnd,
  onRadiusCommit,
  play,
  rename,
  actions,
  children,
}: Props) {
  const dragRef = useRef<DragState | null>(null)
  const [dragging, setDragging] = useState(false)
  const rect = resizeRect ?? {
    x: frame.x + (moveDelta?.dx ?? 0),
    y: frame.y + (moveDelta?.dy ?? 0),
    width: frame.width,
    height: frame.height,
  }

  // 圆角手柄拖拽中的实时值；松手后清掉，回到 manifest 里落盘的值。
  const [radiusDraft, setRadiusDraft] = useState<number | null>(null)
  const maxRadius = Math.min(rect.width, rect.height) / 2
  const radius = Math.min(radiusDraft ?? frameRadius(frame), maxRadius)
  const windowDragCleanupRef = useRef<(() => void) | null>(null)
  const detachWindowDrag = useCallback((): void => {
    windowDragCleanupRef.current?.()
    windowDragCleanupRef.current = null
  }, [])
  useEffect(() => detachWindowDrag, [detachWindowDrag])

  const finishDrag = (pointerId: number): void => {
    const drag = dragRef.current
    if (!drag || pointerId !== drag.pointerId) return
    dragRef.current = null
    detachWindowDrag()
    setDragging(false)
    onDragEnd()
  }
  const finishRef = useRef(finishDrag)
  finishRef.current = finishDrag

  const beginDrag = (event: ReactPointerEvent, edge: DragState['edge']): void => {
    // 只认左键：右键要留给上下文菜单，捕获指针会把后续事件都劫走。
    if (event.button !== 0) return
    // 这里不能再拦 entered：元素选择开着时画面区已经归 iframe，标题栏和四角手柄
    // 就是移动/缩放仅剩的入口，拦掉等于选中之后 frame 再也动不了。
    if (!interactive) return
    event.preventDefault()
    event.stopPropagation()
    onDragStart(frame.id, edge, event.shiftKey)
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    setDragging(true)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      edge,
    }
    // 只在拖拽进行期间挂 window 兜底收尾：拖拽起手的元素若中途让位给 iframe，
    // pointerup 会绕过它，靠这里保证收尾，空闲 frame 不常驻全局监听。
    detachWindowDrag()
    const onWindowUp = (up: PointerEvent): void => finishRef.current(up.pointerId)
    window.addEventListener('pointerup', onWindowUp)
    window.addEventListener('pointercancel', onWindowUp)
    windowDragCleanupRef.current = () => {
      window.removeEventListener('pointerup', onWindowUp)
      window.removeEventListener('pointercancel', onWindowUp)
    }
  }

  const moveDrag = (event: ReactPointerEvent): void => {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    // 按键早就松开了却还在收到移动，说明那次 pointerup 落到了别处（跨源 iframe 里
    // 松手、起手的元素中途没了…）。就地收尾，别让 frame 继续跟着指针跑。
    if (event.buttons === 0) {
      finishDrag(event.pointerId)
      return
    }
    const zoom = getZoom()
    // 不取整：整数化与吸附都在画布侧，命中吸附时结果可能带小数（中线对齐）。
    onDragDelta(
      (event.clientX - drag.startX) / zoom,
      (event.clientY - drag.startY) / zoom,
      event.metaKey || event.ctrlKey,
    )
  }

  const endDrag = (event: ReactPointerEvent): void => finishDrag(event.pointerId)
  const labelScale = 'var(--vetd-lscale, 1)'
  const handleRadiusCommit = useCallback(
    (value: number) => onRadiusCommit(frame.id, value),
    [onRadiusCommit, frame.id],
  )
  const handles = ALL_HANDLES
  return (
    <div
      className={'vframe ' + (selected ? 'chosen ' : '') + (dragging ? 'moving' : '')}
      data-frame={frame.id}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, borderRadius: radius }}
    >
      <div
        className="frameCap"
        style={{ transform: 'scale(' + labelScale + ')', width: 'calc(100% / ' + labelScale + ')' }}
        onPointerDown={(e) => beginDrag(e, 'move')}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onDoubleClick={rename}
      >
        <span>{frame.title}</span>
        <small>
          {Math.round(rect.width)} × {Math.round(rect.height)}
        </small>
        <button
          className="playCap"
          title="从此页预览"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={play}
        >
          <Play size={13} fill="currentColor" />
        </button>
      </div>
      <div className="frameSurface" style={{ background: frame.fill ?? '#fff' }}>
        {children}
      </div>
      {/* 圆角手柄：和缩放手柄一样只对单独选中的 frame 出现，落在角的内侧。 */}
      {selected && resizable && interactive ? (
        <FrameRadiusHandles
          radius={radius}
          max={maxRadius}
          getZoom={getZoom}
          onDraft={setRadiusDraft}
          onCommit={handleRadiusCommit}
        />
      ) : null}
      {actions}
      {selected && resizable && interactive
        ? handles.map(({ edge }) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: resize handle
            <div
              key={edge}
              data-resize={edge}
              className={'frameHandle edge-' + edge}
              style={{ transform: `scale(${labelScale})` }}
              onPointerDown={(event) => beginDrag(event, edge)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
            />
          ))
        : null}
    </div>
  )
})
