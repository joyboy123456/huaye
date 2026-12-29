import { WorkspaceStart } from './WorkspaceStart'
import { Preview } from './images'
import { McpConnection } from './McpConnection'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  Download,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  Link2,
  Plus,
  Search,
  Upload,
  Sun,
  Moon,
  ShieldCheck,
  LogOut,
  MoreHorizontal,
  PenLine,
  Play,
  Copy,
  Trash2,
  ExternalLink,
  RefreshCw,
  FolderInput,
  X,
  SlidersHorizontal,
  Sparkles,
  Layers,
  Inbox,
} from 'lucide-react'
import { type Doc, type Frame, empty, uid } from '../shared/document'
import { importDoc } from '../shared/export'
import { sample } from '../shared/sample'
import { LayerFace, nodeRect } from './Surface'
import {
  online,
  authEnabled,
  saveLocalProject,
  localGet,
  authRequest,
  request,
  list,
  friendly,
  type BoardItem,
  type Category,
  type ShareConfig,
  type McpConfig,
} from './workspace'

const presets = [
  { id: 'phone', label: '手机', width: 390, height: 844 },
  { id: 'tablet', label: '平板', width: 1280, height: 800 },
  { id: 'desktop', label: '桌面', width: 1440, height: 900 },
]
const CAT_COLORS = ['#5057E7', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#8B5CF6']

type Filter = 'recent' | 'shared' | 'approved' | 'uncategorized' | { cat: string }
type HomeModal =
  | { kind: 'preview'; id: string }
  | { kind: 'new'; name?: string }
  | { kind: 'cat'; edit?: Category }
  | { kind: 'delCat'; cat: Category }
  | { kind: 'move'; board: BoardItem }
  | { kind: 'rename'; board: BoardItem }
  | { kind: 'delete'; board: BoardItem }
  | { kind: 'share'; board: BoardItem }
  | { kind: 'mcp' }
  | { kind: 'account' }
  | { kind: 'copy'; text: string }

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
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

function ProjectPreview({ id, close }: { id: string; close: () => void }) {
  const [doc, setDoc] = useState<Doc>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = online ? await request('open?id=' + encodeURIComponent(id)) : localGet(id)
        if (!result?.doc?.frames.length) throw Error('这个项目还没有画框')
        if (active) setDoc(result.doc)
      } catch (e) {
        if (active) setError(friendly(e))
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [id])
  if (!doc)
    return (
      <Modal title="交互预览" close={close}>
        <p>{error || '正在读取原型…'}</p>
      </Modal>
    )
  return <Preview doc={doc} id={doc.entry || doc.frames[0].id} exit={close} fromHome />
}

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + ' 分钟前'
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' 小时前'
  if (diff < 7 * 86_400_000) return Math.floor(diff / 86_400_000) + ' 天前'
  const d = new Date(iso)
  return d.getMonth() + 1 + '月' + d.getDate() + '日'
}

type ThumbPayload = { id: string; rev: number; frame: Frame | null; assets: Doc['assets'] }
const thumbCache = new Map<string, ThumbPayload>()

