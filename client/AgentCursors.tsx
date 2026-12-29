import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Doc } from '../shared/document'
import type { ViewportController } from '../vetta/canvas/use-viewport'

type Cursor = {
  key: string
  label: string
  slot: number
  target: string
  rev: number
  ttl: number
}
type Activity = Cursor & { received: number }
const colors = ['#74a5ff', '#ffb547', '#8ce1c8', '#f7acc8', '#80d8fc', '#c6a5ff', '#c3eb77', '#ff957e']

function anchor(doc: Doc, target: string) {
  for (const f of doc.frames) {
    if (f.id === target) return { x: f.x + 20, y: f.y + 20 }
    const n = f.nodes.find((n) => n.id === target)
    if (n && !n.hidden) return { x: f.x + n.x + n.width / 2, y: f.y + n.y + n.height / 2 }
  }
}

export function AgentCursors({ doc, rev, view }: { doc: Doc; rev: number; view: ViewportController }) {
  const [cursors, setCursors] = useState<Activity[]>([])
  useEffect(() => {
    const timers = new Map<string, number>()
    function receive(e: Event) {
      const cursor = { ...(e as CustomEvent<Cursor>).detail, received: e.timeStamp }
      const id = cursor.key + ':' + cursor.rev
      clearTimeout(timers.get(id))
      setCursors((prev) => [...prev.filter((c) => c.key !== cursor.key || c.rev !== cursor.rev), cursor])
      timers.set(
        id,
        window.setTimeout(() => {
          timers.delete(id)
          setCursors((prev) => prev.filter((c) => c !== cursor))
        }, cursor.ttl),
      )
    }
    window.addEventListener('huaye-cursor', receive)
    return () => {
      window.removeEventListener('huaye-cursor', receive)
      timers.forEach((timer) => clearTimeout(timer))
    }
  }, [])

  // 让光标跟随画布的实时平移和缩放，同时留在截图用的画框之外。
  const world = view.worldRef.current
  if (!world || !cursors.length) return null
  const v = view.viewport
  const size = view.sizeRef.current
  // 写入事件可能先于新版画布到达。保留旧位置，等目标就绪后再滑过去。
  const visible = new Map<string, Activity>()
  for (const c of cursors) if (c.rev <= rev) visible.set(c.key, c)
  const placed: { x: number; y: number }[] = []
  return createPortal(
    [...visible.values()]
      .sort((a, b) => a.slot - b.slot)
      .map((c) => {
        const point = anchor(doc, c.target)
        if (!point) return null
        const x = point.x * v.zoom + v.x
        const y = point.y * v.zoom + v.y
        // 名牌靠边时向内翻转。同一位置有多位 Agent 时，依次让开已有名牌。
        const flipX = x > size.width - 200 && x > size.width / 2
        const flipY = y > size.height - 60
        const overlaps = (cx: number, cy: number) =>
          placed.some((p) => Math.abs(p.x - cx) < 180 && Math.abs(p.y - cy) < 28)
        const options = [
          [flipX, flipY],
          [!flipX, flipY],
          [flipX, !flipY],
          [!flipX, !flipY],
        ]
        const [left, up] =
          options.find(
            ([l, u]) =>
              (l ? x : size.width - x) >= 200 &&
              (u ? y : size.height - y) >= 48 &&
              !overlaps(x + (l ? -108 : 108), y + (u ? -32 : 32)),
          ) ?? options[0]
        let offset = 0
        const cx = x + (left ? -108 : 108)
        const cy = y + (up ? -32 : 32)
        while (overlaps(cx, cy + offset)) offset += up ? -30 : 30
        placed.push({ x: cx, y: cy + offset })
        return (
          <div
            key={c.key}
            className="agentCursor"
            data-agent-target={c.target}
            aria-hidden="true"
            style={{
              transform: `translate(${point.x}px, ${point.y}px)`,
              color: colors[c.slot % colors.length],
            }}
          >
            <div
              key={c.received}
              className="agentPointer"
              style={{ animationDelay: Math.max(0, c.ttl - 550) + 'ms' }}
            >
              <svg viewBox="0 0 28 28" style={{ transform: `scale(${left ? -1 : 1}, ${up ? -1 : 1})` }}>
                <path
                  d="M2 3.5 Q1.1 1.1 3.5 2 L24.7 10.4 Q27.3 11.5 24.6 12.5 L15.4 15.2 L12.5 24.6 Q11.6 27.2 10.5 24.7 Z"
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="2.1"
                  strokeLinejoin="round"
                />
              </svg>
              <span style={{ [left ? 'right' : 'left']: 19, top: (up ? -44 : 19) + offset }}>
                <bdi>{c.label}</bdi>
              </span>
            </div>
          </div>
        )
      }),
    world,
  )
}
