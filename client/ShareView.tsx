import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, RotateCcw, LayoutGrid, Play, FileText, X } from 'lucide-react'
import { type Doc, type Frame } from '../shared/document'
import { InteractivePage, LayerFace, nodeRect } from './Surface'

export type SharedData = {
  token: string
  rev: number
  updated: string
  pinned: boolean
  doc: Doc
}

function FrameThumb({ doc, frame, onOpen }: { doc: Doc; frame: Frame; onOpen: () => void }) {
  const maxW = 280,
    maxH = 340
  const scale = Math.min(maxW / frame.width, maxH / frame.height, 1)
  const w = Math.round(frame.width * scale),
    h = Math.round(frame.height * scale)
  return (
    <button className="shareCard" onClick={onOpen} title={'预览 ' + frame.title}>
      <div className="shareThumbWrap">
        <div
          className="shareThumbBox"
          style={{
            width: w,
            height: h,
            borderRadius: Math.round((frame.radius || 0) * scale),
          }}
        >
          <div
            style={{
              width: frame.width,
              height: frame.height,
              background: frame.fill || '#fff',
              borderRadius: frame.radius || 0,
              position: 'relative',
              overflow: 'hidden',
              transform: 'scale(' + scale + ')',
              transformOrigin: 'top left',
              pointerEvents: 'none',
            }}
          >
            {frame.nodes
              .filter((n) => !n.hidden)
              .map((n) => (
                <div key={n.id} style={nodeRect(n)}>
                  <LayerFace node={n} assets={doc.assets} />
                </div>
              ))}
          </div>
        </div>
      </div>
      <div className="between shareCardMeta">
        <span>{frame.title}</span>
        <small>
          {Math.round(frame.width)} × {Math.round(frame.height)}
        </small>
      </div>
    </button>
  )
}

export function ShareView({ data }: { data: SharedData }) {
  const { doc, rev, pinned } = data
  const queryFrame = new URLSearchParams(location.search).get('frame')
  const home = doc.entry || doc.frames[0]?.id || ''
  const initial = (queryFrame && doc.frames.some((f) => f.id === queryFrame) ? queryFrame : home) || ''
  const [mode, setMode] = useState<'play' | 'grid'>('play')
  const [trail, setTrail] = useState<string[]>(initial ? [initial] : [])
  const [serial, setSerial] = useState(0)
  const [scale, setScale] = useState(1)
  const [showBrief, setShowBrief] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const current = doc.frames.find((f) => f.id === trail.at(-1)) || doc.frames[0]
  const back = () => setTrail((t) => (t.length > 1 ? t.slice(0, -1) : home ? [home] : []))

  useEffect(() => {
    document.title = doc.title + ' · 画页预览'
  }, [doc.title])

  useEffect(() => {
    if (!current || mode !== 'play') return
    const recalc = () => {
      const el = stage.current
      if (el) {
        const next = Math.min(1, (el.clientWidth - 36) / current.width, (el.clientHeight - 42) / current.height)
        setScale(Math.max(0.15, next))
      }
    }
    recalc()
    window.addEventListener('resize', recalc)
    return () => window.removeEventListener('resize', recalc)
  }, [current, mode])

  if (!doc.frames.length) {
    return (
      <div className="empty">
        <h2>{doc.title}</h2>
        <p>这份原型暂时还没有可预览的画框。</p>
      </div>
    )
  }

  return (
    <div className="preview sharePage" data-share-view>
      <header>
        <div className="row shareTitle">
          <svg viewBox="0 0 32 32" width={26} height={26} aria-hidden="true">
            <rect width="32" height="32" rx="10" fill="#5057E7" />
            <path d="m6 17 10-10 5 5-10 10zM14 23 24 13l3 3-10 10z" fill="white" />
            <circle cx="9" cy="9" r="2.1" fill="#b5ffdb" />
          </svg>
          <b>{doc.title}</b>
          <span className="shareBadge">{pinned ? '已锁定 V' + rev : 'V' + rev}</span>
        </div>
        <div className="row">
          {mode === 'play' && current && (
            <>
              <button title="上一页" onClick={back} disabled={trail.length <= 1}>
                <ArrowLeft />
              </button>
              <button
                title="重置预览"
                onClick={() => {
                  setTrail([home])
                  setSerial((x) => x + 1)
                }}
              >
                <RotateCcw />
              </button>
              <select
                aria-label="预览页面"
                value={current.id}
                onChange={(e) => setTrail([...trail, e.target.value])}
              >
                {doc.frames.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <div className="row">
          {doc.brief && (
            <button
              className={showBrief ? 'on' : 'secondary'}
              title="设计说明"
              onClick={() => setShowBrief(!showBrief)}
            >
              <FileText />
              <span>说明</span>
            </button>
          )}
          <div className="shareModeTabs" role="tablist" aria-label="预览视图">
            <button
              role="tab"
              aria-selected={mode === 'play'}
              className={mode === 'play' ? 'on' : ''}
              onClick={() => setMode('play')}
            >
              <Play />
              <span>交互</span>
            </button>
            <button
              role="tab"
              aria-selected={mode === 'grid'}
              className={mode === 'grid' ? 'on' : ''}
              onClick={() => setMode('grid')}
            >
              <LayoutGrid />
              <span>全部 ({doc.frames.length})</span>
            </button>
          </div>
          {mode === 'play' && current && (
            <small className="hideSmall">
              {Math.round(scale * 100)}% · {Math.round(current.width)} × {Math.round(current.height)}
            </small>
          )}
        </div>
      </header>
      {showBrief && doc.brief && (
        <div className="shareBriefBar">
          <div className="between">
            <b>设计说明</b>
            <button aria-label="关闭说明" onClick={() => setShowBrief(false)}>
              <X />
            </button>
          </div>
          <p>{doc.brief}</p>
        </div>
      )}
      {mode === 'play' && current ? (
        <div ref={stage} className="stage">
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
              navigate={(key) => setTrail((t) => [...t, key])}
              back={back}
            />
          </div>
        </div>
      ) : (
        <div className="shareGallery">
          {doc.frames.map((frame) => (
            <FrameThumb
              key={frame.id}
              doc={doc}
              frame={frame}
              onOpen={() => {
                setTrail([frame.id])
                setMode('play')
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