const CardThumb = memo(function CardThumb({
  id,
  rev,
  compact = false,
}: {
  id: string
  rev: number
  compact?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const key = id + ':' + rev
  const [data, setData] = useState<ThumbPayload | null>(() => thumbCache.get(key) || null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const cached = thumbCache.get(key)
    if (cached) {
      setData(cached)
      return
    }
    const el = host.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const ob = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          ob.disconnect()
        }
      },
      { rootMargin: '200px' },
    )
    ob.observe(el)
    return () => ob.disconnect()
  }, [key])

  useEffect(() => {
    if (!visible) return
    const cached = thumbCache.get(key)
    if (cached) {
      setData(cached)
      return
    }
    if (!online) {
      try {
        const doc = localGet(id)?.doc
        if (doc)
          setData({
            id,
            rev,
            frame: doc.frames.find((f) => f.id === doc.entry) || doc.frames[0] || null,
            assets: doc.assets,
          })
      } catch {
        setData(null)
      }
      return
    }
    let active = true
    request('thumb?id=' + encodeURIComponent(id) + '&rev=' + rev)
      .then((res: ThumbPayload) => {
        thumbCache.set(key, res)
        if (active) setData(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [visible, key, id, rev])

  const [size, measure] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = host.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { width: boxW, height: boxH } = size
  const frame = data?.frame
  if (!frame || !boxW || !boxH) {
    return (
      <div ref={host} className={compact ? 'homeMiniThumb emptyThumb' : 'homeThumb emptyThumb'}>
        <Layers size={compact ? 16 : 26} />
      </div>
    )
  }
  const scale = Math.min(boxW / frame.width, boxH / frame.height, 1)
  const w = Math.max(12, Math.round(frame.width * scale))
  const h = Math.max(12, Math.round(frame.height * scale))
  return (
    <div ref={host} className={compact ? 'homeMiniThumb' : 'homeThumb'}>
      <div
        className="homeThumbFrame"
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
                <LayerFace node={n} assets={data.assets} />
              </div>
            ))}
        </div>
      </div>
    </div>
  )
})

