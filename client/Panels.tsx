import { useState } from 'react'
import {
  Layers,
  Square,
  Type,
  RectangleHorizontal,
  TextCursorInput,
  Circle,
  Image as ImageIcon,
  ToggleRight,
  CheckSquare,
  Minus,
  Frame as FrameIcon,
  MousePointer2,
  Hand,
  PenLine,
  ChevronDown,
  Lock,
  Unlock,
  EyeOff,
  Eye,
  Component,
  MessageCircle,
  Link,
  Plus,
  LayoutTemplate,
  Scan,
  Shapes,
} from 'lucide-react'
import { type Selection, type Doc, type Kind, kinds, types, frameOf, label } from '../shared/document'
import { type Edit } from './LayerEditor'

export const tools = {
  select: MousePointer2,
  hand: Hand,
  frame: FrameIcon,
  rect: Square,
  ellipse: Circle,
  line: Minus,
  path: PenLine,
  text: Type,
  button: RectangleHorizontal,
  input: TextCursorInput,
  image: ImageIcon,
  icon: Shapes,
  switch: ToggleRight,
  checkbox: CheckSquare,
  selectbox: ChevronDown,
  note: MessageCircle,
}
export const names: Record<string, string> = {
  ...kinds,
  selectbox: '下拉框',
  select: '选择',
  hand: '拖动画布',
  frame: '新建画框',
  note: '添加批注',
}
export const keys: Record<string, string> = {
  v: 'select',
  h: 'hand',
  f: 'frame',
  r: 'rect',
  o: 'ellipse',
  l: 'line',
  p: 'path',
  t: 'text',
  b: 'button',
  i: 'input',
  c: 'note',
}
export const ToolIcon = ({ kind }: { kind: Kind }) => {
  const Icon = tools[kind === 'select' ? 'selectbox' : kind]
  return <Icon />
}
type Props = {
  doc: Doc
  s: Selection
  pick: (s: Selection) => void
  edit: Edit
  focus: (id: string) => void
  add: () => void
  insert: (k: Kind) => void
  arrange: () => void
}
export function Library({ doc, s, pick, edit, focus, add, insert, arrange }: Props) {
  const [tab, change] = useState('layers')
  const f = frameOf(doc, s) || doc.frames.find((x) => x.id === doc.entry) || doc.frames[0]
  const [drag, setDrag] = useState('')
  const [term, filter] = useState('')
  return (
    <>
      <div className="barTabs">
        <button className={tab === 'layers' ? 'chosen' : ''} onClick={() => change('layers')}>
          <Layers />
          图层
        </button>
        <button className={tab === 'tools' ? 'chosen' : ''} onClick={() => change('tools')}>
          <Component />
          组件
        </button>
      </div>
      {tab === 'layers' ? (
        <>
          <div className="libSection">
            <div className="between">
              <b>
                画框 <small>{doc.frames.length}</small>
              </b>
              <div className="row">
                <button onClick={arrange} disabled={doc.frames.length < 2} title="自动排列画框">
                  <LayoutTemplate />
                </button>
                <button onClick={add} title="添加画框">
                  <Plus />
                </button>
              </div>
            </div>
            <div className="pages">
              {doc.frames.map((page) => (
                <button
                  key={page.id}
                  data-page={page.id}
                  className={'item ' + (f?.id === page.id ? 'on' : '')}
                  onClick={() => {
                    pick({ kind: 'frames', ids: [page.id] })
                    focus(page.id)
                  }}
                  title={page.title}
                >
                  <FrameIcon />
                  <span>{page.title}</span>
                  {page.id === (doc.entry || doc.frames[0]?.id) && <small className="startPage">起点</small>}
                </button>
              ))}
            </div>
            {!doc.frames.length && (
              <button className="secondary" onClick={add}>
                <Plus />
                新建画框
              </button>
            )}
          </div>
          {f && (
            <div className="tree">
              <div className="libSection thin">
                <div className="between">
                  <b>
                    图层 <small>{f.nodes.length}</small>
                  </b>
                  <button title="定位当前画框" onClick={() => focus(f.id)}>
                    <Scan />
                  </button>
                </div>
                {f.nodes.length > 7 && (
                  <input
                    aria-label="搜索图层"
                    className="search"
                    value={term}
                    onChange={(e) => filter(e.target.value)}
                    placeholder="搜索图层…"
                  />
                )}
              </div>
              <div className="scrollTree">
                {f.nodes.length === 0 && <p>从下方工具栏选一个工具，在画框内点击或拖动。</p>}
                {[...f.nodes]
                  .reverse()
                  .filter((n) =>
                    (label(n) + ' ' + kinds[n.type] + ' ' + n.id).toLowerCase().includes(term.toLowerCase()),
                  )
                  .map((n) => {
                    const active = s?.kind === 'dom' && s.ids.includes(n.id)
                    const flip = (key: 'locked' | 'hidden') =>
                      edit((d) => {
                        const node = d.frames.find((a) => a.id === f.id)!.nodes.find((x) => x.id === n.id)!
                        node[key] = !node[key]
                      })
                    return (
                      <div
                        key={n.id}
                        data-layer={n.id}
                        className={'item layer ' + (active ? 'on ' : '') + (n.hidden ? 'muted ' : '')}
                        draggable
                        onDragStart={(e) => {
                          setDrag(n.id)
                          e.dataTransfer.setData('text/huaye-layer', n.id)
                        }}
                        onDragEnd={() => setDrag('')}
                        onDragOver={(e) => {
                          if (drag) e.preventDefault()
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          if (!drag || drag === n.id) return
                          edit((d) => {
                            const nodes = d.frames.find((a) => a.id === f.id)!.nodes
                            const from = nodes.findIndex((x) => x.id === drag),
                              to = nodes.findIndex((x) => x.id === n.id)
                            if (from >= 0) nodes.splice(to, 0, ...nodes.splice(from, 1))
                          })
                          setDrag('')
                        }}
                      >
                        <button
                          className="layerName"
                          title={label(n)}
                          onClick={(e) => {
                            const base = e.shiftKey && s?.kind === 'dom' && s.frameId === f.id ? s.ids : []
                            const ids = base.includes(n.id) ? base.filter((id) => id !== n.id) : [...base, n.id]
                            pick(
                              ids.length
                                ? { kind: 'dom', ids, frameId: f.id }
                                : { kind: 'frames', ids: [f.id] },
                            )
                          }}
                        >
                          <ToolIcon kind={n.type} />
                          <span>{label(n)}</span>
                        </button>
                        {n.action && (
                          <i title="已绑定交互">
                            <Link />
                          </i>
                        )}
                        <button
                          className={'opt ' + (n.locked ? 'visible' : '')}
                          title={n.locked ? '解锁图层' : '锁定图层'}
                          onClick={() => flip('locked')}
                        >
                          {n.locked ? <Lock /> : <Unlock />}
                        </button>
                        <button
                          className={'opt ' + (n.hidden ? 'visible' : '')}
                          title={n.hidden ? '显示图层' : '隐藏图层'}
                          onClick={() => flip('hidden')}
                        >
                          {n.hidden ? <EyeOff /> : <Eye />}
                        </button>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="libSection catalog">
          <div className="between">
            <b>基础组件</b>
          </div>
          <div className="grid2">
            {types
              .filter((t) => t !== 'path')
              .map((kind) => (
                <button
                  key={kind}
                  onClick={() => insert(kind)}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('application/x-huaye', kind)}
                >
                  <ToolIcon kind={kind} />
                  {kinds[kind]}
                </button>
              ))}
          </div>
          <p>拖到画框上指定位置，或点击插入到当前画框。选中组件后可在右侧绑定交互。</p>
        </div>
      )}
    </>
  )
}
