import { useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Heart,
  Bookmark,
  Star,
  Search,
  Plus,
  Check,
  X,
  Ellipsis,
  MapPin,
  Calendar,
  Menu,
  Send,
  Camera,
  House,
  User,
  Settings,
  Bell,
  Share2,
  Clock,
  Compass,
  Trash2,
  Pencil,
  Folder,
  Mail,
  Download,
  Play,
  Image,
  Map,
  ShoppingBag,
  Lock,
  ShoppingCart,
  Eye,
  ListFilter,
  Upload,
  ChevronDown,
  Sparkles,
  LayoutGrid,
  Wifi,
  BatteryFull,
  Signal,
} from 'lucide-react'
import type { NodeData, Frame, Doc } from '../shared/document'
import { covers } from './covers'
export const icons = {
  arrow: ArrowRight,
  back: ArrowLeft,
  right: ChevronRight,
  heart: Heart,
  bookmark: Bookmark,
  star: Star,
  search: Search,
  plus: Plus,
  check: Check,
  close: X,
  more: Ellipsis,
  pin: MapPin,
  calendar: Calendar,
  menu: Menu,
  send: Send,
  camera: Camera,
  home: House,
  user: User,
  settings: Settings,
  bell: Bell,
  share: Share2,
  time: Clock,
  compass: Compass,
  trash: Trash2,
  edit: Pencil,
  folder: Folder,
  mail: Mail,
  download: Download,
  play: Play,
  image: Image,
  map: Map,
  bag: ShoppingBag,
  lock: Lock,
  cart: ShoppingCart,
  eye: Eye,
  filter: ListFilter,
  upload: Upload,
  down: ChevronDown,
  sparkles: Sparkles,
  grid: LayoutGrid,
  wifi: Wifi,
  battery: BatteryFull,
  signal: Signal,
}
export const nodeRect = (n: NodeData): CSSProperties => ({
  position: 'absolute',
  left: n.x,
  top: n.y,
  width: n.width,
  height: n.height,
  transform: n.rotate ? 'rotate(' + n.rotate + 'deg)' : undefined,
  boxSizing: 'border-box',
})
export const layerStyle = (n: NodeData): CSSProperties => {
  const border = n.border ?? 0,
    slider = n.type === 'switch',
    tick = n.type === 'checkbox'
  return {
    boxSizing: 'border-box',
    width: '100%',
    height: '100%',
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: n.align === 'center' ? 'center' : n.align === 'right' ? 'flex-end' : 'flex-start',
    fontSize: n.size ?? 16,
    fontWeight: n.weight ?? 400,
    fontFamily: n.fontFamily ?? 'Inter, "PingFang SC", "Microsoft YaHei", system-ui,sans-serif',
    lineHeight: typeof n.lineHeight === 'number' ? n.lineHeight + 'px' : n.lineHeight ?? 1.32,
    letterSpacing: n.letterSpacing,
    textAlign: n.align ?? 'left',
    whiteSpace: n.whiteSpace ?? 'pre-wrap',
    overflowWrap: 'anywhere',
    overflow: 'hidden',
    borderRadius: n.type === 'ellipse' || slider ? '50% / 50%' : (n.radius ?? 0),
    color: n.color || '#242833',
    opacity: n.opacity ?? 1,
    border: border && n.type !== 'path' ? border + 'px solid ' + (n.stroke || '#989DA7') : 'none',
    background: slider || tick ? 'transparent' : (n.fill ?? 'transparent'),
    boxShadow: n.shadow ? '0 6px 21px rgba(30,33,50,.13)' : undefined,
    padding: ['input', 'select'].includes(n.type) ? '0 12px' : 0,
    userSelect: 'none',
  }
}
export function LayerFace({
  node: n,
  assets,
  live = false,
}: {
  node: NodeData
  assets: Doc['assets']
  live?: boolean
}) {
  const [on, set] = useState(n.active ?? false)
  const style = layerStyle(n)
  const Icon = icons[n.icon || 'heart']
  const input = {
    font: 'inherit',
    width: '100%',
    height: '100%',
    padding: 0,
    margin: 0,
    color: 'inherit',
    border: 0,
    outline: 0,
    background: 'transparent',
    boxShadow: 'none',
    userSelect: 'text',
  } as CSSProperties
  const select = () => {
    if (live) set(!on)
  }
  const name = n.name || n.text || n.type
  const src = n.asset ? assets[n.asset] : covers[n.picture || 'blank']
  const options = (n.text || '请选择').split('|')
  switch (n.type) {
    case 'input':
      return (
        <div style={style}>
          {live ? <input aria-label={name} placeholder={n.text} style={input} /> : n.text}
        </div>
      )
    case 'select':
      return (
        <div style={style}>
          {live ? (
            <select aria-label={name} style={input}>
              {options.map((s, i) => (
                <option key={i}>{s}</option>
              ))}
            </select>
          ) : (
            <>
              <span style={{ flex: 1 }}>{options[0]}</span>
              <ChevronDown size={16} />
            </>
          )}
        </div>
      )
    case 'icon':
      return (
        <div style={{ ...style, justifyContent: 'center' }}>
          <Icon width="100%" height="100%" strokeWidth={1.85} fill={n.active ? 'currentColor' : 'none'} />
        </div>
      )
    case 'image':
      return (
        <div style={style}>
          <img
            alt={n.name || ''}
            draggable={false}
            style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }}
            src={src}
          />
        </div>
      )
    case 'switch':
      return (
        <div
          style={{
            ...style,
            borderRadius: n.height,
            cursor: live ? 'pointer' : undefined,
            background: on ? n.fill : '#dcdfe5',
          }}
          role="switch"
          aria-label={name}
          aria-checked={on}
          tabIndex={live ? 0 : -1}
          onClick={select}
          onKeyDown={(e) => {
            if (e.key === ' ') select()
          }}
        >
          <div
            style={{
              width: n.height - 6,
              height: n.height - 6,
              background: '#fff',
              borderRadius: '50%',
              position: 'absolute',
              left: on ? n.width - n.height + 3 : 3,
              transition: 'left .15s',
            }}
          />
        </div>
      )
    case 'checkbox':
      return (
        <div
          role="checkbox"
          aria-label={name}
          aria-checked={on}
          tabIndex={live ? 0 : -1}
          onClick={select}
          onKeyDown={(e) => {
            if (e.key === ' ') select()
          }}
          style={{ ...style, gap: 8, cursor: live ? 'pointer' : undefined }}
        >
          <span
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 17,
              height: 17,
              borderRadius: 5,
              flexShrink: 0,
              background: on ? n.fill : 'transparent',
              border: '1px solid ' + (on ? n.fill : '#a4a7b5'),
            }}
          >
            {on && <Check size={14} color="#fff" />}
          </span>
          {n.text}
        </div>
      )
    case 'path':
      return (
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          style={{ overflow: 'visible', opacity: n.opacity ?? 1 }}
        >
          <polyline
            points={(n.path || []).map((p) => p.join(',')).join(' ')}
            stroke={n.color || '#22283c'}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={n.border || 3}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )
    default:
      return <div style={style}>{n.text}</div>
  }
}

