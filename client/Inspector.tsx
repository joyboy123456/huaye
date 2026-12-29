import { useState, type ReactNode } from 'react'
import {
  AlignLeft,
  AlignRight,
  AlignCenter,
  ChevronsUp,
  ChevronsDown,
  Trash2,
  Copy,
  ImagePlus,
  ArrowUpRight,
  Link2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
} from 'lucide-react'
import {
  type Selection,
  frameOf,
  type Doc,
  type Frame,
  type NodeData,
  label,
  kinds,
  glyphs,
  pictures,
} from '../shared/document'
import { icons } from './Surface'
import { covers } from './covers'
import { type Edit } from './LayerEditor'
import { boundsOf } from '../vetta/canvas/snap'
import { SIZE_CATEGORIES } from '../vetta/vetd/size-presets'
export function Field({
  value,
  onChange,
  multiline = false,
  name,
  placeholder,
  limit,
}: {
  value: string
  onChange: (s: string) => void
  multiline?: boolean
  name: string
  placeholder?: string
  limit?: number
}) {
  const attrs = {
    'aria-label': name,
    defaultValue: value,
    placeholder,
    maxLength: limit || 5000,
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.target.value !== value) onChange(e.target.value)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Enter' && !multiline) e.currentTarget.blur()
      if (e.key === 'Escape') {
        e.currentTarget.value = value
        e.currentTarget.blur()
      }
    },
  }
  return multiline ? <textarea rows={2} key={value} {...attrs} /> : <input key={value} {...attrs} />
}
function Num({
  prefix,
  value,
  name,
  change,
  min = -100000,
  max = 100000,
}: {
  prefix: string
  value: number
  name: string
  change: (v: number) => void
  min?: number
  max?: number
}) {
  const [draft, write] = useState<string | null>(null)
  return (
    <label className="number">
      <small>{prefix}</small>
      <input
        aria-label={name}
        type="number"
        min={min}
        max={max}
        step={1}
        value={draft ?? +value.toFixed(2)}
        onChange={(e) => write(e.target.value)}
        onBlur={(e) => {
          const v = e.target.valueAsNumber
          if (Number.isFinite(v) && v !== value) change(Math.min(max, Math.max(min, v)))
          write(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = String(value)
            e.currentTarget.blur()
          }
        }}
      />
    </label>
  )
}
function Paint({ name, value, change }: { name: string; value: string; change: (c: string) => void }) {
  const [color, update] = useState(value)
  function apply(text: string) {
    const s = text.trim().replace(/^#/, '')
    if (/^[0-9a-f]{6}$/i.test(s)) change('#' + s.toUpperCase())
  }
  return (
    <div className="paint">
      <span>{name}</span>
      <div className="colorField">
        <label className="chip" style={{ backgroundColor: value }}>
          <input
            aria-label={name + '选色'}
            type="color"
            value={value === 'transparent' ? '#ffffff' : color}
            onChange={(e) => {
              update(e.target.value)
              change(e.target.value)
            }}
          />
        </label>
        <Field
          name={name + '色值'}
          value={value === 'transparent' ? '透明' : value.toUpperCase()}
          onChange={apply}
          limit={7}
        />
      </div>
      <button
        title={value === 'transparent' ? '显示颜色' : '设为透明'}
        onClick={() => change(value === 'transparent' ? '#FFFFFF' : 'transparent')}
      >
        {value === 'transparent' ? <EyeOff /> : <Eye />}
      </button>
    </div>
  )
}
function Block({ title, children, side }: { title: string; children: ReactNode; side?: ReactNode }) {
  return (
    <section className="propBlock">
      {title && (
        <div className="between">
          <b>{title}</b>
          {side}
        </div>
      )}
      {children}
    </section>
  )
}
type InspectorProps = {
  doc: Doc
  s: Selection
  edit: Edit
  duplicate: () => void
  remove: () => void
  image: () => void
  connect: () => void
  focus: (id: string) => void
}
export function Inspector({ doc, s, edit, duplicate, remove, image, connect, focus }: InspectorProps) {
  const f = frameOf(doc, s)
  if (!s || !f)
    return (
      <>
        <Block title="设计说明">
          <Field
            name="设计说明"
            value={doc.brief}
            multiline
            placeholder="描述这份原型的用途，Agent 可读取…"
            onChange={(v) =>
              edit((d) => {
                d.brief = v
              })
            }
            limit={4000}
          />
        </Block>
        <Block title="预览起点">
          <select
            aria-label="预览起点"
            value={doc.entry || doc.frames[0]?.id || ''}
            onChange={(e) =>
              edit((d) => {
                d.entry = e.target.value
              })
            }
          >
            {doc.frames.map((frame) => (
              <option key={frame.id} value={frame.id}>
                {frame.title}
              </option>
            ))}
          </select>
        </Block>
        <Block title="验收要点">
          <Field
            name="验收要点"
            value={doc.checks.join('\n')}
            multiline
            placeholder="每行一条，交给 Agent 实现时逐条核对"
            onChange={(v) =>
              edit((d) => {
                d.checks = v.split('\n').filter((x) => x.trim())
              })
            }
          />
        </Block>
        <Block title="上手提示">
          <p>用下方工具栏在画框内绘制组件。双击文字直接修改。按空格拖动画布，按 Ctrl / ⌘ 加滚轮缩放。</p>
        </Block>
      </>
    )
  const target = doc.frames.find((x) => x.id === s.ids[0])
  const nodes = s.kind === 'dom' ? f.nodes.filter((n) => s.ids.includes(n.id)) : []
  const items = s.kind === 'frames' ? doc.frames.filter((x) => s.ids.includes(x.id)) : nodes
  const first = items[0]
  if (!first) return null
  const n = nodes[0]
  const update = (changes: Partial<NodeData & Frame>) =>
    edit((d) => {
      const arr = s.kind === 'frames' ? d.frames : d.frames.find((x) => x.id === f.id)!.nodes
      for (const el of arr)
        if (s.ids.includes(el.id) && (!('locked' in el) || !el.locked || 'locked' in changes))
          Object.assign(el, changes)
    })
  const bring = (up: boolean) =>
    edit((d) => {
      const active = d.frames.find((x) => x.id === f.id)!
      const rest = active.nodes.filter((x) => !s.ids.includes(x.id)),
        selected = active.nodes.filter((x) => s.ids.includes(x.id))
      active.nodes = up ? [...rest, ...selected] : [...selected, ...rest]
    })
  function align(axis: 'x' | 'y', scale: number) {
    const box = items.length > 1 ? boundsOf(items)! : { x: 0, y: 0, width: f!.width, height: f!.height }
    const size = axis === 'x' ? 'width' : 'height'
    edit((d) => {
      const list = s!.kind === 'frames' ? d.frames : d.frames.find((x) => x.id === f!.id)!.nodes
      for (const x of list)
        if (s!.ids.includes(x.id) && !('locked' in x && x.locked))
          x[axis] = Math.round(box[axis] + (box[size] - x[size]) * scale)
    })
  }
  const obj = n || target
  const a = n?.action
  const handle = (type: string) => {
    const to = doc.frames.find((x) => x.id !== f.id)
    if (type === 'goto' || type === 'open') update({ action: { type, target: to?.id || f.id } })
    else if (type === 'back' || type === 'close') update({ action: { type } })
    else if (type === 'toast') update({ action: { type, message: '操作成功' } })
    else if (type === 'toggle')
      update({ action: { type, target: f.nodes.find((x) => x.id !== n.id)?.id || n.id } })
    else update({ action: undefined })
  }
  const nums = (
    <div className="grid2">
      <Num prefix="X" value={obj.x} name="横坐标" change={(v) => update({ x: v })} />
      <Num prefix="Y" value={obj.y} name="纵坐标" change={(v) => update({ y: v })} />
      <Num
        prefix="W"
        value={obj.width}
        name="宽度"
        min={n ? 1 : 100}
        max={9000}
        change={(v) => update({ width: v })}
      />
      <Num
        prefix="H"
        value={obj.height}
        name="高度"
        min={n ? 1 : 80}
        max={9000}
        change={(v) => update({ height: v })}
      />
      {n?.type !== 'ellipse' && (
        <Num
          prefix="◜"
          name="圆角"
          value={obj.radius || 0}
          min={0}
          max={4500}
          change={(v) => update({ radius: v })}
        />
      )}
      {n && (
        <Num
          prefix="%"
          name="不透明度"
          min={0}
          max={100}
          value={(obj.opacity ?? 1) * 100}
          change={(v) => update({ opacity: v / 100 })}
        />
      )}
    </div>
  )
  const canText = n && ['button', 'text', 'input', 'select', 'checkbox', 'rect'].includes(n.type)
  const paint = (name: string, key: 'color' | 'fill' | 'stroke', value: string) => (
    <Paint key={key + value} name={name} value={value} change={(v) => update({ [key]: v })} />
  )
  return (
    <>
      <Block
        title={items.length > 1 ? items.length + ' 个对象' : n ? kinds[n.type] : '画框'}
        side={
          <div className="actions">
            {n && (
              <button title={n.locked ? '解锁' : '锁定'} onClick={() => update({ locked: !n.locked })}>
                {n.locked ? <Lock /> : <Unlock />}
              </button>
            )}
            <button title="复制一份" onClick={duplicate}>
              <Copy />
            </button>
            <button title="删除所选" onClick={remove}>
              <Trash2 />
            </button>
          </div>
        }
      >
        {items.length === 1 && (
          <Field
            name="图层名称"
            value={n ? label(n) : f.title}
            onChange={(value) => value.trim() && update(n ? { name: value } : { title: value })}
            limit={70}
          />
        )}
        {(n || items.length > 1) && (
          <div className="aligns">
            {[
              AlignHorizontalJustifyStart,
              AlignHorizontalJustifyCenter,
              AlignHorizontalJustifyEnd,
              AlignVerticalJustifyStart,
              AlignVerticalJustifyCenter,
              AlignVerticalJustifyEnd,
            ].map((Icon, i) => (
              <button
                key={i}
                title={['左对齐', '水平居中', '右对齐', '顶对齐', '垂直居中', '底对齐'][i]}
                onClick={() => align(i < 3 ? 'x' : 'y', (i % 3) * 0.5)}
              >
                <Icon />
              </button>
            ))}
          </div>
        )}
        {items.length === 1 && nums}
        {!n && items.length === 1 && (
          <select
            aria-label="预设尺寸"
            value=""
            onChange={(e) => {
              const p = SIZE_CATEGORIES.flatMap((c) => c.presets).find((x) => x.id === e.target.value)
              if (p) update({ width: p.width, height: p.height, radius: p.radius || 0 })
            }}
          >
            <option value="">切换设备尺寸…</option>
            {SIZE_CATEGORIES.map((c) => (
              <optgroup label={c.id} key={c.id}>
                {c.presets.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name} · {p.width}×{p.height}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
        {n?.locked && <p>已锁定。解锁后可以修改。</p>}
      </Block>
      {n?.locked ? null : (
        <>
          {canText && items.length === 1 && (
            <Block title={n.type === 'input' ? '占位文字' : n.type === 'select' ? '选项 · 用 | 分隔' : '文字'}>
              <Field name="文字内容" value={n.text || ''} multiline onChange={(v) => update({ text: v })} />
              <div className="split">
                <Num
                  name="字号"
                  prefix="T"
                  min={6}
                  max={500}
                  value={n.size || 16}
                  change={(v) => update({ size: v })}
                />
                <select
                  aria-label="字重"
                  value={n.weight || 400}
                  onChange={(e) => update({ weight: Number(e.target.value) })}
                >
                  {[...new Set([400, 500, 600, 700, 800, n.weight || 400])].map((w) => (
                    <option key={w} value={w}>
                      {w === 400
                        ? '常规'
                        : w === 500
                          ? '中等'
                          : w === 600
                            ? '半粗'
                            : w === 700
                              ? '粗体'
                              : w === 800
                                ? '特粗'
                                : w}
                    </option>
                  ))}
                </select>
                <button
                  title="切换文字对齐"
                  onClick={() =>
                    update({ align: n.align === 'center' ? 'right' : n.align === 'right' ? 'left' : 'center' })
                  }
                >
                  {n.align === 'center' ? (
                    <AlignCenter />
                  ) : n.align === 'right' ? (
                    <AlignRight />
                  ) : (
                    <AlignLeft />
                  )}
                </button>
              </div>
              {paint('字色', 'color', n.color || '#202330')}
            </Block>
          )}
          {n?.type === 'image' && (
            <Block title="替换图片">
              <div className="pics">
                {pictures.map((pic) => (
                  <button
                    key={pic}
                    title={'插画 ' + pic}
                    onClick={() => update({ picture: pic, asset: undefined })}
                  >
                    <img src={covers[pic]} />
                  </button>
                ))}
              </div>
              <button className="secondary" onClick={image}>
                <ImagePlus />
                本地图片
              </button>
            </Block>
          )}
          {n?.type === 'icon' && (
            <Block title="图标">
              <div className="glyphs">
                {glyphs.map((key) => {
                  const Icon = icons[key]
                  return (
                    <button
                      title={key}
                      key={key}
                      className={key === n.icon ? 'on' : ''}
                      onClick={() => update({ icon: key })}
                    >
                      <Icon />
                    </button>
                  )
                })}
              </div>
              {paint('图标色', 'color', n.color || '#000000')}
            </Block>
          )}
          <Block title="外观">
            {n?.type !== 'image' && n?.type !== 'path' && paint('填充', 'fill', obj.fill || 'transparent')}
            {n?.type === 'path' ? paint('线色', 'color', n.color || '#222233') : null}
            {n && (
              <>
                <div className="grid2">
                  <Num
                    prefix="°"
                    name="旋转"
                    value={n.rotate || 0}
                    min={-360}
                    max={360}
                    change={(v) => update({ rotate: v })}
                  />
                  <Num
                    prefix="描边"
                    name="描边宽度"
                    value={n.border || 0}
                    change={(v) => update({ border: v })}
                    min={0}
                    max={100}
                  />
                </div>
                {!!n.border && n.type !== 'path' && paint('描边', 'stroke', n.stroke || '#989DA7')}
                <div className="between">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!n.shadow}
                      onChange={(e) => update({ shadow: e.target.checked })}
                    />
                    阴影
                  </label>
                  {['icon', 'switch', 'checkbox'].includes(n.type) && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!!n.active}
                        onChange={(e) => update({ active: e.target.checked })}
                      />
                      选中
                    </label>
                  )}
                  <div className="actions">
                    <button title="置于顶层" onClick={() => bring(true)}>
                      <ChevronsUp />
                    </button>
                    <button title="置于底层" onClick={() => bring(false)}>
                      <ChevronsDown />
                    </button>
                  </div>
                </div>
              </>
            )}
          </Block>
          {n && items.length === 1 && (
            <Block
              title="点击交互"
              side={
                <button className="soft" onClick={connect} title="在画布上选择目标">
                  <Link2 />
                  连线
                </button>
              }
            >
              <select aria-label="点击交互" value={a?.type || ''} onChange={(e) => handle(e.target.value)}>
                <option value="">无动作</option>
                <option value="goto">跳转到画框</option>
                <option value="back">返回上一页</option>
                <option value="open">打开弹层</option>
                <option value="close">关闭弹层</option>
                <option value="toggle">切换图层显示</option>
                <option value="toast">显示提示</option>
              </select>
              {a?.target && (
                <div className="split">
                  <select
                    aria-label="交互目标"
                    value={a.target}
                    onChange={(e) => update({ action: { ...a, target: e.target.value } })}
                  >
                    {a.type === 'toggle'
                      ? f.nodes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {label(t)}
                          </option>
                        ))
                      : doc.frames.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                  </select>
                  {a.type !== 'toggle' && (
                    <button title="定位目标" onClick={() => focus(a.target!)}>
                      <ArrowUpRight />
                    </button>
                  )}
                </div>
              )}
              {a?.type === 'toast' && (
                <Field
                  name="提示内容"
                  value={a.message || ''}
                  limit={240}
                  onChange={(v) => update({ action: { ...a, message: v } })}
                />
              )}
            </Block>
          )}
        </>
      )}
    </>
  )
}
