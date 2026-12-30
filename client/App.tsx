import { McpConnection } from './McpConnection'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  MapPin,
  Sun,
  Moon,
  ArrowUpRight,
  Copy,
  Frame as FrameIcon,
  ImagePlus,
  Layers,
  Plus,
  Upload,
  X,
  CloudCheck,
  CloudOff,
  FileCode2,
  ClipboardCopy,
  FileJson2,
  Settings2,
  Sparkles,
  PenLine,
  RefreshCw,
  ExternalLink,
  LogOut,
} from 'lucide-react'
import { DesignCanvas, type Controls } from '../vetta/canvas/DesignCanvas'
import { type ViewportController } from '../vetta/canvas/use-viewport'
import { placeNewFrame } from '../vetta/vetd/size-presets'
import { layoutGrid, inferGrid } from '../vetta/canvas/arrange'
import {
  type Frame,
  type Rect,
  type Saved,
  type Kind,
  type NodeData,
  uid,
  newLayer,
  discard,
  empty,
  frameOf,
  types,
  defaults,
  manifestOf,
} from '../shared/document'
import { zipProject, importDoc } from '../shared/export'
import { sample } from '../shared/sample'
import { LayerEditor, type NoteSeed } from './LayerEditor'
import {
  online,
  authEnabled,
  authRequest,
  request,
  useDocument,
  friendly,
  list,
  type ShareConfig,
  type McpConfig,
} from './workspace'
import { Inspector } from './Inspector'
import { Corners, Dock, FrameActions } from './CanvasChrome'
import { AgentCursors } from './AgentCursors'
import { ReferenceBar, type Reference } from './ReferenceBar'
import { WebBrowser } from './WebBrowser'
import type { WebLayers } from './webLayers'
import { Library, names, keys } from './Panels'
import { Preview, decode, snapshot, download } from './images'

type Popup =
  | 'reference'
  | 'library'
  | 'new'
  | 'export'
  | 'comments'
  | 'history'
  | 'rename'
  | 'agent'
  | 'copy'
  | 'delete'
  | 'share'
  | 'account'
