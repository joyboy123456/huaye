import { z } from 'zod'
import { emptyManifest } from '../vetta/vetd/manifest-types'
import { byCanvasOrder } from '../vetta/canvas/frame-order'
import { pathOfFrame } from '../vetta/routes'

export const ID = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/, 'ID 需以英文字母开头，可含数字、横线或下划线')
export const Color = z.string().regex(/^#[\da-fA-F]{6}$|^transparent$/)
const Title = z
  .string()
  .trim()
  .min(1)
  .max(70)
  .regex(/^[^\r\n《》#]+$/)
const coord = z.number().finite().min(-100000).max(100000)
const length = z.number().min(1).max(9000)
const box = {
  x: coord,
  y: coord,
  width: length,
  height: length,
  radius: z.number().min(0).max(4500).optional(),
  fill: Color.optional(),
}
export const types = [
  'text',
  'rect',
  'ellipse',
  'button',
  'input',
  'image',
  'line',
  'icon',
  'switch',
  'checkbox',
  'select',
  'path',
] as const
export type Kind = (typeof types)[number]
export const pictures = ['bay', 'peak', 'woods', 'sun', 'blank'] as const
export const glyphs = [
  'arrow',
  'back',
  'right',
  'heart',
  'bookmark',
  'star',
  'search',
  'plus',
  'check',
  'close',
  'more',
  'pin',
  'calendar',
  'menu',
  'send',
  'camera',
  'home',
  'user',
  'settings',
  'bell',
  'share',
  'time',
  'compass',
  'trash',
  'edit',
  'folder',
  'mail',
  'download',
  'play',
  'image',
  'map',
  'bag',
  'lock',
  'cart',
  'eye',
  'filter',
  'upload',
  'down',
  'sparkles',
  'grid',
  'wifi',
  'battery',
  'signal',
] as const
export const Action = z
  .object({
    type: z.enum(['goto', 'back', 'open', 'close', 'toast', 'toggle']),
    target: ID.optional(),
    message: z.string().max(240).optional(),
  })
  .strict()
export const Layer = z
  .object({
    id: ID,
    type: z.enum(types),
    name: Title.optional(),
    ...box,
    text: z.string().max(5000).optional(),
    color: Color.optional(),
    stroke: Color.optional(),
    border: z.number().min(0).max(100).optional(),
    size: z.number().min(6).max(500).optional(),
    weight: z.number().int().min(100).max(1000).optional(),
    fontFamily: z.string().min(1).max(180).regex(/^[\p{L}\p{M}\p{N} '"_,.-]+$/u).optional(),
    lineHeight: z.union([z.literal('normal'), z.number().min(0).max(2000)]).optional(),
    letterSpacing: z.number().min(-500).max(500).optional(),
    whiteSpace: z.enum(['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces']).optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    icon: z.enum(glyphs).optional(),
    picture: z.enum(pictures).optional(),
    asset: ID.optional(),
    opacity: z.number().min(0).max(1).optional(),
    rotate: z.number().min(-360).max(360).optional(),
    shadow: z.boolean().optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
    active: z.boolean().optional(),
    action: Action.optional(),
    path: z
      .array(z.tuple([coord, coord]))
      .max(5000)
      .optional(),
  })
  .strict()
export const Page = z
  .object({
    id: ID,
    title: Title,
    ...box,
    width: length.min(100),
    height: length.min(80),
    nodes: z.array(Layer).max(600),
  })
  .strict()
export const Brief = z.string().max(4000)
export const Checks = z.array(z.string().max(400)).max(20)
export const Comment = z
  .object({
    id: ID,
    frame: ID,
    node: ID.optional(),
    x: coord,
    y: coord,
    text: z.string().min(1).max(900),
    done: z.boolean(),
  })
  .strict()
export const Board = z
  .object({
    id: ID,
    title: Title,
    brief: Brief,
    checks: Checks,
    entry: ID.optional(),
    frames: z.array(Page).max(70),
    assets: z.record(
      ID,
      z
        .string()
        .max(2000000)
        .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
    ),
    comments: z.array(Comment).max(150),
  })
  .strict()
export type Doc = z.infer<typeof Board>
export type Frame = z.infer<typeof Page>
export type NodeData = z.infer<typeof Layer>
export type Rect = { x: number; y: number; width: number; height: number }
export type Selection =
  | { kind: 'frames'; ids: string[] }
  | { kind: 'dom'; frameId: string; ids: string[] }
  | null
export type Saved = {
  doc: Doc
  rev: number
  approved: boolean
  digest: string
  author: string
  updated: string
}
export const uid = (prefix = 'n') => prefix + crypto.randomUUID().replaceAll('-', '').slice(0, 12)
export const check = (raw: unknown): Doc => {
  const d = Board.parse(raw)
  const ids = new Set<string>()
  const add = (id: string) => {
    if (ids.has(id)) throw Error('重复 ID ' + id)
    ids.add(id)
  }
  if (JSON.stringify(d).length > 8000000) throw Error('单份文档限 8 MB，请减小图片或拆分页面')
  if (d.entry && !d.frames.some((f) => f.id === d.entry)) throw Error('入口画框不存在')
  for (const f of d.frames) {
    add(f.id)
    for (const n of f.nodes) {
      add(n.id)
      if (n.asset && !Object.hasOwn(d.assets, n.asset)) throw Error('找不到图片资源 ' + n.asset)
      const a = n.action
      if (a) {
        if (['goto', 'open'].includes(a.type) && !d.frames.some((x) => x.id === a.target))
          throw Error('请为 ' + n.id + ' 选择目标画框')
        if (a.type === 'toggle' && !f.nodes.some((x) => x.id === a.target))
          throw Error('切换目标需要在同一画框')
      }
    }
  }
  for (const n of d.comments) {
    add(n.id)
    if (!d.frames.some((f) => f.id === n.frame && (!n.node || f.nodes.some((x) => x.id === n.node))))
      throw Error('批注位置失效')
  }
  return d
}
export function empty(title: string, id = uid('d')): Doc {
  return { title, id, brief: '', checks: [], frames: [], assets: {}, comments: [] }
}
export const kinds: Record<Kind, string> = {
  text: '文字',
  rect: '矩形',
  ellipse: '椭圆',
  line: '线条',
  button: '按钮',
  input: '输入框',
  image: '图片',
  icon: '图标',
  checkbox: '复选框',
  switch: '开关',
  select: '下拉框',
  path: '画笔',
}
export const defaults: Record<Kind, Partial<NodeData>> = {
  text: { text: '双击编辑文字', size: 20, color: '#222731', weight: 500, width: 192, height: 36 },
  rect: { width: 160, height: 100, radius: 10, fill: '#DADFEA' },
  ellipse: { width: 100, height: 100, fill: '#F19868' },
  line: { width: 160, height: 2, fill: '#C3C7CE' },
  button: {
    text: '确认',
    size: 16,
    color: '#FFFFFF',
    weight: 600,
    fill: '#3C56DF',
    radius: 12,
    width: 150,
    height: 46,
    align: 'center',
  },
  input: {
    text: '请输入内容',
    size: 15,
    color: '#636775',
    fill: '#FFFFFF',
    stroke: '#DDE0E8',
    border: 1,
    radius: 10,
    width: 235,
    height: 46,
  },
  select: {
    text: '选项一|选项二|选项三',
    size: 15,
    color: '#383D48',
    fill: '#FFFFFF',
    stroke: '#DDE0E8',
    border: 1,
    radius: 10,
    width: 180,
    height: 44,
  },
  image: { picture: 'blank', width: 208, height: 140, radius: 10 },
  icon: { icon: 'heart', color: '#232535', width: 32, height: 32 },
  switch: { fill: '#3C56DF', width: 48, height: 28, active: true },
  checkbox: { text: '记住选择', size: 14, color: '#282C37', width: 150, height: 32, fill: '#3C56DF' },
  path: { width: 120, height: 60, color: '#1B2544', border: 3 },
}
export const newLayer = (type: Kind, x: number, y: number, init: Partial<NodeData> = {}): NodeData => ({
  id: uid(),
  type,
  x,
  y,
  width: 120,
  height: 40,
  ...defaults[type],
  ...init,
})
export const label = (n: NodeData) => n.name || n.text?.split('\n')[0].slice(0, 30) || kinds[n.type]
export function frameOf(d: Doc, s: Selection) {
  return d.frames.find((f) => f.id === (s?.kind === 'dom' ? s.frameId : s?.ids[0]))
}
export function selectionOf(d: Doc, s: Selection): Selection {
  if (!s) return null
  const pool = s.kind === 'frames' ? d.frames : frameOf(d, s)?.nodes
  const ids = s.ids.filter((id) => pool?.some((n) => n.id === id))
  return ids.length ? { ...s, ids } : null
}
export function discard(d: Doc, remove: Set<string>) {
  const gone = new Set(remove)
  for (const f of d.frames) if (gone.has(f.id)) for (const n of f.nodes) gone.add(n.id)
  d.frames = d.frames.filter((f) => !gone.has(f.id))
  for (const f of d.frames) {
    f.nodes = f.nodes.filter((n) => !gone.has(n.id))
    for (const n of f.nodes) if (n.action?.target && gone.has(n.action.target)) delete n.action
  }
  d.comments = d.comments
    .filter((n) => !gone.has(n.frame))
    .map((n) => (n.node && gone.has(n.node) ? { ...n, node: undefined } : n))
  if (d.entry && gone.has(d.entry)) d.entry = d.frames[0]?.id
  const live = new Set(d.frames.flatMap((f) => f.nodes.map((n) => n.asset)))
  for (const k of Object.keys(d.assets)) if (!live.has(k)) delete d.assets[k]
}
export function manifestOf(doc: Doc) {
  const m = emptyManifest()
  m.frames = doc.frames.map((f) => ({
    id: f.id,
    file: 'frames/' + f.id + '.tsx',
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    title: f.title,
    radius: f.radius ?? 0,
    meta: { title: f.title, width: f.width, height: f.height, radius: f.radius ?? 0 },
  }))
  return m
}
export function routeList(doc: Doc) {
  return manifestOf(doc)
    .frames.sort(byCanvasOrder)
    .map((f) => ({ id: f.id, title: f.title, path: pathOfFrame(f.id), width: f.width, height: f.height }))
}
