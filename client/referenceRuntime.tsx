import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { label, type Doc, type Frame } from '../shared/document'
import { pixelDiff } from '../shared/pixelDiff'
import { LayerFace, nodeRect } from './Surface'
import { subtree, webFill, webLayers, webRegion, type WebLayout as Layout } from './webLayers'

type Reference = { src: string; layout: Layout; element?: string }
type Compare = {
  src: string
  actual: string
  frame: Pick<Frame, 'width' | 'height'>
  tolerance?: number
  layout?: Layout
  element?: string
}

function png(src: string) {
  if (!src.startsWith('data:image/png;base64,')) throw Error('请提供 PNG 截图数据')
  return src
}

async function layers({ src, layout, element }: Reference) {
  const { root, box, width, height } = webRegion(layout, element)
  const result = await webLayers(subtree(layout.elements, root), png(src), box, layout.background)
  return { ...result, width, height }
}

// 在独立页面中只挂载编辑器可见的图层，参考图不进入截图区域。
async function render({ frame, assets }: { frame: Frame; assets: Doc['assets'] }) {
  const root = createRoot(document.getElementById('app')!)
  flushSync(() => {
    root.render(
      <div
        className="surface"
        data-surface={frame.id}
        style={{
          pointerEvents: 'none',
          background: frame.fill || '#fff',
          overflow: 'hidden',
          colorScheme: 'light',
        }}
      >
        {frame.nodes
          .filter((n) => !n.hidden)
          .map((n) => (
            <div
              key={n.id}
              className={n.locked ? 'object locked' : 'object'}
              data-element={n.id}
              data-name={label(n)}
              style={nodeRect(n)}
            >
              <div style={{ width: '100%', height: '100%', pointerEvents: 'none' }}>
                <LayerFace node={n} assets={assets} />
              </div>
            </div>
          ))}
      </div>,
    )
  })
  await document.fonts.ready
  await Promise.all([...document.images].map((image) => image.decode()))
}

function diffBounds(pixels: Uint8ClampedArray, width: number, height: number) {
  let left = width,
    top = height,
    right = -1,
    bottom = -1
  for (let y = 0, i = 3; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (!pixels[i]) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

async function decode(src: string, { width, height }: Layout['viewport']) {
  const image = new Image()
  image.src = png(src)
  await image.decode()
  if (image.naturalWidth !== width || image.naturalHeight !== height) throw Error('图像原始尺寸不匹配')
  return image
}

async function compare({ src, frame, actual, tolerance, layout, element }: Compare) {
  if (element !== undefined && !layout) throw Error('比较组件需要参考布局')
  const { width, height } = frame
  const area = layout && webRegion(layout, element)
  if (area && (area.width !== width || area.height !== height)) throw Error('参考区域与画框尺寸不匹配')
  const image = await decode(src, layout?.viewport ?? frame)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('无法读取图像像素')
  if (area?.root && layout) {
    const { x, y, width: w, height: h } = area.box
    // 小组件补足到画框最小尺寸时，不带入相邻的网页内容。
    ctx.fillStyle = webFill(layout.background)
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, x, y, w, h, 0, 0, w, h)
  } else ctx.drawImage(image, 0, 0)
  const reference = ctx.getImageData(0, 0, width, height).data
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(await decode(actual, frame), 0, 0)
  const rendered = ctx.getImageData(0, 0, width, height).data
  const { pixels, changed, ratio, meanAbsDiff } = pixelDiff(reference, rendered, tolerance)
  const bounds = changed ? diffBounds(pixels, width, height) : null
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0)
  return { diff: canvas.toDataURL('image/png'), changed, ratio, meanAbsDiff, bounds }
}

Object.assign(window, { huayeReference: { layers, render, compare } })