export function InteractivePage({
  doc,
  frame,
  navigate,
  back,
  close,
  onAction,
}: {
  doc: Doc
  frame: Frame
  navigate: (id: string) => void
  back: () => void
  close?: () => void
  onAction?: (text: string) => void
}) {
  const [modal, setModal] = useState<string | null>(null)
  const [toggled, setToggled] = useState<string[]>([])
  const [tip, setTip] = useState('')
  const popup = doc.frames.find((f) => f.id === modal)
  function act(n: NodeData) {
    const a = n.action
    if (!a) return
    onAction?.((n.text || n.name || n.id) + ' · ' + a.type)
    if (a.type === 'goto') navigate(a.target!)
    if (a.type === 'open') setModal(a.target!)
    if (a.type === 'back') (close || back)()
    if (a.type === 'close') (close || back)()
    if (a.type === 'toast') {
      setTip(a.message || '已完成')
      setTimeout(() => setTip(''), 1900)
    }
    if (a.type === 'toggle') {
      const target = a.target!
      setToggled((prev) => (prev.includes(target) ? prev.filter((i) => i !== target) : [...prev, target]))
    }
  }
  return (
    <div
      style={{
        position: 'relative',
        boxSizing: 'border-box',
        overflow: 'hidden',
        background: frame.fill || '#fff',
        width: frame.width,
        height: frame.height,
        borderRadius: frame.radius || 0,
      }}
    >
      {frame.nodes.map((n) =>
        !!n.hidden === toggled.includes(n.id) ? (
          <div
            key={n.id}
            data-element={n.id}
            style={{
              ...nodeRect(n),
              cursor: n.action ? 'pointer' : undefined,
              pointerEvents:
                n.action || ['input', 'switch', 'checkbox', 'select'].includes(n.type) ? 'auto' : 'none',
            }}
            role={n.action ? 'button' : undefined}
            tabIndex={n.action ? 0 : undefined}
            aria-label={n.action ? n.text || n.name || n.id : undefined}
            onClick={n.action ? () => act(n) : undefined}
            onKeyDown={(e) => {
              if (n.action && e.key === 'Enter') act(n)
            }}
          >
            <LayerFace node={n} assets={doc.assets} live />
          </div>
        ) : null,
      )}
      {popup && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: '#11172d63',
            display: 'grid',
            placeItems: 'center',
          }}
          onClick={() => setModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              transform:
                'scale(' +
                Math.min(1, (frame.width - 20) / popup.width, (frame.height - 20) / popup.height) +
                ')',
              position: 'absolute',
            }}
          >
            <InteractivePage
              doc={doc}
              frame={popup}
              close={() => setModal(null)}
              navigate={navigate}
              back={back}
              onAction={onAction}
            />
          </div>
        </div>
      )}
      {tip && (
        <div
          role="status"
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 36,
            transform: 'translateX(-50%)',
            background: '#191b25',
            color: '#fff',
            padding: '10px 18px',
            borderRadius: 12,
            fontSize: 14,
            whiteSpace: 'nowrap',
          }}
        >
          {tip}
        </div>
      )}
    </div>
  )
}