export function Home() {
  const [boards, setBoards] = useState<BoardItem[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('recent')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<'updated' | 'opened' | 'title'>('updated')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [menuAbove, setMenuAbove] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const categoryMenu = useRef<HTMLDivElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const [modal, setModal] = useState<HomeModal | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)

  const [share, setShare] = useState<ShareConfig | null>(null)
  const [shareBusy, setShareBusy] = useState(false)
  const [mcp, setMcp] = useState<McpConfig | null>(null)
  const [mcpBusy, setMcpBusy] = useState(false)
  const [account, setAccount] = useState<{ username: string; needsPasswordChange?: boolean } | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [authErr, setAuthErr] = useState('')
  const [catColor, setCatColor] = useState(CAT_COLORS[0])

  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem('huaye-editor-theme') === 'light'
    } catch {
      return false
    }
  })

  useEffect(() => {
    document.title = '画页 · 原型工作台'
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    try {
      localStorage.setItem('huaye-editor-theme', light ? 'light' : 'dark')
    } catch {}
  }, [light])

  const notify = useCallback((msg: string) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3200)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const [items, cats] = await Promise.all([list(), online ? request('categories') : Promise.resolve([])])
      setBoards(items)
      setCategories(cats)
    } catch (e) {
      notify(friendly(e))
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!menuId) return
    const closeMenu = () => setMenuId(null)
    window.addEventListener('click', closeMenu)
    return () => window.removeEventListener('click', closeMenu)
  }, [menuId])

  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!categoryMenu.current?.contains(e.target as Node)) setCategoriesOpen(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenuId(null)
        setCategoriesOpen(false)
        if (!authBusy && !shareBusy && !mcpBusy) setModal(null)
      }
      if (!modal && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchBox.current?.focus()
      }
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', key)
    }
  }, [modal, authBusy, shareBusy, mcpBusy])

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const items = boards.filter((b) => {
      if (filter === 'shared' && !b.shared) return false
      if (filter === 'approved' && !b.approved) return false
      if (filter === 'uncategorized' && b.categoryId) return false
      if (typeof filter === 'object' && b.categoryId !== filter.cat) return false
      if (q) {
        const hay = (b.title + ' ' + b.id + ' ' + (b.brief || '')).toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    return [...items].sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh-CN')
      if (sort === 'opened') {
        const ta = a.lastOpened || a.updated
        const tb = b.lastOpened || b.updated
        return tb.localeCompare(ta)
      }
      return b.updated.localeCompare(a.updated)
    })
  }, [boards, filter, search, sort])

  const openBoard = (id: string) => {
    if (online) location.assign('/?id=' + encodeURIComponent(id))
    else {
      location.hash = id
      location.reload()
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      notify('已复制到剪贴板')
    } catch {
      setModal({ kind: 'copy', text })
    }
  }

  async function createBoard(title: string, categoryId: string | null, template = 'blank') {
    if (creating) return
    setCreating(true)
    try {
      const id = uid('d')
      const doc =
        template === 'sample'
          ? { ...sample(id), title: title.trim() || '周末旅行指南' }
          : empty(title.trim() || '未命名画布', id)
      const preset = presets.find((p) => p.id === template)
      if (preset) {
        const frame = {
          id: uid('f'),
          title: preset.label,
          width: preset.width,
          height: preset.height,
          x: 0,
          y: 0,
          fill: '#FFFFFF',
          nodes: [],
        }
        doc.entry = frame.id
        doc.frames.push(frame)
      }
      if (online) {
        await request('save', { base: 0, doc })
        if (categoryId) await request('board-category', { id, categoryId })
      } else saveLocalProject(doc)
      openBoard(id)
    } catch (e) {
      setCreating(false)
      notify(friendly(e))
    }
  }

  async function handleImport(file: File) {
    try {
      const d = await importDoc(file)
      const id = uid('d')
      const doc = { ...d, id }
      if (online) {
        await request('save', { base: 0, doc })
        if (typeof filter === 'object') await request('board-category', { id, categoryId: filter.cat })
      } else saveLocalProject(doc)
      openBoard(id)
    } catch (e) {
      notify(friendly(e))
    }
  }

  async function openShareModal(board: BoardItem) {
    setMenuId(null)
    setShare(null)
    setShareBusy(true)
    setModal({ kind: 'share', board })
    try {
      setShare(await request('share-config?id=' + encodeURIComponent(board.id)))
    } catch (e) {
      notify(friendly(e))
    } finally {
      setShareBusy(false)
    }
  }

  async function updateShare(
    board: BoardItem,
    patch: { enabled?: boolean; rev?: number | null; rotate?: boolean },
  ) {
    setShareBusy(true)
    try {
      const next: ShareConfig = await request('share-config', { id: board.id, ...patch })
      setShare(next)
      setBoards((prev) => prev.map((b) => (b.id === board.id ? { ...b, shared: next.enabled } : b)))
      if (patch.rotate) notify('已重新生成分享链接，旧链接已失效')
      else if (patch.enabled === true) notify('已开启只读分享预览')
      else if (patch.enabled === false) notify('已关闭分享链接')
    } catch (e) {
      notify(friendly(e))
    } finally {
      setShareBusy(false)
    }
  }

  async function openMcpModal() {
    setMcpBusy(true)
    setModal({ kind: 'mcp' })
    try {
      setMcp(await authRequest('/auth/mcp'))
    } catch (e) {
      notify(friendly(e))
    } finally {
      setMcpBusy(false)
    }
  }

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

  async function openAccountModal() {
    setAuthErr('')
    setModal({ kind: 'account' })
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

  const activeCategory = typeof filter === 'object' ? catMap.get(filter.cat) : null
  const byCategory = typeof filter === 'object' || filter === 'uncategorized'
  const categoryId = activeCategory?.id || null
  return (
    <div className="homeShell" data-home-view>
      <header className="workspaceBar" inert={!!modal}>
        <div className="homeBrand">
          <svg viewBox="0 0 32 32" width={30} height={30} aria-hidden="true">
            <rect width="32" height="32" rx="10" fill="#5057E7" />
            <path d="m6 17 10-10 5 5-10 10zM14 23 24 13l3 3-10 10z" fill="white" />
            <circle cx="9" cy="9" r="2.1" fill="#b5ffdb" />
          </svg>

          <b>画页</b>
          <span>工作台</span>
        </div>
        <div className="workspaceUtilities">
          {authEnabled && (
            <a
              className="tabletDownload"
              href="/download/huaye-tablet.apk"
              download
              aria-label="下载 Android 平板版"
              title="下载 Android 平板版（测试版）"
            >
              <Download size={18} />
            </a>
          )}

          <button title={light ? '深色外观' : '浅色外观'} onClick={() => setLight(!light)}>
            {light ? <Moon /> : <Sun />}
          </button>
          {authEnabled && (
            <button title="账号与安全" aria-label="账号与安全" onClick={openAccountModal}>
              <ShieldCheck />
            </button>
          )}
        </div>
      </header>
      <main className="homeMain" inert={!!modal}>
        <WorkspaceStart
          busy={creating}
          create={(name) => void createBoard(name, categoryId)}
          upload={() => fileInput.current?.click()}
          template={(name) => setModal({ kind: 'new', name })}
          connect={authEnabled ? openMcpModal : undefined}
        />
        <div className="homeBody">
          <header className="homeTopBar">
            <nav className="homeFilters" aria-label="项目视图">
              {(
                [
                  ['recent', '最近项目'],
                  ['shared', '已分享'],
                  ['approved', '已确认'],
                ] as const
              ).map(([key, name]) => (
                <button
                  key={key}
                  aria-label={name}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {name}
                  {filter === key && <small>{filtered.length}</small>}
                </button>
              ))}
              {online && (
                <div className="homeCategory" ref={categoryMenu}>
                  <button
                    aria-label="项目分类"
                    aria-expanded={categoriesOpen}
                    aria-pressed={byCategory}
                    onClick={() => setCategoriesOpen(!categoriesOpen)}
                  >
                    {activeCategory && <i className="catDot" style={{ background: activeCategory.color }} />}
                    <span>{activeCategory?.name || (byCategory ? '未分类' : '分类')}</span>
                    <ChevronDown />
                  </button>
                  {categoriesOpen && (
                    <div className="categoryPicker">
                      <div className="homeSectionHead">
                        <span>项目分类</span>
                        <button
                          title="新建分类"
                          aria-label="新建分类"
                          onClick={() => {
                            setCatColor(CAT_COLORS[categories.length % CAT_COLORS.length])
                            setCategoriesOpen(false)
                            setModal({ kind: 'cat' })
                          }}
                        >
                          <FolderPlus />
                        </button>
                      </div>

                      <div className="homeCatList">
                        {categories.map((cat) => {
                          const active = typeof filter === 'object' && filter.cat === cat.id
                          return (
                            <div key={cat.id} className={'homeCatRow ' + (active ? 'active' : '')}>
                              <button
                                className="homeCatBtn"
                                onClick={() => {
                                  setFilter({ cat: cat.id })
                                  setCategoriesOpen(false)
                                }}
                              >
                                <i className="catDot" style={{ background: cat.color }} />
                                <span>{cat.name}</span>
                                <small>{cat.count}</small>
                              </button>
                              <div className="homeCatOps">
                                <button
                                  title="编辑分类"
                                  aria-label={'编辑分类 ' + cat.name}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setCatColor(cat.color)
                                    setCategoriesOpen(false)
                                    setModal({ kind: 'cat', edit: cat })
                                  }}
                                >
                                  <PenLine />
                                </button>
                                <button
                                  title="删除分类"
                                  aria-label={'删除分类 ' + cat.name}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setCategoriesOpen(false)
                                    setModal({ kind: 'delCat', cat })
                                  }}
                                >
                                  <Trash2 />
                                </button>
                              </div>
                            </div>
                          )
                        })}
                        <button
                          className={'homeNavItem ' + (filter === 'uncategorized' ? 'active' : '')}
                          onClick={() => {
                            setFilter('uncategorized')
                            setCategoriesOpen(false)
                          }}
                        >
                          <Inbox />
                          <span>未分类</span>
                          <small>{boards.filter((b) => !b.categoryId).length}</small>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </nav>
            <div className="row homeTopTools">
              <label className="homeSearch">
                <Search />
                <input
                  ref={searchBox}
                  aria-label="搜索项目"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索项目"
                />
                {search && (
                  <button aria-label="清除搜索" onClick={() => setSearch('')}>
                    <X />
                  </button>
                )}
              </label>
              <label className="sortWrap">
                <SlidersHorizontal />
                <select
                  aria-label="排序方式"
                  className="homeSort"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as 'updated' | 'opened' | 'title')}
                >
                  <option value="updated">最近更新</option>
                  <option value="opened">最近打开</option>
                  <option value="title">按名称</option>
                </select>
                <ChevronDown />
              </label>
              <div className="shareModeTabs" role="group" aria-label="视图切换">
                <button
                  title="卡片网格"
                  aria-pressed={view === 'grid'}
                  className={view === 'grid' ? 'on' : ''}
                  onClick={() => setView('grid')}
                >
                  <LayoutGrid />
                </button>
                <button
                  title="列表视图"
                  aria-pressed={view === 'list'}
                  className={view === 'list' ? 'on' : ''}
                  onClick={() => setView('list')}
                >
                  <List />
                </button>
              </div>
            </div>
          </header>

          {loading ? (
            <div className="homeEmpty">
              <p>正在加载项目…</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="homeEmpty">
              <div className="emptyMark">
                <Folder size={30} />
              </div>
              <h2>{search ? '没有找到匹配的项目' : '这里还没有项目'}</h2>
              <p>
                {search
                  ? '换个关键词试试，或清除搜索条件。'
                  : '新建一份原型画布，或从本地导入 .huaye.json / .vetd.zip 文件。'}
              </p>
              <div className="row">
                {search ? (
                  <button className="secondary" onClick={() => setSearch('')}>
                    清除搜索
                  </button>
                ) : (
                  <>
                    <button className="primary" onClick={() => setModal({ kind: 'new' })}>
                      <Plus />
                      新建项目
                    </button>
                    <button className="secondary" onClick={() => fileInput.current?.click()}>
                      <Upload />
                      导入文件
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : view === 'grid' ? (
            <div className="homeGrid">
              {filtered.map((item) => {
                const cat = item.categoryId ? catMap.get(item.categoryId) : null
                return (
                  <article key={item.id} className="homeCard" data-project-card={item.id}>
                    <div className="homeCardStage">
                      <div
                        className="homeOpen"
                        aria-label={'打开 ' + item.title}
                        role="button"
                        tabIndex={0}
                        onClick={() => openBoard(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openBoard(item.id)
                          }
                        }}
                      >
                        <CardThumb id={item.id} rev={item.rev} />
                      </div>
                      {item.frameCount !== 0 && (
                        <button
                          className="homePlay"
                          title="交互预览"
                          aria-label={'预览 ' + item.title}
                          onClick={() => setModal({ kind: 'preview', id: item.id })}
                        >
                          <Play />
                        </button>
                      )}
                      <div className="homeCardBadges">
                        {item.shared && (
                          <button
                            className="homeBadge shared"
                            title="已开启只读分享，点击管理"
                            onClick={(e) => {
                              e.stopPropagation()
                              void openShareModal(item)
                            }}
                          >
                            <Link2 size={11} />
                            已分享
                          </button>
                        )}
                        {item.approved && <span className="homeBadge approved">已确认</span>}
                      </div>
                    </div>
                    <div className="homeCardInfo">
                      <div className="between">
                        <button
                          className="homeCardTitle"
                          onClick={() => openBoard(item.id)}
                          title={item.title}
                        >
                          <span>{item.title}</span>
                        </button>
                        <div className="homeMenuWrap">
                          <button
                            className="homeIconBtn"
                            aria-label={'项目操作 ' + item.title}
                            title="更多操作"
                            onClick={(e) => {
                              e.stopPropagation()
                              const rect = e.currentTarget.getBoundingClientRect()
                              setMenuAbove(rect.bottom + 246 > innerHeight && rect.top >= 246)
                              setMenuId(menuId === item.id ? null : item.id)
                            }}
                          >
                            <MoreHorizontal />
                          </button>
                          {menuId === item.id && (
                            <div
                              className={menuAbove ? 'homeDropdown above' : 'homeDropdown'}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button onClick={() => openBoard(item.id)}>
                                <ExternalLink />
                                打开画布
                              </button>
                              <button onClick={() => void openShareModal(item)}>
                                <Link2 />
                                分享预览
                              </button>
                              <button
                                onClick={() => {
                                  setMenuId(null)
                                  setModal({ kind: 'move', board: item })
                                }}
                              >
                                <FolderInput />
                                移动分类
                              </button>
                              <button
                                onClick={() => {
                                  setMenuId(null)
                                  setModal({ kind: 'rename', board: item })
                                }}
                              >
                                <PenLine />
                                重命名
                              </button>
                              <button
                                onClick={async () => {
                                  setMenuId(null)
                                  try {
                                    await request('board-duplicate', { id: item.id })
                                    notify('已创建项目副本')
                                    await refresh()
                                  } catch (e) {
                                    notify(friendly(e))
                                  }
                                }}
                              >
                                <Copy />
                                复制副本
                              </button>
                              <i className="homeDropSep" />
                              <button
                                className="dangerItem"
                                onClick={() => {
                                  setMenuId(null)
                                  setModal({ kind: 'delete', board: item })
                                }}
                              >
                                <Trash2 />
                                删除项目
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="between homeCardMeta">
                        <small>
                          V{item.rev} · {item.frameCount ?? 0} 画框 · {relativeTime(item.updated)}
                        </small>
                        <button
                          className="homeCatPill"
                          title="修改项目分类"
                          onClick={() => setModal({ kind: 'move', board: item })}
                        >
                          {cat ? (
                            <>
                              <i className="catDot" style={{ background: cat.color }} />
                              <span>{cat.name}</span>
                            </>
                          ) : (
                            <span className="mutedText">未分类</span>
                          )}
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="homeList">
              {filtered.map((item) => {
                const cat = item.categoryId ? catMap.get(item.categoryId) : null
                return (
                  <div key={item.id} className="homeListRow" data-project-row={item.id}>
                    <button className="homeListMain" onClick={() => openBoard(item.id)}>
                      <CardThumb id={item.id} rev={item.rev} compact />
                      <div className="homeListText">
                        <b>{item.title}</b>
                        <small>
                          V{item.rev} · {item.frameCount ?? 0} 画框 · 更新于 {relativeTime(item.updated)}
                        </small>
                      </div>
                    </button>
                    <button className="homeCatPill" onClick={() => setModal({ kind: 'move', board: item })}>
                      {cat ? (
                        <>
                          <i className="catDot" style={{ background: cat.color }} />
                          <span>{cat.name}</span>
                        </>
                      ) : (
                        <span className="mutedText">未分类</span>
                      )}
                    </button>
                    <div className="row homeListActions">
                      {item.frameCount !== 0 && (
                        <button
                          title="交互预览"
                          aria-label={'预览 ' + item.title}
                          onClick={() => setModal({ kind: 'preview', id: item.id })}
                        >
                          <Play />
                        </button>
                      )}
                      <button
                        className={item.shared ? 'soft' : 'secondary'}
                        title="分享预览"
                        onClick={() => void openShareModal(item)}
                      >
                        <Link2 />
                        <span>{item.shared ? '已分享' : '分享'}</span>
                      </button>
                      <button title="重命名" onClick={() => setModal({ kind: 'rename', board: item })}>
                        <PenLine />
                      </button>
                      <button title="删除" onClick={() => setModal({ kind: 'delete', board: item })}>
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </main>

      <input
        type="file"
        ref={fileInput}
        accept=".zip,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void handleImport(f)
          e.target.value = ''
        }}
      />

      {modal?.kind === 'preview' && <ProjectPreview id={modal.id} close={() => setModal(null)} />}
      {modal?.kind === 'new' && (
        <Modal title="新建原型项目" close={() => setModal(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const title = String(fd.get('title') || '').trim()
              const cat = String(fd.get('categoryId') || '') || null
              void createBoard(title, cat, String(fd.get('template')))
            }}
          >
            <label className="formField">
              <span>项目名称</span>
              <input
                name="title"
                autoFocus
                defaultValue={modal.name}
                placeholder="例如：订单中心改版"
                maxLength={70}
              />
            </label>
            <label className="formField">
              <span>所属分类</span>
              <select name="categoryId" defaultValue={typeof filter === 'object' ? filter.cat : ''}>
                <option value="">未分类</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="formField">
              <span>初始模板</span>
              <select name="template" defaultValue="phone">
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} · {p.width} × {p.height}
                  </option>
                ))}
                <option value="blank">空白画布</option>
                <option value="sample">周末旅行指南示例（含 2 页交互）</option>
              </select>
            </label>
            <div className="row">
              <button type="submit" disabled={creating} className="primary">
                <Sparkles />
                创建并进入画布
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal?.kind === 'cat' && (
        <Modal title={modal.edit ? '编辑分类' : '新建项目分类'} close={() => setModal(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              const name = String(fd.get('name') || '').trim()
              if (!name) return
              try {
                if (modal.edit) {
                  await request('category-update', { id: modal.edit.id, name, color: catColor })
                  notify('分类已更新')
                } else {
                  const created: Category = await request('category-create', { name, color: catColor })
                  notify('已创建分类「' + created.name + '」')
                }
                setModal(null)
                await refresh()
              } catch (err) {
                notify(friendly(err))
              }
            }}
          >
            <label className="formField">
              <span>分类名称</span>
              <input
                name="name"
                autoFocus
                defaultValue={modal.edit?.name || ''}
                placeholder="例如：移动端、后台系统、客户演示"
                maxLength={32}
                required
              />
            </label>
            <div className="formField">
              <span>标识颜色</span>
              <div className="row colorSwatches">
                {CAT_COLORS.map((c) => (
                  <button
                    type="button"
                    key={c}
                    aria-label={'颜色 ' + c}
                    className={'swatch ' + (catColor === c ? 'chosen' : '')}
                    style={{ background: c }}
                    onClick={() => setCatColor(c)}
                  />
                ))}
              </div>
            </div>
            <button type="submit" className="primary">
              {modal.edit ? '保存修改' : '创建分类'}
            </button>
          </form>
        </Modal>
      )}

      {modal?.kind === 'delCat' && (
        <Modal title="删除项目分类？" close={() => setModal(null)}>
          <p>删除分类「{modal.cat.name}」后，该分类下的项目不会被删除，将自动移入「未分类」。</p>
          <div className="row">
            <button className="secondary" onClick={() => setModal(null)}>
              取消
            </button>
            <button
              className="danger"
              onClick={async () => {
                try {
                  await request('category-delete', { id: modal.cat.id })
                  if (typeof filter === 'object' && filter.cat === modal.cat.id) setFilter('recent')
                  setModal(null)
                  notify('已删除分类')
                  await refresh()
                } catch (err) {
                  notify(friendly(err))
                }
              }}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}

      {modal?.kind === 'move' && (
        <Modal title="选择项目分类" close={() => setModal(null)}>
          <p>为「{modal.board.title}」指定所属分类：</p>
          <div className="collection">
            <button
              className={!modal.board.categoryId ? 'on' : ''}
              onClick={async () => {
                try {
                  await request('board-category', { id: modal.board.id, categoryId: null })
                  setModal(null)
                  notify('已移至未分类')
                  await refresh()
                } catch (err) {
                  notify(friendly(err))
                }
              }}
            >
              <Inbox />
              <span>未分类</span>
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                className={modal.board.categoryId === cat.id ? 'on' : ''}
                onClick={async () => {
                  try {
                    await request('board-category', { id: modal.board.id, categoryId: cat.id })
                    setModal(null)
                    notify('已移至「' + cat.name + '」')
                    await refresh()
                  } catch (err) {
                    notify(friendly(err))
                  }
                }}
              >
                <i className="catDot" style={{ background: cat.color }} />
                <span>{cat.name}</span>
                <small>{cat.count}</small>
              </button>
            ))}
          </div>
          <button
            className="textBtn"
            onClick={() => {
              setCatColor(CAT_COLORS[categories.length % CAT_COLORS.length])
              setModal({ kind: 'cat' })
            }}
          >
            <FolderPlus />
            新建分类
          </button>
        </Modal>
      )}

      {modal?.kind === 'rename' && (
        <Modal title="重命名项目" close={() => setModal(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const title = String(new FormData(e.currentTarget).get('title') || '').trim()
              if (!title) return
              try {
                await request('board-rename', { id: modal.board.id, title })
                setModal(null)
                notify('项目已重命名')
                await refresh()
              } catch (err) {
                notify(friendly(err))
              }
            }}
          >
            <input name="title" autoFocus defaultValue={modal.board.title} maxLength={70} required />
            <button type="submit" className="primary">
              保存
            </button>
          </form>
        </Modal>
      )}

      {modal?.kind === 'delete' && (
        <Modal title="删除项目？" close={() => setModal(null)}>
          <p>确定删除「{modal.board.title}」吗？该画布的所有历史版本与分享链接都将永久删除且无法恢复。</p>
          <div className="row">
            <button className="secondary" onClick={() => setModal(null)}>
              取消
            </button>
            <button
              className="danger"
              onClick={async () => {
                try {
                  await request('board-delete', { id: modal.board.id })
                  setModal(null)
                  notify('已删除项目')
                  await refresh()
                } catch (err) {
                  notify(friendly(err))
                }
              }}
            >
              永久删除
            </button>
          </div>
        </Modal>
      )}

      {modal?.kind === 'share' && (
        <Modal title={'分享只读预览 · ' + modal.board.title} close={() => setModal(null)}>
          <div className="between shareRow">
            <div>
              <b>公开只读链接</b>
              <p>获得链接的人无需登录，可直接交互体验和浏览全部画框。</p>
            </div>
            <button
              className={share?.enabled ? 'primary' : 'secondary'}
              disabled={shareBusy}
              onClick={() => updateShare(modal.board, { enabled: !share?.enabled })}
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
                  onClick={() => updateShare(modal.board, { enabled: true, rotate: true })}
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
                    onClick={() => updateShare(modal.board, { enabled: true, rev: null })}
                  >
                    跟随最新版 (V{modal.board.rev})
                  </button>
                  <button
                    className={share.rev === modal.board.rev ? 'on' : 'secondary'}
                    disabled={shareBusy}
                    onClick={() => updateShare(modal.board, { enabled: true, rev: modal.board.rev })}
                  >
                    锁定当前版 (V{modal.board.rev})
                  </button>
                </div>
              </div>
            </>
          )}
        </Modal>
      )}

      {modal?.kind === 'mcp' && authEnabled && (
        <Modal title="MCP 连接配置" close={() => setModal(null)}>
          <McpConnection config={mcp} busy={mcpBusy} copy={copy} update={updateMcp} />
        </Modal>
      )}

      {modal?.kind === 'account' && authEnabled && (
        <Modal title="账号与安全" close={() => setModal(null)}>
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
        </Modal>
      )}

      {modal?.kind === 'copy' && (
        <Modal title="复制内容" close={() => setModal(null)}>
          <textarea readOnly rows={4} value={modal.text} autoFocus onFocus={(e) => e.target.select()} />
        </Modal>
      )}

      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
