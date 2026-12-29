import { useEffect, useRef, useState } from 'react'
import { Modes } from './CanvasChrome'
import { RotateCcw, ArrowLeft, X } from 'lucide-react'
import { toPng } from 'html-to-image'
import { type Doc, type Frame } from '../shared/document'
import { InteractivePage } from './Surface'
export function download(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 15000)
}
export async function decode(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15e6)
    throw Error('请选择 15 MB 以内的 PNG、JPG 或 WebP')
  const bitmap = await createImageBitmap(file)
  const ratio = Math.min(1, 1540 / Math.max(bitmap.width, bitmap.height))
  const el = document.createElement('canvas')
  el.width = bitmap.width * ratio
  el.height = bitmap.height * ratio
  el.getContext('2d')!.drawImage(bitmap, 0, 0, el.width, el.height)
  bitmap.close()
  const src = el.toDataURL('image/webp', 0.85)
  if (src.length > 2e6) throw Error('图片过大，请压缩后重试')
  return { src, width: el.width, height: el.height }
}
export async function snapshot(f: Frame, originalSize = false) {
  const el = document.querySelector('[data-surface="' + f.id + '"]') as HTMLElement
  if (!el) throw Error('未找到画框')
  const copy = el.cloneNode(true) as HTMLElement
  copy.classList.add('capture')
  const host = document.createElement('div')
  Object.assign(host.style, {
    position: 'fixed',
    left: '-16000px',
    top: '0',
    width: f.width + 'px',
    height: f.height + 'px',
  })
  Object.assign(copy.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: f.width + 'px',
    height: f.height + 'px',
  })
  host.append(copy)
  document.body.append(host)
  try {
    await Promise.all([...copy.querySelectorAll('img')].map((i) => i.decode()))
    return await toPng(copy, {
      pixelRatio: originalSize ? 1 : Math.min(1, 1600 / Math.max(f.width, f.height)),
      backgroundColor: f.fill || '#fff',
      skipFonts: true,
      width: f.width,
      height: f.height,
      style: { outline: 'none', borderRadius: (f.radius || 0) + 'px', overflow: 'hidden' },
      filter: (n) =>
        !n.classList?.contains('noteDot') &&
        !n.classList?.contains('objectHandle') &&
        !n.classList?.contains('elementActions') &&
        !n.classList?.contains('marquee'),
    })
  } finally {
    host.remove()
  }
}
export function Preview({
  doc,
  id,
  exit,
  fromHome,
}: {
  doc: Doc
  id: string
  exit: () => void
  fromHome?: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const [trail, change] = useState([id])
  const [serial, newRun] = useState(0)
  const [scale, resize] = useState(1)
  const current = doc.frames.find((f) => f.id === trail.at(-1)) || doc.frames[0]
  const home = doc.entry || doc.frames[0]?.id
  const back = () => change((t) => (t.length > 1 ? t.slice(0, -1) : [home]))
  useEffect(() => {
    if (!current) return
    const recalc = () => {
      const el = root.current
      if (el)
        resize(Math.min(1, (el.clientWidth - 36) / current.width, (el.clientHeight - 148) / current.height))
    }
    recalc()
    window.addEventListener('resize', recalc)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exit()
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('resize', recalc)
      window.removeEventListener('keydown', key)
    }
  }, [current, exit])
  if (!current) return null
  return (
    <div className="preview" role="dialog" aria-label="交互预览">
      <header>
        <div className="previewHome">{doc.title}</div>
        <div className="row">
          <button title="上一页" onClick={back}>
            <ArrowLeft />
          </button>
          <button
            title="重置预览"
            onClick={() => {
              change([home])
              newRun((x) => x + 1)
            }}
          >
            <RotateCcw />
          </button>
          <select
            aria-label="预览页面"
            value={current.id}
            onChange={(e) => change([...trail, e.target.value])}
          >
            {doc.frames.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          <small>
            {Math.round(scale * 100)}% · {current.width} × {current.height}
          </small>
          {fromHome ? (
            <button title="返回工作台" onClick={exit}>
              <X />
            </button>
          ) : (
            <Modes preview exit={exit} />
          )}
        </div>
      </header>
      <div ref={root} className="stage">
        <div
          style={{
            position: 'absolute',
            width: current.width,
            height: current.height,
            transform: 'scale(' + scale + ')',
            borderRadius: current.radius || 0,
            boxShadow: '0 15px 64px #19214128',
          }}
        >
          <InteractivePage
            key={current.id + ':' + serial}
            doc={doc}
            frame={current}
            navigate={(key) => change((t) => [...t, key])}
            back={back}
          />
        </div>
      </div>
    </div>
  )
}
