import { useMemo, type ReactNode } from 'react'
import {
  ChevronDown,
  Download,
  History,
  Layers,
  MessageCircle,
  PanelRight,
  Plus,
  Settings2,
  Sparkles,
  Maximize2,
  X,
  Link2,
  ScanLine,
  ShieldCheck,
  Home as HomeIcon,
} from 'lucide-react'
import type { Frame } from '../shared/document'
import { type ViewportController } from '../vetta/canvas/use-viewport'
import { ControlBar, type CanvasTool } from '../vetta/canvas/ControlBar'
import { BottomPanel, BOTTOM_PANEL_LIFT } from '../vetta/canvas/BottomPanel'
import { FrameSizePanel, sizeIcon } from '../vetta/canvas/FrameSizeUi'
import { densityOf, useWidthLevel } from '../vetta/canvas/responsive'
import { FrameMenu, frameMenuIcons, type FrameMenuItem } from '../vetta/canvas/FrameMenu'
import { formatSize } from '../vetta/vetd/size-presets'
import { tools, keys, names } from './Panels'

export function Modes({
  preview,
  enter,
  exit,
  disabled,
}: {
  preview: boolean
  enter?: () => void
  exit?: () => void
  disabled?: boolean
}) {
  return (
    <div className="glass modes" role="group" aria-label="设计 / 交互模式">
      <button type="button" title={preview ? '退出预览' : '设计模式'} aria-pressed={!preview} onClick={exit}>
        设计
      </button>
      <button
        type="button"
        title={preview ? '交互模式' : '预览交互'}
        aria-pressed={preview}
        onClick={enter}
        disabled={disabled}
      >
        交互
      </button>
    </div>
  )
}

type TopProps = {
  title: string
  status: ReactNode
  left: boolean
  right: boolean
  online: boolean
  auth: boolean
  canPlay: boolean
  pending: number
  home: () => void
  library: () => void
  add: () => void
  layers: () => void
  props: () => void
  history: () => void
  share: () => void
  account: () => void
  deliver: () => void
  comments: () => void
  agent: () => void
  reference: () => void
  preview: () => void
}
export function Corners(p: TopProps) {
  return (
    <header className="corners">
      <div className="northWest">
        {p.online && (
          <button
            className="panelToggle"
            title="返回项目首页"
            aria-label="返回项目首页"
            onClick={p.home}
          >
            <HomeIcon />
          </button>
        )}
        <button
          className="panelToggle"
          aria-pressed={p.left}
          title="图层面板"
          aria-label="图层面板"
          onClick={p.layers}
        >
          <Layers />
        </button>
        <button className="title" title="画布文件" onClick={p.library}>
          <span>{p.title}</span>
          <ChevronDown />
        </button>
        <button className="addDoc" title="新建空白画布" aria-label="新建空白画布" onClick={p.add}>
          <Plus />
        </button>
        {p.status}
      </div>
      <div className="northEast">
        <div className="glass actionsCluster">
          <button aria-label="连接 Agent" title="与 Codex 协作" onClick={p.agent}>
            <Sparkles />
          </button>
          <button aria-label="网页还原" title="网页还原 · 参考图与像素对照" onClick={p.reference}>
            <ScanLine />
          </button>
          <button title="批注列表" aria-label="批注列表" onClick={p.comments}>
            <MessageCircle />
            {p.pending > 0 && <span>{p.pending}</span>}
          </button>
          <button title="属性面板" aria-label="属性面板" aria-pressed={p.right} onClick={p.props}>
            <PanelRight />
          </button>
          {p.auth && (
            <button title="账号与退出登录" aria-label="账号与安全" onClick={p.account}>
              <ShieldCheck />
            </button>
          )}
        </div>
        {p.online && (
          <button title="分享只读预览" className="glass shareAction" onClick={p.share}>
            <Link2 />
            <span>分享</span>
          </button>
        )}
        {p.online && (
          <button title="版本历史" className="glass historyAction" onClick={p.history}>
            <History />
            <span>版本历史</span>
          </button>
        )}
        <button className="glass exportAction" title="导出与交付" onClick={p.deliver}>
          <Download />
          <span>导出</span>
          <ChevronDown size={12} />
        </button>
        <Modes preview={false} enter={p.preview} disabled={!p.canPlay} />
      </div>
    </header>
  )
}
export function FrameActions({
  frame,
  view,
  ask,
  run,
  size,
  inspect,
  zoom,
  online,
}: {
  frame: Frame
  view: ViewportController
  ask: () => void
  run: () => void
  size: () => void
  inspect: () => void
  zoom: () => void
  online: boolean
}) {
  const v = view.viewport
  const left = v.x + frame.x * v.zoom
  const top = v.y + frame.y * v.zoom
  const side =
    left >= 148 ? 'left' : view.sizeRef.current.width - left - frame.width * v.zoom > 148 ? 'right' : 'above'
  const items: FrameMenuItem[] = [
    {
      key: 'ask',
      variant: 'hero',
      icon: online ? <Sparkles /> : <Settings2 />,
      label: online ? '交给 Codex' : '编辑属性',
      caption: frame.title,
      onSelect: online ? ask : inspect,
    },
    { key: 'run', icon: frameMenuIcons.run, label: '运行交互', onSelect: run },
    { key: 'size', icon: sizeIcon, label: formatSize(frame), hint: '调整画框尺寸', onSelect: size },
    { key: 'zoom', icon: <Maximize2 />, label: '聚焦画框', onSelect: zoom },
  ]
  if (side === 'above' && top < 114) return null
  return (
    <div className={'frameActions at-' + side}>
      <FrameMenu items={items} />
    </div>
  )
}

