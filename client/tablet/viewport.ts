import type { Frame, Rect } from '../../shared/document'

export type Point = { x: number; y: number }
export type View = Point & { k: number }

export function fit(frames: Rect[], width: number, height: number): View {
  if (!frames.length) return { x: width / 2, y: height / 2, k: 1 }
  const x = Math.min(...frames.map((f) => f.x))
  const y = Math.min(...frames.map((f) => f.y))
  const w = Math.max(...frames.map((f) => f.x + f.width)) - x
  const h = Math.max(...frames.map((f) => f.y + f.height)) - y
  const k = Math.max(0.001, Math.min(1.5, (width - (width < 550 ? 90 : 154)) / w, (height - 150) / h))
  return { x: (width - w * k) / 2 - x * k + 16, y: (height - h * k) / 2 - y * k - 4, k }
}

export function zoom(v: View, start: Point, end: Point, factor: number): View {
  const k = Math.min(6, Math.max(0.001, v.k * factor))
  return { k, x: end.x - ((start.x - v.x) * k) / v.k, y: end.y - ((start.y - v.y) * k) / v.k }
}

export function visible(frames: Frame[], v: View, width: number, height: number, pinned?: string) {
  const near = frames.filter(
    (f) =>
      f.id === pinned ||
      (v.x + (f.x + f.width) * v.k >= -180 &&
        v.x + f.x * v.k <= width + 180 &&
        v.y + (f.y + f.height) * v.k >= -180 &&
        v.y + f.y * v.k <= height + 180),
  )
  const dense = near.reduce((count, f) => count + f.nodes.length, 0) > 1400
  return near.map((f) => ({
    frame: f,
    reduced: f.id !== pinned && (dense || (v.k < 0.18 && f.nodes.length > 60)),
  }))
}

export const center = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const distance = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
