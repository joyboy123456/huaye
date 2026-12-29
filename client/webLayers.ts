import { Layer, newLayer, uid, type NodeData, type Rect } from '../shared/document'

export type WebElement = Rect & {
  id: string
  tag: string
  parent: string | null
  selector: string
  text?: string
  src?: string
  style: Record<string, string>
}
export type WebLayers = { nodes: NodeData[]; assets: Record<string, string>; fill: string }
export type WebLayout = {
  viewport: Pick<Rect, 'width' | 'height'>
  elements: WebElement[]
  background: string[]
}

export function webRegion({ elements, viewport }: WebLayout, element?: string) {
  const root = elements.find((el) => el.id === element)
  if (element !== undefined && !root) throw Error('未找到参考元素 ' + element)
  const x = Math.max(0, Math.floor(root?.x ?? 0))
  const y = Math.max(0, Math.floor(root?.y ?? 0))
  const box = {
    x,
    y,
    width: root ? Math.min(viewport.width, Math.ceil(root.x + root.width)) - x : viewport.width,
    height: root ? Math.min(viewport.height, Math.ceil(root.y + root.height)) - y : viewport.height,
  }
  if (box.width <= 0 || box.height <= 0) throw Error('参考元素不在可见区域内')
  return { root, box, width: Math.max(100, box.width), height: Math.max(80, box.height) }
}

export function subtree(elements: WebElement[], root?: WebElement) {
  if (!root) return elements
  const ids = new Set([root.id])
  return elements.filter((e) => {
    if (e.parent && ids.has(e.parent)) ids.add(e.id)
    return ids.has(e.id)
  })
}

function color(value: string) {
  const rgb = value?.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/)
  if (!rgb || rgb[4] === '0') return 'transparent'
  return (
    '#' +
    rgb
      .slice(1, 4)
      .map((num) => Number(num).toString(16).padStart(2, '0'))
      .join('')
  )
}

export function webFill(background: string[]) {
  return background.map(color).find((c) => c !== 'transparent') ?? '#ffffff'
}

// 仅转换画页能表达的属性。图标和位图取自当前视口，原网页的脚本和链接不进入画布。
export async function webLayers(
  elements: WebElement[],
  src: string,
  box: Rect,
  background: string[],
): Promise<WebLayers> {
  const nodes: NodeData[] = []
  const assets: Record<string, string> = {}
  const image = new Image()
  image.src = src
  await image.decode()
  let bytes = 0
  const flattened = new Set<string>()
  for (const el of elements) {
    const s = el.style
    if (el.parent && flattened.has(el.parent)) {
      flattened.add(el.id)
      continue
    }
    const x = Math.max(el.x, box.x),
      y = Math.max(el.y, box.y)
    const width = Math.min(el.x + el.width, box.x + box.width) - x
    const height = Math.min(el.y + el.height, box.y + box.height) - y
    if (width < 1 || height < 1) continue
    const picture = ['img', 'svg', 'canvas'].includes(el.tag)
    const fill = color(s.backgroundColor)
    const border = Math.min(100, parseFloat(s.border) || 0)
    const form = ['input', 'select', 'textarea'].includes(el.tag)
    const button = el.tag === 'button'
    if (!picture && !el.text && !button && !form && fill === 'transparent' && !border) continue
    const kind = picture ? 'image' : form ? 'input' : button ? 'button' : el.text ? 'text' : 'rect'
    const layer = newLayer(kind, x - box.x, y - box.y, {
      width,
      height,
      fill,
      border,
      name: el.tag.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 42) + ' · ' + el.id,
      stroke: color(s.border?.match(/rgba?\([^)]+\)/)?.[0] || ''),
      radius: Math.min(4500, parseFloat(s.borderRadius) || 0),
    })
    if (picture) {
      flattened.add(el.id)
      // 采集的是已经裁切过的可见区域，保留原始像素边界，不再二次描边或裁圆角。
      const left = Math.round(x), top = Math.round(y)
      layer.x = left - box.x
      layer.y = top - box.y
      layer.width = Math.round(x + width) - left
      layer.height = Math.round(y + height) - top
      layer.radius = 0
      layer.border = 0
      const canvas = document.createElement('canvas')
      canvas.width = layer.width
      canvas.height = layer.height
      canvas.getContext('2d')!.drawImage(image, -left, -top)
      let data = canvas.toDataURL('image/png')
      if (data.length > 2e6 || bytes + data.length > 6e6) data = canvas.toDataURL('image/webp', 0.95)
      bytes += data.length
      if (data.length > 2e6 || bytes > 6e6) throw Error('图片较大，请选择更小的组件或使用参考图对照')
      layer.asset = uid('img')
      assets[layer.asset] = data
    } else if (el.text || button || form) {
      layer.text = el.text || ''
      layer.size = Math.min(500, Math.max(6, parseFloat(s.fontSize) || 16))
      layer.weight = Math.min(1000, Math.max(100, parseInt(s.fontWeight) || 400))
      const family = Layer.shape.fontFamily.safeParse(s.fontFamily)
      const space = Layer.shape.whiteSpace.safeParse(s.whiteSpace)
      if (family.success) layer.fontFamily = family.data
      if (space.success) layer.whiteSpace = space.data
      if (s.lineHeight === 'normal') layer.lineHeight = 'normal'
      else if (s.lineHeight?.endsWith('px')) layer.lineHeight = Math.min(2000, parseFloat(s.lineHeight))
      if (s.letterSpacing?.endsWith('px'))
        layer.letterSpacing = Math.max(-500, Math.min(500, parseFloat(s.letterSpacing)))
      layer.color = color(s.color)
      layer.align = s.textAlign === 'center' ? 'center' : s.textAlign === 'right' ? 'right' : 'left'
    }
    nodes.push(layer)
    if (nodes.length > 600) throw Error('可见图层超过 600 个，请选取局部组件')
  }
  if (!nodes.length) throw Error('该区域没有可转换的图层，试试选择父元素')
  return { nodes, assets, fill: webFill(background) }
}
