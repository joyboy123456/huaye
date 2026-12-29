import { useCallback, useEffect, useRef, useState } from 'react'
import { check, uid, selectionOf, type Doc, type Selection, type Saved } from '../shared/document'
import { sample } from '../shared/sample'
export const online = document.documentElement.hasAttribute('data-huaye-live')
export const authEnabled = document.documentElement.hasAttribute('data-huaye-auth')
export type ShareConfig = {
  boardId: string
  token: string | null
  rev: number | null
  enabled: boolean
  created: string | null
  updated: string | null
}
export type McpConfig = {
  enabled: boolean
  token: string
  url: string
  bearerUrl: string
  updated: string
}
export async function authRequest(path: string, body?: unknown) {
  const response = await fetch(path, {
    cache: 'no-store',
    ...(body !== undefined
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Huaye': 'canvas' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : {}
  if (!response.ok) throw Object.assign(Error(data.error || '请求失败'), { status: response.status })
  return data
}
export type BoardItem = {
  id: string
  title: string
  rev: number
  approved: boolean
  updated: string
  author?: string
  categoryId?: string | null
  lastOpened?: string | null
  frameCount?: number
  brief?: string
  shared?: boolean
}
export type Category = {
  id: string
  name: string
  color: string
  sortOrder: number
  created: string
  count: number
}
type Item = BoardItem
type EditorState = { current: Saved; undo: Doc[]; redo: Doc[] }
export function friendly(err: unknown): string {
  const e = err as any
  return e?.issues?.length
    ? e.issues[0].path.join('.') + ' · ' + e.issues[0].message
    : (e?.message ?? '操作未完成')
}
export async function request(path: string, body?: unknown) {
  const response = await fetch('/api/' + path, {
    cache: 'no-store',
    ...(body !== undefined
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Huaye': 'canvas' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(Error(data.error || '连接失败'), { status: response.status })
  return data
}
const localKey = (id: string) => 'hy-v2:' + id
export const localGet = (id: string) =>
  JSON.parse(localStorage.getItem(localKey(id)) || 'null') as Saved | null
const localSave = (s: Saved) => {
  const item = {
    id: s.doc.id,
    title: s.doc.title,
    rev: s.rev,
    approved: s.approved,
    updated: s.updated,
    frameCount: s.doc.frames.length,
  }
  const items = localList().filter((i) => i.id !== item.id)
  localStorage.setItem(localKey(item.id), JSON.stringify(s))
  localStorage.setItem('hy-library', JSON.stringify([item, ...items]))
}
const localList = (): Item[] => JSON.parse(localStorage.getItem('hy-library') || '[]')
export const list = async (): Promise<Item[]> => (online ? request('list') : localList())
const saved = (doc: Doc, rev = 1): Saved => ({
  doc,
  rev,
  digest: '',
  approved: false,
  author: '你',
  updated: new Date().toISOString(),
})
export function saveLocalProject(doc: Doc) {
  if (localGet(doc.id)) throw Error('该标识已存在')
  localSave(saved(check(doc)))
}
export async function getCurrent(): Promise<Saved> {
  const id = new URLSearchParams(location.search).get('id')
  if (online) {
    const key = id || (await list())[0]?.id
    return request('open?id=' + encodeURIComponent(key || 'weekend'))
  }
  try {
    const d = localGet(location.hash.slice(1) || localList()[0]?.id || 'weekend')
    if (d) return { ...d, doc: check(d.doc) }
  } catch {}
  const s = saved(sample())
  try {
    localSave(s)
  } catch {}
  return s
}

export function useDocument(first: Saved, notify: (s: string) => void) {
  const stack = useRef<EditorState>({ current: first, undo: [], redo: [] })
  const [state, set] = useState(first)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [focus, setFocus] = useState<string | undefined>()
  const [selection, select] = useState<Selection>(null)
  const connection = useRef({ busy: false, dirty: false, failed: false })
  const sync = connection.current
  const flush = useCallback(async () => {
    if (sync.busy || sync.failed || !sync.dirty) return
    sync.busy = true
    setBusy(true)
    try {
      while (sync.dirty) {
        const { doc, rev } = stack.current.current
        sync.dirty = false
        let s: Saved
        if (online) {
          const { doc: _, ...info } = await request('save', { base: rev, doc })
          s = { doc, ...info }
        } else {
          const last = localGet(doc.id)
          if (last && last.rev !== rev) throw Error('另一个窗口已更新原稿')
          s = saved(doc, rev + 1)
          localSave(s)
        }
        if (stack.current.current.doc !== doc) {
          stack.current.current = { ...stack.current.current, rev: s.rev }
          sync.dirty = true
        } else {
          stack.current.current = s
          set(s)
        }
      }
    } catch (e) {
      sync.failed = true
      sync.dirty = true
      setProblem(friendly(e))
    } finally {
      sync.busy = false
      setBusy(false)
    }
  }, [sync])
  const commit = useCallback(
    (next: Doc) => {
      const curr = stack.current
      curr.current = { ...curr.current, doc: next, approved: false, digest: '' }
      set(curr.current)
      select((s) => selectionOf(next, s))
      sync.dirty = true
      void flush()
    },
    [flush, sync],
  )
  const edit = useCallback(
    (fn: (draft: Doc) => void) => {
      const cur = stack.current,
        original = cur.current.doc
      try {
        const d = structuredClone(original)
        fn(d)
        const result = check(d)
        if (JSON.stringify(result) === JSON.stringify(original)) return
        cur.undo.push(original)
        if (cur.undo.length > 60) cur.undo.shift()
        cur.redo = []
        commit(result)
        return true
      } catch (e) {
        notify(friendly(e))
      }
    },
    [commit, notify],
  )
  function undo(redo = false) {
    const cur = stack.current,
      doc = (redo ? cur.redo : cur.undo).pop()
    if (!doc) return
    ;(redo ? cur.undo : cur.redo).push(cur.current.doc)
    select(null)
    commit(doc)
  }
  async function newDoc(d: Doc) {
    try {
      if (sync.busy) throw Error('正在保存，请稍后再试')
      if (online) await request('save', { base: 0, doc: check(d) })
      else saveLocalProject(d)
      sync.failed = false
      sync.dirty = false
      go(d.id)
    } catch (e) {
      notify(friendly(e))
    }
  }
  function go(id: string) {
    if (sync.dirty || sync.busy) {
      notify('当前稿还没保存，请先保存或导出')
      return
    }
    if (online) location.assign('/?id=' + encodeURIComponent(id))
    else {
      location.hash = id
      location.reload()
    }
  }
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (sync.dirty || sync.busy) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [])
  useEffect(() => {
    if (!online) return
    const id = first.doc.id
    history.replaceState(null, '', '/?id=' + encodeURIComponent(id))
    const source = new EventSource('/api/events?id=' + encodeURIComponent(id))
    let mounted = true
    let latestLoad = 0
    const load = async (e: MessageEvent) => {
      const event = JSON.parse(e.data)
      if (event.type === 'cursor') {
        window.dispatchEvent(new CustomEvent('huaye-cursor', { detail: event }))
        return
      }
      if (event.type === 'focus') {
        if (!sync.failed) {
          setFocus(event.frame)
          select(event.selection)
        }
        return
      }
      if (event.type === 'render') {
        window.dispatchEvent(new CustomEvent('huaye-render', { detail: event }))
        return
      }
      const cur = stack.current
      if (event.rev === cur.current.rev && event.approved === cur.current.approved) return
      if (sync.busy || sync.failed) return
      // 连续收到多个 Agent 的更新时，只采用最后一次请求，避免较早的响应挡住新版。
      const loadId = ++latestLoad
      try {
        const old = cur.current
        const s: Saved = await request('open?id=' + encodeURIComponent(id))
        if (
          !mounted ||
          loadId !== latestLoad ||
          sync.busy ||
          sync.failed ||
          cur.current !== old ||
          s.rev < old.rev
        )
          return
        if (old.rev !== s.rev) {
          cur.undo.push(old.doc)
          cur.redo = []
          select((previous) => selectionOf(s.doc, previous))
          if (old.doc.frames.length !== s.doc.frames.length) setFocus('*')
        }
        cur.current = s
        set(s)
        notify(s.approved ? '这一版已在对话中确认' : s.author + ' 更新了画布 · V' + s.rev)
      } catch (e) {
        notify(friendly(e))
      }
    }
    source.onmessage = load
    source.onerror = () => notify('连接中断，正在重连。未保存的修改可先导出。')
    return () => {
      mounted = false
      source.close()
    }
  }, [first.doc.id, notify])
  useEffect(() => {
    if (!online || busy || problem) return
    const t = setTimeout(
      () => request('selection', { id: state.doc.id, rev: state.rev, selection }).catch(() => {}),
      100,
    )
    return () => clearTimeout(t)
  }, [state, selection, busy, problem])
  return {
    state,
    selection,
    select,
    edit,
    undo,
    busy,
    problem,
    focus,
    setFocus,
    newDoc,
    go,
    canUndo: !!stack.current.undo.length,
    canRedo: !!stack.current.redo.length,
    saveCopy: () =>
      newDoc({
        ...stack.current.current.doc,
        id: uid('d'),
        title: state.doc.title.slice(0, 58) + ' · 本地副本',
      }),
    retry: () => {
      sync.failed = false
      setProblem('')
      void flush()
    },
  }
}