function PopupBox({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <div
      className="shade"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className="dialog" role="dialog" aria-modal aria-label={title}>
        <div className="between">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
function remap(nodes: NodeData[], dx: number, dy: number) {
  const map = new Map(nodes.map((n) => [n.id, uid()]))
  return nodes.map((n) => {
    const x = structuredClone(n)
    x.id = map.get(n.id)!
    x.x += dx
    x.y += dy
    if (x.action?.target && map.has(x.action.target)) x.action.target = map.get(x.action.target)
    return x
  })
}
export function App({ first }: { first: Saved }) {
  const mac = document.documentElement.hasAttribute('data-huaye-mac')
  const [toast, say] = useState(''),
    clock = useRef(0)
  const notify = useCallback((msg: string) => {
    say(msg)
    clearTimeout(clock.current)
    clock.current = window.setTimeout(() => say(''), 3500)
  }, [])
  const book = useDocument(first, notify)
  const { state, edit, selection: s, select } = book
  const { doc, rev, approved } = state
  const controls = useRef<Controls | null>(null)
  const [tool, choose] = useState('select'),
    [typing, type] = useState(''),
    [modal, show] = useState<Popup | null>(null),
    [preview, play] = useState('')
  const [left, setLeft] = useState(false),
    [right, setRight] = useState(false)
  const [draw, setDraw] = useState(false),
    [notesVisible, setNotes] = useState(true),
    [resizing, setResizing] = useState('')
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem('huaye-editor-theme') === 'light'
    } catch {
      return false
    }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    try {
      localStorage.setItem('huaye-editor-theme', light ? 'light' : 'dark')
    } catch {}
  }, [light])
  const [seed, seedNote] = useState<NoteSeed | null>(null),
    [clip, copyText] = useState(''),
    [name, rename] = useState('')
  const [docs, menu] = useState<Awaited<ReturnType<typeof list>>>([]),
    [revisions, setHistory] = useState<Saved[]>([])
  const [renameId, setRenameId] = useState(''),
    [link, linkFrom] = useState<{ frame: string; id: string } | null>(null)
  const [share, setShare] = useState<ShareConfig | null>(null)
  const [shareBusy, setShareBusy] = useState(false)
  const [mcp, setMcp] = useState<McpConfig | null>(null)
  const [mcpBusy, setMcpBusy] = useState(false)
  const [account, setAccount] = useState<{ username: string; needsPasswordChange?: boolean } | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [authErr, setAuthErr] = useState('')

  const copied = useRef<{ from: string; nodes: NodeData[] } | null>(null)
  const upload = useRef<HTMLInputElement>(null),
    openFile = useRef<HTMLInputElement>(null)
  const current = frameOf(doc, s) || doc.frames.find((f) => f.id === doc.entry) || doc.frames[0]
  const [reference, setReference] = useState<(Reference & { frame: string }) | null>(null)
  const compareFrame = reference && doc.frames.find((f) => f.id === reference.frame)
  const source = link && doc.frames.find((f) => f.id === link.frame)
  const linking = source && source.nodes.find((n) => n.id === link!.id)
  const disable = book.busy || !!book.problem
  const fit = (id?: string) => requestAnimationFrame(() => controls.current?.fit(id))
  useEffect(() => {
    if (book.focus) {
      fit(book.focus === '*' ? undefined : book.focus)
      book.setFocus(undefined)
    }
  }, [book.focus])
  const place = useCallback(
    (patches: Map<string, Partial<Frame>>) =>
      edit((d) => {
        for (const f of d.frames) {
          const patch = patches.get(f.id)
          if (patch) Object.assign(f, patch)
        }
      }),
    [edit],
  )
  const close = () => {
    show(null)
    seedNote(null)
  }
  const toggle = (a: 'left' | 'right') => {
    if (a === 'left') {
      setLeft(!left)
      if (window.innerWidth <= 960) setRight(false)
    } else {
      setRight(!right)
      if (window.innerWidth <= 960) setLeft(false)
    }
    if (window.innerWidth > 960 && doc.frames.length > 2) fit(current?.id)
  }
  function addFrame(rect: Rect, title?: string, radius = 0, web?: WebLayers) {
    const id = !doc.frames.length ? 'index' : uid('page')
    const saved = edit((d) => {
      if (web) Object.assign(d.assets, web.assets)
      d.frames.push({
        id,
        ...rect,
        title: title || '画框 ' + (d.frames.length + 1),
        fill: web?.fill ?? '#ffffff',
        radius,
        nodes: web?.nodes ?? [],
      })
      d.entry ??= id
    })
    if (!saved) return ''
    select({ kind: 'frames', ids: [id] })
    choose('select')
    return id
  }
  function preset(w: number, h: number, r: number) {
    if (resizing) {
      const id = resizing
      place(new Map([[id, { width: w, height: h, radius: r }]]))
      setTool('select')
      fit(id)
      return
    }
    newFrame(w, h, r)
  }
  function newFrame(w: number, h: number, r: number, title?: string, web?: WebLayers) {
    const view = controls.current!.view,
      el = view.containerRef.current!.getBoundingClientRect()
    const start = placeNewFrame(
      { width: w, height: h },
      view.toWorld(el.left + el.width / 2, el.top + el.height / 2),
      manifestOf(doc).frames,
      72,
    )
    const id = addFrame({ ...start, width: w, height: h }, title, r, web)
    if (!id) return ''
    close()
    fit(id)
    return id
  }
  function removeNow() {
    if (!s) return
    const gone = new Set(s.ids)
    if (s.kind === 'dom') for (const n of current?.nodes || []) if (n.locked) gone.delete(n.id)
    if (!gone.size) {
      notify('请先解锁图层')
      return
    }
    edit((d) => discard(d, gone))
    select(null)
    close()
  }
  function remove() {
    if (s?.kind === 'frames') show('delete')
    else removeNow()
  }
  function paste() {
    if (!copied.current || !current) return
    const buffer = copied.current,
      same = buffer.from === current.id
    const left = Math.min(...buffer.nodes.map((n) => n.x)),
      top = Math.min(...buffer.nodes.map((n) => n.y))
    const dx = same ? 16 : left > current.width - 20 ? 16 - left : 0,
      dy = same ? 16 : top > current.height - 20 ? 16 - top : 0
    const next = remap(buffer.nodes, dx, dy)
    const ids = new Set(next.map((n) => n.id))
    for (const n of next)
      if (!same && n.action?.type === 'toggle' && !ids.has(n.action.target!)) delete n.action
    edit((d) => {
      d.frames.find((f) => f.id === current.id)!.nodes.push(...next)
    })
    select({ kind: 'dom', frameId: current.id, ids: next.map((n) => n.id) })
  }
  function duplicate() {
    if (!s || !current) return
    if (s.kind === 'dom') {
      const next = remap(
        current.nodes.filter((n) => s.ids.includes(n.id)),
        16,
        16,
      )
      edit((d) => {
        d.frames.find((f) => f.id === current.id)!.nodes.push(...next)
      })
      select({ kind: 'dom', frameId: current.id, ids: next.map((n) => n.id) })
    } else {
      let x = Math.max(...doc.frames.map((f) => f.x + f.width)) + 72
      const copies = doc.frames
        .filter((f) => s.ids.includes(f.id))
        .map((f) => {
          const copy = {
            ...f,
            x,
            id: uid('page'),
            title: f.title.slice(0, 60) + ' 副本',
            nodes: remap(f.nodes, 0, 0),
          }
          x += f.width + 72
          return copy
        })
      edit((d) => {
        d.frames.push(...copies)
      })
      select({ kind: 'frames', ids: copies.map((x) => x.id) })
      fit()
    }
  }
  function arrange() {
    const frames =
      s?.kind === 'frames' && s.ids.length > 1 ? doc.frames.filter((f) => s.ids.includes(f.id)) : doc.frames
    const spec = { ...inferGrid(frames), columns: Math.ceil(Math.sqrt(frames.length)), gapX: 72, gapY: 94 }
    place(
      layoutGrid(frames, spec, {
        x: Math.min(...frames.map((f) => f.x)),
        y: Math.min(...frames.map((f) => f.y)),
      }),
    )
    fit()
  }
  function insert(kind: Kind, f = current, xy?: { x: number; y: number }) {
    if (!f) {
      setTool('frame')
      return
    }
    const width = Math.min(defaults[kind].width || 150, f.width),
      height = Math.min(defaults[kind].height || 48, f.height)
    const n = newLayer(
      kind,
      Math.round((xy?.x ?? f.width / 2) - width / 2),
      Math.round((xy?.y ?? f.height / 2) - height / 2),
      { width, height },
    )
    edit((d) => d.frames.find((x) => x.id === f.id)!.nodes.push(n))
    select({ kind: 'dom', frameId: f.id, ids: [n.id] })
    setTool('select')
    if (!xy) fit(f.id)
  }
  function setTool(name: string) {
    type('')
    linkFrom(null)
    setDraw(false)
    setResizing('')
    if (name === 'note') setNotes(true)
    choose(!doc.frames.length && !['hand', 'select', 'frame'].includes(name) ? 'frame' : name)
  }
  async function image(file: File, f = current, xy?: { x: number; y: number }) {
    if (!f) return
    try {
      const { src, width, height } = await decode(file)
      const replace =
        !xy &&
        s?.kind === 'dom' &&
        s.ids.length === 1 &&
        f.nodes.find((n) => n.id === s.ids[0] && n.type === 'image' && !n.locked)
      const asset = uid('img'),
        ratio = Math.min(1, (f.width * 0.85) / width, (f.height * 0.75) / height),
        w = Math.round(width * ratio),
        h = Math.round(height * ratio)
      const n = newLayer(
        'image',
        Math.round((xy?.x ?? f.width / 2) - w / 2),
        Math.round((xy?.y ?? f.height / 2) - h / 2),
        { width: w, height: h, asset, name: file.name.slice(0, 65) },
      )
      edit((d) => {
        const nodes = d.frames.find((x) => x.id === f.id)!.nodes
        d.assets[asset] = src
        if (replace) nodes.find((x) => x.id === replace.id)!.asset = asset
        else nodes.push(n)
        discard(d, new Set())
      })
      if (!replace) select({ kind: 'dom', frameId: f.id, ids: [n.id] })
    } catch (e) {
      notify(friendly(e))
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      close()
      notify('已复制，可以粘贴到对话中')
    } catch {
      copyText(text)
      show('copy')
    }
  }
  async function loadFile(file: File) {
    try {
      const d = await importDoc(file)
      await book.newDoc({ ...d, id: uid('d') })
    } catch (e) {
      notify(friendly(e))
    }
  }
  function selectTool(id: string) {
    select({ kind: 'frames', ids: [id] })
    fit(id)
  }
  const fileName = doc.title.replace(/[\\/:*?"<>|]/g, '-') + '-V' + rev
  function output(format: string) {
    try {
      if (format === 'json')
        download(
          fileName + '.huaye.json',
          new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }),
        )
      if (format === 'vetd')
        download(fileName + '.vetd.zip', new Blob([zipProject(doc) as BlobPart], { type: 'application/zip' }))
      if (format === 'image' && current) {
        select(null)
        window.setTimeout(
          () =>
            snapshot(current)
              .then((data) => fetch(data))
              .then((res) => res.blob())
              .then((blob) => download(fileName + '-' + current.id + '.png', blob))
              .catch((e) => notify(friendly(e))),
          85,
        )
      }
      close()
    } catch (e) {
      notify(friendly(e))
    }
  }
  useEffect(() => {
    const capture = async (e: Event) => {
      const { frame, job, rev: expected } = (e as CustomEvent).detail
      const f = doc.frames.find((f) => f.id === frame)
      if (!f || expected !== rev || disable || typing) return
      try {
        const data = await snapshot(f)
        await request('render', { job, rev, id: doc.id, data })
      } catch {}
    }
    window.addEventListener('huaye-render', capture)
    return () => window.removeEventListener('huaye-render', capture)
  }, [state, typing, disable])
  function createDoc() {
    rename('')
    show('new')
  }
  useEffect(() => {
    if (!mac) return
    const command = (event: Event) => {
      if (modal || typing || preview) return
      const action = (event as CustomEvent).detail
      if (disable && (action === 'new' || action === 'open')) {
        notify('当前稿还没保存，请先重试或另存副本')
        return
      }
      switch (action) {
        case 'new':
          createDoc()
          break
        case 'open':
          openFile.current?.click()
          break
        case 'export':
          output('json')
          break
        case 'library':
          void library()
          break
      }
    }
    window.addEventListener('huaye-menu', command)
    return () => window.removeEventListener('huaye-menu', command)
  })
  async function openShare() {
    if (!online) {
      show('share')
      return
    }
    setShareBusy(true)
    show('share')
    try {
      setShare(await request('share-config?id=' + encodeURIComponent(doc.id)))
    } catch (e) {
      notify(friendly(e))
    } finally {
      setShareBusy(false)
    }
  }
  async function updateShare(patch: { enabled?: boolean; rev?: number | null; rotate?: boolean }) {
    setShareBusy(true)
    try {
      const next = await request('share-config', { id: doc.id, ...patch })
      setShare(next)
      if (patch.rotate) notify('已重新生成分享链接，旧链接已失效')
      else if (patch.enabled === true) notify('已开启只读分享预览')
      else if (patch.enabled === false) notify('已关闭分享链接')
    } catch (e) {
      notify(friendly(e))
    } finally {
      setShareBusy(false)
    }
  }
  useEffect(() => {
    if (modal !== 'agent' || !authEnabled) return
    let active = true
    setMcpBusy(true)
    authRequest('/auth/mcp')
      .then((res: McpConfig) => {
        if (active) setMcp(res)
      })
      .catch((e) => {
        if (active) notify(friendly(e))
      })
      .finally(() => {
        if (active) setMcpBusy(false)
      })
    return () => {
      active = false
    }
  }, [modal, notify])
  async function updateMcp(patch: { enabled?: boolean; rotate?: boolean }) {
    setMcpBusy(true)
    try {
      const next: McpConfig = await authRequest('/auth/mcp', patch)
      setMcp(next)
      if (patch.rotate) notify('已重置 MCP 密钥，旧链接已失效')
      else if (patch.enabled === true) notify('已开启远程 MCP 连接')
      else if (patch.enabled === false) notify('已停用远程 MCP 连接')
    } catch (e) {
      notify(friendly(e))
    } finally {
      setMcpBusy(false)
    }
  }
  async function openAccount() {
    setAuthErr('')
    show('account')
    try {
      setAccount(await authRequest('/auth/me'))
    } catch (e) {
      setAuthErr(friendly(e))
    }
  }
  async function signOut() {
    setAuthBusy(true)
    try {
      await fetch('/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Huaye': 'canvas' },
        body: '{}',
      })
      location.assign('/')
    } catch (e) {
      notify(friendly(e))
      setAuthBusy(false)
    }
  }
  async function library() {
    try {
      menu(await list())
      show('library')
    } catch (e) {
      notify(friendly(e))
    }
  }
  async function historyPanel() {
    try {
      setHistory(await request('history?id=' + doc.id))
      show('history')
    } catch (e) {
      notify(friendly(e))
    }
  }
  function beginLink() {
    if (s?.kind !== 'dom' || s.ids.length !== 1) return
    if (doc.frames.length < 2) {
      notify('请先添加另一个画框')
      return
    }
    linkFrom({ frame: s.frameId, id: s.ids[0] })
    fit()
  }
  function connectTo(id: string) {
    if (!link) return
    edit((d) => {
      d.frames.find((f) => f.id === link.frame)!.nodes.find((n) => n.id === link.id)!.action = {
        type: 'goto',
        target: id,
      }
    })
    linkFrom(null)
    notify('已设置点击跳转，点右上角「交互」试一下')
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || preview) return
      if (!modal && e.key === 'Escape' && (draw || resizing || tool === 'frame')) {
        setTool('select')
        return
      }
      if (e.key === 'Escape') {
        if (modal) {
          close()
          return
        }
        if (link) {
          linkFrom(null)
          return
        }
        select(null)
        setTool('select')
        return
      }
      if (modal || typing || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]'))
        return
      const cmd = e.metaKey || e.ctrlKey,
        k = e.key.toLowerCase()
      if (cmd && k === 'c' && current && s?.kind === 'dom') {
        e.preventDefault()
        copied.current = { from: current.id, nodes: current.nodes.filter((n) => s.ids.includes(n.id)) }
        notify('图层已复制，可粘贴到其他画框')
        return
      }
      if (cmd && k === 'v' && copied.current) {
        e.preventDefault()
        paste()
        return
      }
      if (cmd && k === 's') {
        e.preventDefault()
        if (!disable) notify('已自动保存')
        return
      }
      if (cmd && k === 'z') {
        e.preventDefault()
        book.undo(e.shiftKey)
        return
      }
      if (cmd && (k === 'd' || k === 'y')) {
        e.preventDefault()
        k === 'd' ? duplicate() : book.undo(true)
        return
      }
      if (cmd && k === 'a' && current) {
        e.preventDefault()
        select({
          kind: 'dom',
          frameId: current.id,
          ids: current.nodes.filter((n) => !n.locked && !n.hidden).map((n) => n.id),
        })
        return
      }
      if (!cmd && ['Delete', 'Backspace'].includes(e.key) && s) {
        e.preventDefault()
        remove()
        return
      }
      if (!cmd && k === '0') {
        fit()
        return
      }
      if (!cmd && keys[k]) {
        setTool(keys[k])
        return
      }
      if (!cmd && s && e.key.startsWith('Arrow')) {
        e.preventDefault()
        const by = e.shiftKey ? 10 : 1
        edit((d) => {
          const nodes = s.kind === 'frames' ? d.frames : d.frames.find((f) => f.id === s.frameId)!.nodes
          for (const n of nodes)
            if (s.ids.includes(n.id) && !('locked' in n && n.locked)) {
              n.x += by * (+(e.key === 'ArrowRight') - +(e.key === 'ArrowLeft'))
              n.y += by * (+(e.key === 'ArrowDown') - +(e.key === 'ArrowUp'))
            }
        })
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  function footer(view: ViewportController, reset: (id?: string) => void) {
    const b = linking &&
      source && { x: source.x + linking.x + linking.width / 2, y: source.y + linking.y + linking.height / 2 }
    return (
      <>
        {!doc.frames.length && tool !== 'frame' && (
          <div className="empty">
            <div className="emptyMark">
              <FrameIcon size={34} />
            </div>
            <h2>从一张画框开始</h2>
            <p>选择设备尺寸，或按 F 在空白处拖出画框。</p>
            <button className="primary" onClick={() => setTool('frame')}>
              <Plus />
              添加画框
            </button>
          </div>
        )}
        {tool !== 'select' && tool !== 'frame' && (
          <div className="toolHint">
            {names[tool]} ·{' '}
            {tool === 'hand' ? '拖动平移' : tool === 'note' ? '点击画框添加批注' : '在画框内点击或拖动'}
            <button onClick={() => setTool('select')}>
              <X />
            </button>
          </div>
        )}
        {b && (
          <div className="linkOverlay">
            <svg width="100%" height="100%" className="linkLines">
              {doc.frames
                .filter((f) => f.id !== source.id)
                .map((f) => {
                  const v = view.viewport,
                    x1 = b.x * v.zoom + v.x,
                    y1 = b.y * v.zoom + v.y,
                    x2 = (f.x + f.width / 2) * v.zoom + v.x,
                    y2 = (f.y + f.height / 2) * v.zoom + v.y
                  return (
                    <path
                      key={f.id}
                      d={
                        'M' +
                        x1 +
                        ' ' +
                        y1 +
                        ' C' +
                        (x1 + x2) / 2 +
                        ' ' +
                        y1 +
                        ' ' +
                        (x1 + x2) / 2 +
                        ' ' +
                        y2 +
                        ' ' +
                        x2 +
                        ' ' +
                        y2
                      }
                      stroke="#5659e8"
                      strokeWidth={2.5}
                      fill="none"
                      strokeDasharray="6 3"
                    />
                  )
                })}
            </svg>
            {doc.frames
              .filter((f) => f.id !== source.id)
              .map((f) => (
                <button
                  key={f.id}
                  data-target={f.id}
                  style={{
                    left: f.x * view.viewport.zoom + view.viewport.x,
                    top: f.y * view.viewport.zoom + view.viewport.y,
                    width: f.width * view.viewport.zoom,
                    height: f.height * view.viewport.zoom,
                  }}
                  onClick={() => connectTo(f.id)}
                >
                  <span>跳转到 {f.title}</span>
                </button>
              ))}
            <div className="toolHint">
              点选目标画框 <button onClick={() => linkFrom(null)}>取消</button>
            </div>
          </div>
        )}
        {online && <AgentCursors doc={doc} rev={rev} view={view} />}
        <Dock
          view={view}
          reset={() => reset()}
          tool={tool}
          choose={setTool}
          draw={draw}
          toggleDraw={() => {
            setTool('select')
            setDraw(!draw)
          }}
          showNotes={notesVisible}
          toggleNotes={() => setNotes((v) => !v)}
          pending={pending.length}
          canUndo={book.canUndo}
          canRedo={book.canRedo}
          undo={() => book.undo()}
          redo={() => book.undo(true)}
          sizeTarget={doc.frames.find((f) => f.id === resizing)}
          onPreset={preset}
        />
      </>
    )
  }
  const pending = doc.comments.filter((c) => !c.done)
  async function confirm() {
    try {
      if (approved) {
        await copy('请用画页读取已确认的《' + doc.title + '》 ' + doc.id + ' V' + rev + '，按此版本实现。')
        return
      }
      const { phrase } = await request('phrase', { id: doc.id, rev })
      await copy(phrase)
    } catch (e) {
      notify(friendly(e))
    }
  }
  const newLayerAt = (e: React.DragEvent) => {
    e.preventDefault()
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-surface]')?.dataset.surface
    const f = doc.frames.find((x) => x.id === id)
    if (e.dataTransfer.getData('text/huaye-layer')) return
    const file = e.dataTransfer.files[0]
    if (file && /\.(json|zip)$/i.test(file.name)) return void loadFile(file)
    if (!f) {
      notify('请拖入一个画框内')
      return
    }
    const p = controls.current!.view.toWorld(e.clientX, e.clientY),
      pos = { x: p.x - f.x, y: p.y - f.y }
    const kind = e.dataTransfer.getData('application/x-huaye') as Kind
    if (types.includes(kind)) insert(kind, f, pos)
    if (file) void image(file, f, pos)
  }
  return (
    <div className={'app ' + (left ? 'leftOpen ' : '') + (right ? 'rightOpen' : '')}>
      <Corners
        title={doc.title}
        home={() => {
          if (book.busy) {
            notify('正在保存，请稍候…')
            return
          }
          location.assign('/')
        }}
        library={library}
        add={createDoc}
        left={left}
        right={right}
        online={online}
        auth={authEnabled}
        status={
          <span
            className={'status ' + (book.problem ? 'error' : '')}
            title={online ? '连接本机设计服务' : mac ? '保存在这台 Mac 上' : '离线文件存储在当前浏览器'}
          >
            {book.problem ? <CloudOff /> : <CloudCheck />}
            {book.problem
              ? '未保存'
              : book.busy
                ? '保存中'
                : approved
                  ? '已确认'
                  : online
                    ? '已同步'
                    : '本地已保存'}{' '}
            · V{rev}
          </span>
        }
        layers={() => toggle('left')}
        props={() => toggle('right')}
        comments={() => show('comments')}
        pending={pending.length}
        agent={() => show('agent')}
        reference={() => show('reference')}
        share={openShare}
        account={openAccount}
        deliver={() => show('export')}
        history={historyPanel}
        canPlay={!!current}
        preview={() => play(doc.entry || current.id)}
      />
      <div className="desk">
        <aside className="left panel">
          <Library
            doc={doc}
            s={s}
            pick={select}
            edit={edit}
            focus={fit}
            add={() => setTool('frame')}
            insert={insert}
            arrange={arrange}
          />
        </aside>
        <main onDragOver={(e) => e.preventDefault()} onDrop={newLayerAt}>
          <DesignCanvas
            doc={doc}
            selection={s}
            setSelection={select}
            tool={link ? 'select' : tool}
            setTool={setTool}
            controls={controls}
            onPlace={place}
            onAdd={addFrame}
            onRename={(f) => {
              setRenameId(f.id)
              rename(f.title)
              show('rename')
            }}
            onPlay={play}
            render={(f, v, passive) => (
              <LayerEditor
                doc={doc}
                frame={f}
                view={v}
                passive={passive}
                selection={s}
                select={select}
                edit={edit}
                tool={tool}
                setTool={setTool}
                note={(p) => {
                  seedNote(p)
                  show('comments')
                }}
                textId={typing}
                typing={type}
                elementActions={
                  s?.kind === 'dom' &&
                  s.frameId === f.id &&
                  !typing &&
                  !draw &&
                  !resizing &&
                  !link &&
                  !passive &&
                  tool === 'select' ? (
                    <>
                      <button onClick={() => toggle('right')} title="编辑选中图层" aria-pressed={right}>
                        <Settings2 />
                        属性
                      </button>
                      {online && (
                        <button onClick={() => show('agent')} title="将此选区交给 Codex">
                          <Sparkles />
                          交给 Codex
                        </button>
                      )}
                    </>
                  ) : null
                }
                notesVisible={notesVisible}
                onNote={() => show('comments')}
              />
            )}
            frameActions={(f, v) => (
              <FrameActions
                frame={f}
                view={v}
                online={online}
                ask={() => show('agent')}
                run={() => play(f.id)}
                inspect={() => setRight(true)}
                size={() => {
                  setDraw(false)
                  setResizing(resizing === f.id ? '' : f.id)
                }}
                zoom={() => fit(f.id)}
              />
            )}
            footer={footer}
          />
          {book.problem && (
            <div className="problem">
              <span>{book.problem}</span>
              <button onClick={book.saveCopy}>另存副本</button>
              <button onClick={book.retry}>重试</button>
              <button onClick={() => output('json')}>导出</button>
            </div>
          )}
        </main>
        <aside className="right panel">
          <div className="barTabs">
            <button
              className={s ? 'chosen' : ''}
              onClick={() => {
                if (!s && current) select({ kind: 'frames', ids: [current.id] })
              }}
            >
              <Settings2 />
              属性
            </button>
            <button className={!s ? 'chosen' : ''} onClick={() => select(null)}>
              <FileCode2 />
              说明
            </button>
          </div>
          <div className="props" key={s?.ids.join(',') || 'board'}>
            <Inspector
              doc={doc}
              s={s}
              edit={edit}
              duplicate={duplicate}
              remove={remove}
              image={() => upload.current?.click()}
              connect={beginLink}
              focus={fit}
            />
          </div>
        </aside>
        {(left || right) && (
          <button
            className="shadeMobile"
            onClick={() => {
              setLeft(false)
              setRight(false)
            }}
            aria-label="收起面板"
          />
        )}
      </div>
      <input
        type="file"
        ref={openFile}
        accept=".zip,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void loadFile(file)
          e.target.value = ''
        }}
      />
      <input
        type="file"
        ref={upload}
        accept="image/png,image/webp,image/jpeg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void image(file)
          e.target.value = ''
        }}
      />
      {modal === 'reference' && (
          <WebBrowser
            close={close}
            frame={current}
            initial={reference}
            component={(w, h, layers) => {
              if (newFrame(w, h, 0, '网页组件', layers)) setReference(null)
            }}
            attach={(image, create, layers) => {
              const frame = create ? newFrame(image.width, image.height, 0, '网页还原', layers) : current.id
              if (!frame) return
              setReference({ ...image, frame })
              setResizing('')
              if (!create) fit(frame)
              close()
            }}
          />
      )}
      {reference && compareFrame && (
        <ReferenceBar
          key={compareFrame.id}
          reference={reference}
          frame={compareFrame}
          board={doc.id}
          revision={rev}
          choose={() => show('reference')}
          focus={() => selectTool(compareFrame.id)}
          close={() => setReference(null)}
          copy={copy}
        />
      )}
      {modal === 'library' && (
        <PopupBox title="我的画布" close={close}>
          <div className="between docPrefs">
            <button
              title="重命名画布"
              onClick={() => {
                setRenameId('')
                rename(doc.title)
                show('rename')
              }}
            >
              <PenLine />
              重命名
            </button>
            <button onClick={() => setLight((v) => !v)}>
              {light ? <Moon /> : <Sun />}
              {light ? '使用深色外观' : '使用浅色外观'}
            </button>
          </div>
          <div className="row">
            <button className="primary" onClick={createDoc}>
              <Plus />
              新建画布
            </button>
            <button className="secondary" onClick={() => openFile.current?.click()}>
              <Upload />
              打开文件
            </button>
          </div>
          <div className="collection">
            {docs.map((item) => (
              <button
                key={item.id}
                onClick={() => (item.id === doc.id ? close() : book.go(item.id))}
                className={item.id === doc.id ? 'on' : ''}
              >
                <Layers />
                <span>{item.title}</span>
                <small>
                  V{item.rev} {item.approved ? '· 已确认' : ''}
                </small>
              </button>
            ))}
          </div>
          <p>可打开画页 JSON 或画页导出的 .vetd.zip。导入会新建副本，保留原画布。</p>
          <button className="textBtn" onClick={() => book.newDoc(sample(uid('d')))}>
            打开新的旅行示例 <ArrowUpRight />
          </button>
        </PopupBox>
      )}
      {modal === 'new' && (
        <PopupBox title="新建空白画布" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void book.newDoc(empty(name.trim() || '未命名画布'))
            }}
          >
            <input
              aria-label="画布名称"
              autoFocus
              value={name}
              maxLength={70}
              onChange={(e) => rename(e.target.value)}
              placeholder="给这份设计起个名字"
            />
            <button type="submit" className="primary">
              开始画图
            </button>
          </form>
        </PopupBox>
      )}
      {modal === 'rename' && (
        <PopupBox title={renameId ? '重命名画框' : '重命名画布'} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              edit((d) => {
                if (renameId) d.frames.find((a) => a.id === renameId)!.title = name
                else d.title = name
              })
              close()
            }}
          >
            <input
              aria-label="名称"
              autoFocus
              value={name}
              maxLength={70}
              onChange={(e) => rename(e.target.value)}
            />
            <button type="submit" className="primary" disabled={!name.trim()}>
              保存
            </button>
          </form>
        </PopupBox>
      )}
      {modal === 'comments' && (
        <PopupBox title={seed ? '添加批注' : '画布批注'} close={close}>
          {seed ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const text = String(new FormData(e.currentTarget).get('text')).trim()
                if (!text) return
                edit((d) => d.comments.push({ ...seed, text, id: uid('c'), done: false }))
                close()
              }}
            >
              <textarea
                aria-label="批注内容"
                autoFocus
                name="text"
                rows={4}
                maxLength={900}
                placeholder="告诉 Agent 这里需要怎样修改…"
              />
              <button className="primary">保存批注</button>
            </form>
          ) : (
            <button
              className="secondary"
              onClick={() => {
                setTool('note')
                close()
              }}
            >
              <MapPin />
              在画布上标记
            </button>
          )}
          {!doc.comments.length && !seed && <p>暂时没有批注。点选画面上的位置，把修改意见留在对应控件上。</p>}
          {doc.comments.map((c, i) => (
            <div key={c.id} className="comment">
              <span>
                {i + 1} · {doc.frames.find((f) => f.id === c.frame)?.title}
              </span>
              <p>{c.text}</p>
              <div className="row">
                <button
                  onClick={() => {
                    close()
                    selectTool(c.frame)
                    if (c.node) select({ kind: 'dom', frameId: c.frame, ids: [c.node] })
                  }}
                >
                  定位
                </button>
                <button
                  onClick={() =>
                    edit((d) => {
                      d.comments[i].done = !c.done
                    })
                  }
                >
                  {c.done ? '重新打开' : '标为完成'}
                </button>
              </div>
            </div>
          ))}
        </PopupBox>
      )}
      {modal === 'agent' && (
        <PopupBox title="和 Agent 一起画" close={close}>
          {online ? (
            <>
              <p>
                在已连接的 Codex 或 Antigravity 里描述需求，Agent
                可直接添加画框，读取选区或改动指定的图层。当前文档为 V{rev}。
              </p>
              <div className="code">{doc.id}</div>
              <button
                className="primary"
                onClick={() =>
                  copy(
                    '请用画页 MCP 读取「' +
                      doc.title +
                      '」 ' +
                      doc.id +
                      ' 的最新画布和选区，' +
                      (s?.ids.length ? '当前选中 ' + s.ids.join(', ') + '，' : '') +
                      '直接在该画布上修改原型，保留其余手动修改。确认前不写正式代码。我的需求是：',
                  )
                }
              >
                <ClipboardCopy />
                复制画布和选区给 Agent
              </button>
              {authEnabled ? (
                <McpConnection config={mcp} busy={mcpBusy} copy={copy} update={updateMcp} />
              ) : (
                <>
                  <p>服务地址</p>
                  <div className="code">{location.origin}/mcp</div>
                  <p>如未连接，请在本机安装配套的画页插件。</p>
                </>
              )}
            </>
          ) : (
            <>
              <p>
                {mac
                  ? '要与 Codex 协作，请导出可编辑画布，切换到窗口右上角的「云端」，登录后导入画布并连接 MCP。'
                  : '你正在使用离线画布。可以自由绘制、修改、连线和预览。要与 Codex 实时协作，请打开安装包中的本地服务，然后导入这里导出的画布。'}
              </p>
              <button className="primary" onClick={() => output('json')}>
                保存可编辑画布
              </button>
            </>
          )}
        </PopupBox>
      )}
      {modal === 'export' && (
        <PopupBox title="导出与开发交接" close={close}>
          <p>
            {doc.title} · V{rev} · {doc.frames.length} 张画框
          </p>
          <div className="collection">
            <button onClick={() => output('json')}>
              <FileJson2 />
              <span>可编辑画布</span>
              <small>JSON</small>
            </button>
            <button onClick={() => output('vetd')} disabled={!current}>
              <FileCode2 />
              <span>Vetta 设计目录与 React 源码</span>
              <small>.vetd.zip</small>
            </button>
            <button onClick={() => output('image')} disabled={!current}>
              <ImagePlus />
              <span>当前画框 · {current?.title}</span>
              <small>PNG</small>
            </button>
          </div>
          {online ? (
            <>
              <button className="primary" disabled={!current || disable} onClick={confirm}>
                <Copy />
                {approved ? '复制已确认稿引用' : '复制 V' + rev + ' 确认语'}
              </button>
              <p>
                {approved
                  ? '可以让另一个 Agent 读取这一版并实现。继续绘制会创建待确认的新版本。'
                  : '粘贴到 Codex 或 Antigravity 对话并发送，才会交给 Agent 实现。继续编辑后需重新确认。'}
              </p>
            </>
          ) : (
            <p>离线画布可导出文件。连接本地服务后，才能在对话中确认版本和交接开发。</p>
          )}
        </PopupBox>
      )}
      {modal === 'history' && (
        <PopupBox title="历史版本" close={close}>
          <p>点击历史版本，在新画布中打开副本。</p>
          <div className="collection">
            {revisions.map((r) => (
              <button
                key={r.rev}
                onClick={async () => {
                  try {
                    const old = await request('open?id=' + doc.id + '&rev=' + r.rev)
                    await book.newDoc({
                      ...old.doc,
                      id: uid('d'),
                      title: old.doc.title.slice(0, 55) + ' · V' + r.rev,
                    })
                  } catch (e) {
                    notify(friendly(e))
                  }
                }}
              >
                <span>
                  V{r.rev} · {r.author} {r.approved ? '· 已确认' : ''}
                </span>
                <small>{new Date(r.updated).toLocaleString()}</small>
              </button>
            ))}
          </div>
        </PopupBox>
      )}
      {modal === 'share' && (
        <PopupBox title="分享只读预览" close={close}>
          {online ? (
            <>
              <div className="between shareRow">
                <div>
                  <b>公开只读链接</b>
                  <p>获得链接的人无需登录，可直接点击交互和浏览全部画框。</p>
                </div>
                <button
                  className={share?.enabled ? 'primary' : 'secondary'}
                  disabled={shareBusy}
                  onClick={() => updateShare({ enabled: !share?.enabled })}
                >
                  {share?.enabled ? '已开启' : '开启分享'}
                </button>
              </div>
              {share?.enabled && share.token && (
                <>
                  <div className="code">{location.origin + '/s/' + share.token}</div>
                  <div className="row">
                    <button className="primary" onClick={() => copy(location.origin + '/s/' + share.token)}>
                      <Copy />
                      复制分享链接
                    </button>
                    <button
                      className="secondary"
                      onClick={() =>
                        window.open(location.origin + '/s/' + share.token, '_blank', 'noopener,noreferrer')
                      }
                    >
                      <ExternalLink />
                      打开预览
                    </button>
                    <button
                      className="secondary"
                      title="重新生成链接，旧链接立即失效"
                      disabled={shareBusy}
                      onClick={() => updateShare({ enabled: true, rotate: true })}
                    >
                      <RefreshCw />
                    </button>
                  </div>
                  <div className="shareOptionBox">
                    <b>版本同步方式</b>
                    <div className="row">
                      <button
                        className={share.rev === null ? 'on' : 'secondary'}
                        disabled={shareBusy}
                        onClick={() => updateShare({ enabled: true, rev: null })}
                      >
                        跟随最新版 (V{rev})
                      </button>
                      <button
                        className={share.rev === rev ? 'on' : 'secondary'}
                        disabled={shareBusy}
                        onClick={() => updateShare({ enabled: true, rev })}
                      >
                        锁定当前版 (V{rev})
                      </button>
                    </div>
                    {share.rev !== null && share.rev !== rev && (
                      <p>当前链接已锁定在 V{share.rev}，点击右侧按钮可更新锁定至 V{rev}。</p>
                    )}
                  </div>
                  <p>访客仅可查看本画布的界面与交互，无法编辑、无法看到内部批注或其他画布。</p>
                </>
              )}
            </>
          ) : (
            <p>离线画布不支持生成在线分享链接，请在部署的在线服务中打开画布后分享。</p>
          )}
        </PopupBox>
      )}
      {modal === 'account' && authEnabled && (
        <PopupBox title="账号与安全" close={close}>
          <div className="between">
            <div>
              <b>当前登录：{account?.username || '...'}</b>
              <p>单人管理员模式 · 会话已持久化保存</p>
            </div>
            <button className="danger" disabled={authBusy} onClick={signOut}>
              <LogOut />
              退出登录
            </button>
          </div>
          {account?.needsPasswordChange && (
            <p className="warnTip">当前仍在使用初始访问码，建议下方设置你自己的账号和密码。</p>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fd = new FormData(form)
              const username = String(fd.get('username') || '').trim()
              const currentPassword = String(fd.get('currentPassword') || '')
              const newPassword = String(fd.get('newPassword') || '')
              const confirmPassword = String(fd.get('confirmPassword') || '')
              if (newPassword !== confirmPassword) {
                setAuthErr('两次输入的新密码不一致')
                return
              }
              setAuthErr('')
              setAuthBusy(true)
              try {
                const res = await authRequest('/auth/password', {
                  username,
                  currentPassword,
                  newPassword,
                })
                setAccount({ username: res.username, needsPasswordChange: false })
                form.reset()
                notify('账号密码已更新，其他设备需重新登录')
              } catch (err) {
                setAuthErr(friendly(err))
              } finally {
                setAuthBusy(false)
              }
            }}
          >
            <b>修改登录账号与密码</b>
            <input
              name="username"
              aria-label="登录账号"
              defaultValue={account?.username || 'admin'}
              key={account?.username || 'loading'}
              placeholder="登录账号（如 admin）"
              required
              minLength={2}
              maxLength={32}
            />
            <input
              type="password"
              name="currentPassword"
              aria-label="当前密码或访问码"
              placeholder="输入当前密码 / 初始访问码"
              autoComplete="current-password"
              required
            />
            <input
              type="password"
              name="newPassword"
              aria-label="新密码"
              placeholder="新密码（至少 8 位）"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
            />
            <input
              type="password"
              name="confirmPassword"
              aria-label="确认新密码"
              placeholder="再次输入新密码"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
            />
            {authErr && <p className="error">{authErr}</p>}
            <div className="row">
              <button type="submit" className="primary" disabled={authBusy}>
                保存新密码
              </button>
              <button
                type="button"
                className="secondary"
                disabled={authBusy}
                onClick={async () => {
                  setAuthBusy(true)
                  try {
                    await authRequest('/auth/logout-others', {})
                    notify('已注销其他设备的登录状态')
                  } catch (err) {
                    setAuthErr(friendly(err))
                  } finally {
                    setAuthBusy(false)
                  }
                }}
              >
                踢出其他设备
              </button>
            </div>
          </form>
        </PopupBox>
      )}
      {modal === 'delete' && (
        <PopupBox title="删除选中画框？" close={close}>
          <p>画框里的图层和相关连线也会一起移除。可以撤销。</p>
          <div className="row">
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button className="danger" onClick={removeNow}>
              删除画框
            </button>
          </div>
        </PopupBox>
      )}
      {modal === 'copy' && (
        <PopupBox title="复制到 Agent 对话" close={close}>
          <textarea readOnly rows={5} value={clip} autoFocus onFocus={(e) => e.target.select()} />
        </PopupBox>
      )}
      {preview && <Preview doc={doc} id={preview} exit={() => play('')} />}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