type DockProps = {
  view: ViewportController
  reset: () => void
  tool: string
  choose: (t: string) => void
  showNotes: boolean
  toggleNotes: () => void
  pending: number
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  draw: boolean
  toggleDraw: () => void
  sizeTarget?: Frame
  onPreset: (width: number, height: number, radius: number) => void
}
const drawTools = [
  'rect',
  'ellipse',
  'line',
  'path',
  'text',
  'button',
  'input',
  'image',
  'icon',
  'switch',
  'checkbox',
  'selectbox',
] as const
export function Dock(p: DockProps) {
  const density = useWidthLevel(p.view.containerRef, densityOf, densityOf(1100))
  const zoom = useMemo(
    () => ({ get: () => p.view.viewportRef.current.zoom, subscribe: p.view.subscribeZoom }),
    [p.view.viewportRef, p.view.subscribeZoom],
  )
  const sizes = p.tool === 'frame' || !!p.sizeTarget
  const open = p.draw || sizes
  const drawing = drawTools.some((k) => k === p.tool)
  const close = () => p.choose('select')
  return (
    <>
      <ControlBar
        tool={(p.sizeTarget ? 'frame' : drawing ? 'select' : p.tool) as CanvasTool}
        zoom={zoom}
        history={{
          canUndo: p.canUndo,
          canRedo: p.canRedo,
          undoLabel: null,
          redoLabel: null,
          onUndo: p.undo,
          onRedo: p.redo,
        }}
        pendingNotes={p.pending}
        notesVisible={p.showNotes}
        onToggleNotes={p.toggleNotes}
        density={density.dock}
        lift={open ? BOTTOM_PANEL_LIFT : 0}
        designSystemsActive={p.draw || drawing}
        onDesignSystems={p.toggleDraw}
        onToolChange={(t) => p.choose(t === 'frame' && sizes ? 'select' : t)}
        onZoomDelta={p.view.zoomBy}
        onZoomReset={p.reset}
      />
      <BottomPanel open={open} label={sizes ? '画框尺寸' : '绘图工具'}>
        {sizes ? (
          <FrameSizePanel
            target={p.sizeTarget ? { name: p.sizeTarget.title, size: p.sizeTarget } : null}
            onPick={(rect, r) => p.onPreset(rect.width, rect.height, r)}
          />
        ) : (
          <div className="drawChooser">
            <div className="between">
              <b>绘图工具</b>
              <small>选中工具在画框内绘制，也可以拖入组件</small>
              <button title="收起" onClick={close}>
                <X />
              </button>
            </div>
            <div className="drawChoices">
              {drawTools.map((id) => {
                const Icon = tools[id],
                  hot = Object.keys(keys).find((k) => keys[k] === id)
                return (
                  <button
                    key={id}
                    data-tool={id}
                    draggable={id !== 'path'}
                    onDragStart={(e) =>
                      e.dataTransfer.setData('application/x-huaye', id === 'selectbox' ? 'select' : id)
                    }
                    onClick={() => p.choose(id)}
                    title={names[id]}
                  >
                    <Icon />
                    <span>{names[id]}</span>
                    {hot && <kbd>{hot.toUpperCase()}</kbd>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </BottomPanel>
    </>
  )
}
