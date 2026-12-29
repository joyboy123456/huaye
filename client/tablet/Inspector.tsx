import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  Copy,
  PanelRightClose,
  Trash2,
} from 'lucide-react'
import { discard, frameOf, kinds, uid, type Doc, type Selection } from '../../shared/document'

type Props = {
  doc: Doc
  selection: Selection
  edit: (fn: (d: Doc) => void, s?: Selection) => void
  close: () => void
  disabled: boolean
}

export function Inspector({ doc, selection, edit, close, disabled }: Props) {
  const frame = frameOf(doc, selection)
  if (!frame) return null
  const n = frame.nodes.find((n) => n.id === selection?.ids[0])
  const item = n || frame
  const set = (values: object) =>
    edit((d) => {
      const f = frameOf(d, selection)!
      const target = n ? f.nodes.find((node) => node.id === n.id)! : f
      Object.assign(target, values)
    })
  const number = (key: string, name: string, value?: number) => (
    <label key={key + ':' + value}>
      <span>{name}</span>
      <input
        aria-label={name}
        type="number"
        step="any"
        defaultValue={value}
        onBlur={(e) => {
          const field = e.currentTarget
          if (field.value === '' || !Number.isFinite(field.valueAsNumber)) field.value = String(value ?? '')
          else if (field.valueAsNumber !== value) {
            const v = field.valueAsNumber
            field.value = String(value ?? '')
            set({ [key]: v })
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
  const color = (key: 'fill' | 'color' | 'stroke', name: string, v?: string) => (
    <section key={key + v}>
      <h4>{name}</h4>
      <label>
        <input
          type="color"
          aria-label={name}
          defaultValue={v && v !== 'transparent' ? v : '#FFFFFF'}
          onChange={(e) => set({ [key]: e.target.value })}
        />
        <input
          type="text"
          aria-label={name + '色值'}
          defaultValue={v || 'transparent'}
          onBlur={(e) => {
            if (e.target.value !== (v || 'transparent')) {
              const value = e.target.value
              e.target.value = v || 'transparent'
              set({ [key]: value })
            }
          }}
        />
      </label>
    </section>
  )
  const align = (key: 'x' | 'y', frac: number) =>
    set({ [key]: Math.round(frac * (key === 'x' ? frame.width - item.width : frame.height - item.height)) })
  function duplicate() {
    if (!n || !frame) return
    const id = uid()
    edit(
      (d) => {
        frameOf(d, selection)!.nodes.push({ ...n, id, x: n.x + 12, y: n.y + 12 })
      },
      { kind: 'dom', frameId: frame.id, ids: [id] },
    )
  }
  const action = n?.action
  const textKey = n ? (n.text !== undefined ? 'text' : 'name') : 'title'
  const value = n ? (n.text ?? n.name ?? '') : frame.title
  return (
    <aside className="inspector dock">
      <header>
        <b>{n ? kinds[n.type] : '画框'}</b>
        <button title="收起属性" onClick={close}>
          <PanelRightClose />
        </button>
      </header>
      <fieldset disabled={disabled || n?.locked}>
        <section>
          <h4>
            {textKey === 'text' ? '文字' : '名称'}
            {n?.locked ? ' · 已锁定' : ''}
          </h4>
          <textarea
            key={value}
            aria-label="内容"
            defaultValue={value}
            onBlur={(e) => {
              if (e.target.value !== value) set({ [textKey]: e.target.value })
            }}
          />
          {n && (
            <div className="line">
              <button title="复制图层" onClick={duplicate}>
                <Copy />
                复制
              </button>
              <button title="移除图层" onClick={() => edit((d) => discard(d, new Set([n.id])))}>
                <Trash2 />
                移除
              </button>
            </div>
          )}
        </section>
        {n && (
          <section>
            <h4>对齐画框</h4>
            <div className="align">
              {[
                AlignStartVertical,
                AlignCenterVertical,
                AlignEndVertical,
                AlignStartHorizontal,
                AlignCenterHorizontal,
                AlignEndHorizontal,
              ].map((Icon, i) => (
                <button
                  key={i}
                  title={['左对齐', '水平居中', '右对齐', '顶对齐', '垂直居中', '底对齐'][i]}
                  onClick={() => align(i < 3 ? 'x' : 'y', (i % 3) / 2)}
                >
                  <Icon />
                </button>
              ))}
            </div>
          </section>
        )}
        <section>
          <h4>位置与尺寸</h4>
          <div className="fields">
            {number('x', 'X', item.x)}
            {number('y', 'Y', item.y)}
            {number('width', '宽', item.width)}
            {number('height', '高', item.height)}
            {number('radius', '圆角', item.radius ?? 0)}
            {n && number('rotate', '旋转', n.rotate ?? 0)}
          </div>
        </section>
        {n?.text !== undefined && (
          <section>
            <h4>排版</h4>
            <div className="fields">
              {number('size', '字号', n.size ?? 16)}
              {number('weight', '字重', n.weight ?? 400)}
            </div>
          </section>
        )}
        {n?.text !== undefined && color('color', '文字颜色', n.color)}
        {color('fill', '填充', item.fill)}
        {n && (
          <>
            {color('stroke', '描边', n.stroke)}
            <section className="fields">
              {number('border', '宽度', n.border ?? 0)}
              {number('opacity', '透明度', n.opacity ?? 1)}
            </section>
            <section>
              <h4>点击交互</h4>
              <select
                aria-label="点击交互"
                value={
                  action?.type === 'goto'
                    ? action.target
                    : action?.type === 'back'
                      ? '@back'
                      : action
                        ? '@keep'
                        : '@none'
                }
                onChange={(e) =>
                  set({
                    action:
                      e.target.value === '@none'
                        ? undefined
                        : e.target.value === '@back'
                          ? { type: 'back' }
                          : { type: 'goto', target: e.target.value },
                  })
                }
              >
                {action && !['goto', 'back'].includes(action.type) && (
                  <option value="@keep" disabled>
                    当前 · {action.type}
                  </option>
                )}
                <option value="@none">无</option>
                <option value="@back">返回上一页</option>
                {doc.frames.map((f) => (
                  <option key={f.id} value={f.id}>
                    跳转到 {f.title}
                  </option>
                ))}
              </select>
            </section>
          </>
        )}
      </fieldset>
    </aside>
  )
}
