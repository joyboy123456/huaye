import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Circle,
  Eye,
  EyeOff,
  Frame as FrameIcon,
  Image,
  Keyboard,
  Layers,
  Lock,
  LockOpen,
  Minus,
  MousePointerClick,
  Play,
  Plus,
  Square,
  TextCursorInput,
  ToggleRight,
  Type,
} from 'lucide-react'
import { frameOf, kinds, label, type Doc, type Selection, type Kind } from '../../shared/document'
import { covers } from '../covers'

export const tabs = ['对话', '图层', '页面', '组件', '素材'] as const
export type Tab = (typeof tabs)[number]
export type LibraryItem = { type: Kind; picture?: keyof typeof covers; asset?: string }

type Props = {
  doc: Doc
  selection: Selection
  tab: Tab
  disabled: boolean
  choose: (selection: Selection, focus?: boolean) => void
  edit: (fn: (d: Doc) => void) => void
  preview: (id: string) => void
  add: (item: LibraryItem) => void
  upload: () => void
  insert: () => void
  inspect: () => void
}

const widgets = [
  ['text', Type],
  ['button', MousePointerClick],
  ['input', TextCursorInput],
  ['select', Keyboard],
  ['switch', ToggleRight],
  ['checkbox', Check],
  ['rect', Square],
  ['ellipse', Circle],
  ['line', Minus],
  ['icon', Eye],
] as const

export function Sidebar({
  doc,
  selection,
  tab,
  choose,
  edit,
  preview,
  add,
  upload,
  insert,
  disabled,
  inspect,
}: Props) {
  const [search, query] = useState('')
  const frame = frameOf(doc, selection) || doc.frames.find((f) => f.id === doc.entry) || doc.frames[0]
  const selected = frame?.nodes.find((n) => n.id === selection?.ids[0])
  const pageSelect = frame && (
    <select
      aria-label="当前画框"
      value={frame.id}
      onChange={(e) => choose({ kind: 'frames', ids: [e.target.value] }, true)}
    >
      {doc.frames.map((f) => (
        <option key={f.id} value={f.id}>
          {f.title}
        </option>
      ))}
    </select>
  )
  if (tab === '页面')
    return (
      <fieldset className="tree" disabled={disabled}>
        <div className="line">
          <strong>画框 · {doc.frames.length}</strong>
          <button onClick={insert}>
            <Plus />
            新画框
          </button>
        </div>
        <button onClick={() => choose(null, true)}>
          <Layers />
          查看全部
        </button>
        {doc.frames.map((f) => (
          <div key={f.id} className={'tree-row' + (frame?.id === f.id ? ' current' : '')}>
            <button onClick={() => choose({ kind: 'frames', ids: [f.id] }, true)}>
              <FrameIcon />
              <span>
                {f.title}
                <small>
                  {f.width} × {f.height}
                  {doc.entry === f.id ? ' · 起点' : ''}
                </small>
              </span>
            </button>
            <button
              title="设为起点"
              onClick={() =>
                edit((d) => {
                  d.entry = f.id
                })
              }
            >
              <Check />
            </button>
            <button title="从这里预览" onClick={() => preview(f.id)}>
              <Play />
            </button>
          </div>
        ))}
      </fieldset>
    )
  if (!frame)
    return (
      <button disabled={disabled} onClick={insert}>
        <Plus />
        先添加画框
      </button>
    )
  if (tab === '图层') {
    const filtered = [...frame.nodes]
      .reverse()
      .filter((n) => (label(n) + ' ' + n.id).toLowerCase().includes(search.toLowerCase()))
    function order(step: number) {
      if (!selected) return
      edit((d) => {
        const nodes = d.frames.find((f) => f.id === frame.id)!.nodes
        const index = nodes.findIndex((n) => n.id === selected.id)
        if (index + step >= 0 && index + step < nodes.length)
          nodes.splice(index + step, 0, ...nodes.splice(index, 1))
      })
    }
    return (
      <fieldset className="tree" disabled={disabled}>
        {pageSelect}
        <div className="line">
          <input
            type="search"
            placeholder="搜索图层"
            aria-label="搜索图层"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          <button title="上移一层" disabled={!selected || selected.locked} onClick={() => order(1)}>
            <ArrowUp />
          </button>
          <button title="下移一层" disabled={!selected || selected.locked} onClick={() => order(-1)}>
            <ArrowDown />
          </button>
        </div>
        <button className="inspect-link" onClick={inspect}>
          编辑{selected ? '图层' : '画框'}属性
        </button>
        <div className="tree-list">
          {filtered.map((n) => {
            const modify = (key: 'hidden' | 'locked') =>
              edit((d) => {
                const target = d.frames.find((f) => f.id === frame.id)!.nodes.find((t) => t.id === n.id)!
                target[key] = !target[key]
              })
            return (
              <div className={'tree-row' + (selected === n ? ' current' : '')} key={n.id}>
                <button onClick={() => choose({ kind: 'dom', frameId: frame.id, ids: [n.id] })}>
                  <small>{kinds[n.type]}</small>
                  <span>{label(n)}</span>
                </button>
                <button
                  title={n.hidden ? '显示' : '隐藏'}
                  onClick={() => modify('hidden')}
                  disabled={n.locked}
                >
                  {n.hidden ? <EyeOff /> : <Eye />}
                </button>
                <button title={n.locked ? '解锁' : '锁定'} onClick={() => modify('locked')}>
                  {n.locked ? <Lock /> : <LockOpen />}
                </button>
              </div>
            )
          })}
        </div>
        {!filtered.length && <p>没有匹配的图层</p>}
      </fieldset>
    )
  }
  return (
    <fieldset className="tree" disabled={disabled}>
      <small>添加到</small>
      {pageSelect}
      {tab === '组件' ? (
        <>
          <strong>基础组件</strong>
          <div className="widgets">
            {widgets.map(([type, Icon]) => (
              <button key={type} onClick={() => add({ type })}>
                <Icon />
                {kinds[type]}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <button onClick={upload}>
            <Image />
            从设备选择图片
          </button>
          <strong>内置插画</strong>
          <div className="widgets">
            {(Object.keys(covers) as (keyof typeof covers)[])
              .filter((k) => k !== 'blank')
              .map((k) => (
                <button key={k} onClick={() => add({ type: 'image', picture: k })}>
                  <img src={covers[k]} alt={k} />
                </button>
              ))}
          </div>
          {Object.keys(doc.assets).length > 0 && (
            <>
              <strong>画稿素材</strong>
              <div className="widgets">
                {Object.keys(doc.assets).map((k) => (
                  <button key={k} onClick={() => add({ type: 'image', asset: k })}>
                    <img loading="lazy" alt={k} src={doc.assets[k]} />
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </fieldset>
  )
}
