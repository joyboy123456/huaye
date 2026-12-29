import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, Download, PanelLeft, PanelRight, Play, Redo2, Undo2, X, Sun, Moon } from 'lucide-react'
import { check, newLayer, uid, frameOf, selectionOf, type Doc, type Selection } from '../../shared/document'
import { initialSheet, remember, saveSheet, type Sheet } from './library'
import { exportDoc, readModel, type Model } from './bridge'
import { Stage, type Controls } from './Stage'
import { Assistant, Settings, Review } from './Assistant'
import type { Proposal } from './commands'
import { Insert, Library, Modal, Preview, Rename, Notes } from './Panels'

import { Sidebar, type Tab, type LibraryItem } from './Sidebar'
import { Inspector } from './Inspector'
import { decode } from '../images'
const initialSelection = (doc: Doc): Selection =>
  doc.frames.length === 1 ? { kind: 'frames', ids: [doc.frames[0].id] } : null
type Dialog = 'files' | 'insert' | 'model' | 'rename' | 'notes' | null
const narrow = () => window.innerWidth < 940

function App({ first, initialModel }: { first: Sheet; initialModel: Model | null }) {
  const [sheet, setSheet] = useState(first)
  const { doc } = sheet
  const [selection, select] = useState<Selection>(() => initialSelection(first.doc))
  const [tab, onTab] = useState<Tab>('对话')
  const [inspecting, inspect] = useState(false)
  const [light, theme] = useState(() => localStorage.getItem('tablet-theme') === 'light')
  const image = useRef<HTMLInputElement>(null)
  const selected = frameOf(doc, selection)
  const [proposal, review] = useState<Proposal>()
  const [config, configure] = useState(initialModel)
  const [chat, showChat] = useState(!narrow())
  const [modal, show] = useState<Dialog>(null)
  const [trail, go] = useState<string[]>([])
  const [saving, busy] = useState(false)
  const [issue, problem] = useState('')
  const [note, notify] = useState('')
  const controls = useRef<Controls>(null)
  const focus = useRef<string | undefined>(undefined)
  const past = useRef<Doc[]>([]),
    future = useRef<Doc[]>([])
  const disabled = saving || !!issue || !!proposal
  const shown = proposal?.doc || doc
  const close = () => show(null)
  const alert = (e: unknown) => {
    const err = e as { issues?: { path: string[]; message: string }[]; message: string }
    notify(
      err.issues ? '请检查 ' + err.issues[0].path.join('.') + ' · ' + err.issues[0].message : err.message,
    )
  }
  async function persist(next: Sheet, writeAssets = true) {
    busy(true)
    try {
      await saveSheet(next, writeAssets)
      problem('')
    } catch (e) {
      problem((e as Error).message)
    } finally {
      busy(false)
    }
  }
  function commit(next: Doc, s?: Selection, history = true) {
    if (saving || issue) return
    if (history) {
      past.current.push(doc)
      if (past.current.length > 30) past.current.shift()
      future.current = []
    }
    const keys = Object.keys(next.assets)
    const reuse =
      keys.length === Object.keys(doc.assets).length && keys.every((id) => next.assets[id] === doc.assets[id])
    const updated = {
      ...sheet,
      doc: reuse ? { ...next, assets: doc.assets } : next,
      version: sheet.version + 1,
      cloud: sheet.cloud && { ...sheet.cloud, dirty: true },
    }
    setSheet(updated)
    select(selectionOf(next, s === undefined ? selection : s))
    void persist(updated, !reuse)
  }
  function edit(fn: (d: Doc) => void, s?: Selection) {
    if (disabled) return
    try {
      const draft = { ...structuredClone({ ...doc, assets: {} }), assets: { ...doc.assets } }
      fn(draft)
      const next = check(draft)
      if (s) focus.current = frameOf(next, s)?.id
      commit(next, s)
      close()
    } catch (e) {
      alert(e)
    }
  }

  function showTab(tab: Tab) {
    onTab(tab)
    showChat(true)
    if (narrow()) inspect(false)
  }
  function showInspector() {
    if (!selected && doc.frames.length) select({ kind: 'frames', ids: [doc.entry || doc.frames[0].id] })
    inspect(true)
    if (narrow()) showChat(false)
  }
  function add(item: LibraryItem, asset?: Awaited<ReturnType<typeof decode>>) {
    const frame = selected || doc.frames.find((f) => f.id === doc.entry) || doc.frames[0]
    if (!frame) {
      show('insert')
      return
    }
    const node = newLayer(item.type, 0, 0, { ...item })
    if (asset) {
      node.asset = uid('a')
      node.width = Math.max(
        1,
        Math.min(frame.width * 0.8, asset.width, (frame.height * 0.8 * asset.width) / asset.height),
      )
      node.height = Math.max(1, (node.width * asset.height) / asset.width)
    }
    node.x = Math.round((frame.width - node.width) / 2)
    node.y = Math.round((frame.height - node.height) / 2)
    if (node.type === 'text') {
      node.text = '新文字'
      if (frame.fill && /^#[0-6]/.test(frame.fill)) node.color = '#FFFFFF'
    }
    edit(
      (d) => {
        if (asset) d.assets[node.asset!] = asset.src
        d.frames.find((f) => f.id === frame.id)!.nodes.push(node)
      },
      { kind: 'dom', frameId: frame.id, ids: [node.id] },
    )
    if (narrow()) showChat(false)
    inspect(node.type === 'text')
  }
  function upload() {
    if (!doc.frames.length) show('insert')
    else image.current?.click()
  }
  function undo(redo = false) {
    if (disabled) return
    const before = (redo ? future : past).current.pop()
    if (!before) return
    ;(redo ? past : future).current.push(doc)
    if (before.frames.length !== doc.frames.length) focus.current = ''
    commit(before, null, false)
  }
  function decide(accept: boolean) {
    if (!proposal) return
    if (accept) {
      commit(proposal.doc)
      notify('修改已应用，可撤销')
    } else focus.current = ''
    review(undefined)
  }
  useLayoutEffect(() => {
    if (focus.current === undefined) return
    controls.current?.focus(focus.current)
    focus.current = undefined
  }, [shown, proposal])
  useEffect(() => {
    remember(sheet)
  }, [sheet.key])
  useEffect(() => {
    window.Huaye?.request(0, 'appearance', String(light))
  }, [light])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => notify(''), 3500)
    return () => clearTimeout(t)
  }, [note])
  useEffect(() => {
    const back = () => {
      if (modal) document.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (trail.length) go(trail.slice(0, -1))
      else if (proposal) decide(false)
      else if (chat && narrow()) showChat(false)
      else if (inspecting) inspect(false)
      else if (selection) select(null)
      else return saving || !!issue
      return true
    }
    window.huayeBack = back
    const key = (e: KeyboardEvent) => {
      if (modal || (e.target as Element).closest('input,textarea,select')) return
      if (e.key === 'Escape') back()
      if (trail.length) return
      if (e.key === '0') controls.current?.focus()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const toast = note && (
    <div role="status" className="toast" onClick={() => notify('')}>
      {note}
    </div>
  )
  return (
    <main className={light ? 'light' : 'dark'}>
      <header className="top">
        <div className="line identity dock">
          <button className="side-toggle" title="AI 助手" aria-pressed={chat} onClick={() => showChat(!chat)}>
            <PanelLeft />
          </button>
          <button className="file-menu" title="画布文件" disabled={disabled} onClick={() => show('files')}>
            <img src="LOGO_DATA" alt="画页" />
            <b>{doc.title}</b>
            <ChevronDown />
          </button>
          <small className="saved">
            — {saving ? '保存中…' : issue ? '保存失败' : sheet.cloud?.dirty ? '待上传' : '已自动保存'}
          </small>
        </div>
        <div className="line tools dock">
          <button title="撤销" disabled={disabled || !past.current.length} onClick={() => undo()}>
            <Undo2 />
          </button>
          <button title="重做" disabled={disabled || !future.current.length} onClick={() => undo(true)}>
            <Redo2 />
          </button>
          <i />
          <button
            title="导出画稿"
            className="download"
            disabled={!!proposal}
            onClick={() => exportDoc(doc).catch(alert)}
          >
            <Download />
          </button>
          <button
            title="交互预览"
            disabled={!shown.frames.length}
            onClick={() => go([frameOf(shown, selection)?.id || shown.entry || shown.frames[0].id])}
          >
            <Play />
          </button>
          <button
            title="切换外观"
            onClick={() => {
              localStorage.setItem('tablet-theme', light ? 'dark' : 'light')
              theme(!light)
            }}
          >
            {light ? <Moon /> : <Sun />}
          </button>
          <button
            title="属性面板"
            disabled={!doc.frames.length || disabled}
            aria-pressed={inspecting && !!selected}
            onClick={() => (inspecting && selected ? inspect(false) : showInspector())}
          >
            <PanelRight />
          </button>
        </div>
      </header>
      <input
        type="file"
        hidden
        ref={image}
        accept="image/jpeg,image/png,image/webp"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          try {
            add({ type: 'image' }, await decode(file))
          } catch (e) {
            alert(e)
          }
        }}
      />
      <div className="work">
        <div className="workspace">
          <Stage
            key={sheet.key}
            doc={shown}
            controls={controls}
            selection={proposal ? null : selection}
            select={select}
            frozen={disabled}
            update={(id, values) =>
              edit((d) => {
                for (const f of d.frames) {
                  const item = id === f.id ? f : f.nodes.find((n) => n.id === id)
                  if (item) {
                    Object.assign(item, values)
                    return
                  }
                }
              })
            }
            add={(type) => add({ type })}
            notes={() => show('notes')}
            upload={upload}
            components={() => showTab('组件')}
            pages={() => showTab('页面')}
            draw={(frame, node) =>
              edit((d) => d.frames.find((f) => f.id === frame)!.nodes.push(node), {
                kind: 'dom',
                frameId: frame,
                ids: [node.id],
              })
            }
            inspecting={inspecting && !!selected && !proposal}
            edit={showInspector}
            insert={() => show('insert')}
            preview={(id) => go([id])}
          />
          {proposal && (
            <Review proposal={proposal} apply={() => decide(true)} discard={() => decide(false)} />
          )}
          {issue && (
            <div className="review float">
              {issue}
              <button onClick={() => persist(sheet)}>重试保存</button>
              <button onClick={() => exportDoc(doc).catch(alert)}>导出副本</button>
            </div>
          )}
        </div>
        {inspecting && selected && !proposal && (
          <Inspector
            key={selection?.ids[0]}
            doc={doc}
            selection={selection}
            edit={edit}
            disabled={disabled}
            close={() => inspect(false)}
          />
        )}
        {chat && <button className="scrim" title="返回画布" onClick={() => showChat(false)} />}
        <Assistant
          key={JSON.stringify([sheet.key, config])}
          config={config}
          open={chat}
          tab={tab}
          onTab={onTab}
          doc={doc}
          selection={selection}
          pending={disabled}
          settings={() => show('model')}
          clearSelection={() => select(null)}
          propose={(p) => {
            focus.current = p.doc.frames.length !== doc.frames.length ? p.target : undefined
            review(p)
            if (narrow()) showChat(false)
          }}
        >
          <Sidebar
            doc={doc}
            selection={selection}
            tab={tab}
            disabled={disabled}
            upload={upload}
            add={add}
            insert={() => show('insert')}
            edit={edit}
            preview={(id) => go([id])}
            inspect={showInspector}
            choose={(s, zoom) => {
              select(s)
              if (zoom) controls.current?.focus(frameOf(doc, s)?.id)
              if (narrow()) showChat(false)
            }}
          />
        </Assistant>
      </div>
      {modal === 'files' && (
        <Library
          sheet={sheet}
          close={close}
          rename={() => show('rename')}
          open={async (next, fresh) => {
            if (fresh) await saveSheet(next)
            past.current = []
            future.current = []
            setSheet(next)
            select(initialSelection(next.doc))
            close()
            inspect(false)
            onTab('对话')
            if (narrow()) showChat(false)
          }}
          uploaded={async (rev) => {
            const next = { ...sheet, version: sheet.version + 1, cloud: { base: rev, dirty: false } }
            setSheet(next)
            await persist(next)
            notify('已上传至画页 · V' + rev)
            close()
          }}
        />
      )}
      {modal && modal !== 'files' && (
        <Modal
          title={{ insert: '添加画框', model: '模型设置', rename: '重命名', notes: '批注' }[modal]}
          close={close}
        >
          {modal === 'model' ? (
            <Settings
              config={config}
              done={(value) => {
                configure(value)
                close()
                notify(value ? '已保存模型配置' : '已切换至本地指令')
              }}
            />
          ) : modal === 'insert' ? (
            <Insert doc={doc} edit={edit} />
          ) : modal === 'notes' ? (
            <Notes doc={doc} selection={selection} edit={edit} />
          ) : (
            <Rename doc={doc} edit={edit} />
          )}
          {toast}
        </Modal>
      )}
      {trail.length > 0 && <Preview doc={shown} trail={trail} go={go} exit={() => go([])} />}
      {!modal && toast}
    </main>
  )
}

const root = createRoot(document.getElementById('app')!)
Promise.all([initialSheet(), readModel().catch(() => null)])
  .then(([first, config]) => root.render(<App first={first} initialModel={config} />))
  .catch(() =>
    root.render(
      <div className="blank">
        <X />
        <h2>无法打开本地画库</h2>
        <p>请检查存储空间和系统 WebView 版本</p>
        <button className="primary" onClick={() => location.reload()}>
          重试
        </button>
      </div>,
    ),
  )
