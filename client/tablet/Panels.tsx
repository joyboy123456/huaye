import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  FilePlus2,
  FolderOpen,
  Frame as FrameIcon,
  Pencil,
  X,
  Check,
  ArrowLeft,
  RotateCcw,
  Maximize,
  ZoomIn,
} from 'lucide-react'
import { empty, frameOf, label, uid, type Doc, type Selection } from '../../shared/document'
import { InteractivePage } from '../Surface'
import { android, exportDoc, native } from './bridge'
import { listSheets, readSheet, createSheet, type Summary, type Sheet, type RemoteBoard } from './library'
import { nextX } from './commands'
import { coffee } from './coffee'

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <header>
          <h2>{title}</h2>
          <button title="关闭" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

type FileProps = {
  sheet: Sheet
  open: (s: Sheet, fresh: boolean) => Promise<void>
  rename: () => void
  uploaded: (rev: number) => Promise<void>
  close: () => void
}
export function Library({ sheet, open, rename, uploaded, close }: FileProps) {
  const [list, items] = useState<Summary[]>([])
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [cloud, tab] = useState(false)
  const [remote, boards] = useState<RemoteBoard[] | null>(null)
  const [username, user] = useState('')
  const [password, pass] = useState('')
  const [push, confirm] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  async function run(task: () => Promise<unknown>) {
    if (busy) return
    wait(true)
    fail('')
    try {
      await task()
    } catch (e) {
      fail((e as Error).message.slice(0, 220))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void run(async () => items(await listSheets()))
  }, [])
  async function loadCloud(login = false) {
    if (login) {
      await native('login', { username, password })
      pass('')
    }
    boards(await native<RemoteBoard[]>('list'))
  }
  const local = sheet.cloud
  return (
    <Modal
      title="画布文件"
      close={() => {
        if (!busy) close()
      }}
    >
      <fieldset disabled={busy} className="files">
        <div className="file-actions">
          <button onClick={() => run(() => open(createSheet(empty('未命名画布')), true))}>
            <FilePlus2 />
            新建
          </button>
          <button onClick={() => file.current?.click()}>
            <FolderOpen />
            导入
          </button>
          <button
            onClick={() =>
              run(async () => {
                await exportDoc(sheet.doc)
                close()
              })
            }
          >
            <Download />
            导出
          </button>
          <button onClick={rename}>
            <Pencil />
            改名
          </button>
          <input
            hidden
            type="file"
            ref={file}
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f)
                void run(async () => {
                  if (f.size > 24e6) throw Error('文件过大，请选择画页 JSON')
                  await open(createSheet(JSON.parse(await f.text())), true)
                })
            }}
          />
        </div>
        <div className="tabs">
          <button
            className={!cloud ? 'active' : ''}
            onClick={() => {
              tab(false)
              fail('')
            }}
          >
            本机画稿
          </button>
          {android && (
            <button
              className={cloud ? 'active' : ''}
              onClick={() => {
                tab(true)
                void run(async () => {
                  if (await native('signedIn')) await loadCloud()
                })
              }}
            >
              <Cloud />
              画页云端
            </button>
          )}
        </div>
        {!cloud ? (
          <>
            <small>导入 .huaye.json 自动创建本地副本。重要画稿请导出备份。</small>
            {!list.some((s) => s.title === 'silver-coffee') && (
              <button onClick={() => run(() => open(createSheet(coffee()), true))}>打开咖啡仪表盘示例</button>
            )}
            {list.map((s) => (
              <button
                className="file"
                key={s.key}
                onClick={() => run(async () => open(await readSheet(s.key), false))}
              >
                <FrameIcon />
                <span>
                  {s.title}
                  <small>
                    {s.count} 个画框 · {new Date(s.updated).toLocaleString('zh-CN')}
                    {s.cloud ? ' · 云端 V' + s.cloud.base + (s.cloud.dirty ? ' · 本机有修改' : '') : ''}
                  </small>
                </span>
                {s.key === sheet.key && <Check className="accent" />}
              </button>
            ))}
          </>
        ) : remote === null ? (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => loadCloud(true))
            }}
          >
            <p>登录 huaye.xmyin.com 下载完整画稿。登录状态仅保留到应用进程结束，下载的画稿会留在本机。</p>
            <label>
              账号
              <input required value={username} onChange={(e) => user(e.target.value)} autoComplete="off" />
            </label>
            <label>
              密码
              <input
                type="password"
                required
                value={password}
                onChange={(e) => pass(e.target.value)}
                autoComplete="off"
              />
            </label>
            <button className="primary">登录画页</button>
          </form>
        ) : (
          <>
            <div className="line">
              <button onClick={() => run(() => loadCloud())}>刷新列表</button>
              <button
                onClick={() =>
                  run(async () => {
                    await native('logout')
                    boards(null)
                    confirm(false)
                  })
                }
              >
                退出登录
              </button>
            </div>
            {push ? (
              <div className="warning">
                <p>
                  将《{sheet.doc.title}》的全部内容和图片发送至画页云端，
                  {local ? '以 V' + local.base + ' 为基础保存新版本。' : '新建一份画稿。'}
                </p>
                <div className="line">
                  <button onClick={() => confirm(false)}>取消</button>
                  <button
                    className="primary"
                    onClick={() =>
                      run(async () => {
                        const result = await native<{ rev: number }>('save', {
                          base: local?.base ?? 0,
                          doc: sheet.doc,
                        })
                        await uploaded(result.rev)
                      })
                    }
                  >
                    确认上传
                  </button>
                </div>
              </div>
            ) : (
              <button className="primary" disabled={local && !local.dirty} onClick={() => confirm(true)}>
                <CloudUpload />
                {local ? (local.dirty ? '上传本机修改' : '本机暂无修改') : '上传为新画稿'}
              </button>
            )}
            <small>点击下载为独立副本，旧稿保留在本机。版本冲突时请下载新稿核对后再修改。</small>
            {remote.map((s) => (
              <button
                key={s.id}
                className="file"
                onClick={() =>
                  run(async () => {
                    const r = await native<{ doc: Doc; rev: number }>('open', { id: s.id })
                    await open(createSheet(r.doc, r.rev), true)
                  })
                }
              >
                <CloudDownload />
                <span>
                  {s.title}
                  <small>
                    V{s.rev} · {s.frameCount} 个画框
                  </small>
                </span>
              </button>
            ))}
          </>
        )}
      </fieldset>
      {busy && <small>处理中…</small>}
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}

type Change = (fn: (doc: Doc) => void, selection?: Selection) => void
export function Insert({ doc, edit }: { doc: Doc; edit: Change }) {
  function addFrame(width: number, height: number) {
    const f = {
      id: uid('f'),
      title: '画框 ' + (doc.frames.length + 1),
      width,
      height,
      x: nextX(doc),
      y: 0,
      fill: '#FFFFFF',
      radius: 16,
      nodes: [],
    }
    edit(
      (d) => {
        d.frames.push(f)
        d.entry ??= f.id
      },
      { kind: 'frames', ids: [f.id] },
    )
  }
  return (
    <div className="form">
      <div className="file-actions">
        {[
          [390, 844],
          [1280, 800],
          [1440, 960],
        ].map(([w, h], i) => (
          <button key={w} onClick={() => addFrame(w, h)}>
            {['手机', '平板', '桌面'][i]}
            <small>
              {w} × {h}
            </small>
          </button>
        ))}
      </div>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          addFrame(Number(data.get('width')), Number(data.get('height')))
        }}
      >
        <div className="line">
          <label>
            宽度
            <input type="number" name="width" min="100" max="9000" defaultValue={390} required />
          </label>
          <label>
            高度
            <input type="number" name="height" min="80" max="9000" defaultValue={847} required />
          </label>
        </div>
        <button className="primary">添加自定义画框</button>
      </form>
    </div>
  )
}

export function Rename({ doc, edit }: { doc: Doc; edit: Change }) {
  const [value, change] = useState(doc.title)
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        edit((d) => {
          d.title = value
        })
      }}
    >
      <label>
        画布名称
        <input required maxLength={70} value={value} onChange={(e) => change(e.target.value)} />
      </label>
      <button className="primary">保存</button>
    </form>
  )
}

export function Notes({ doc, selection, edit }: { doc: Doc; selection: Selection; edit: Change }) {
  const [note, write] = useState('')
  const frame = frameOf(doc, selection) || doc.frames[0]
  const node = frame?.nodes.find((n) => n.id === selection?.ids[0])
  if (!frame) return <p>请先添加画框</p>
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        edit((d) => {
          d.comments.push({
            id: uid('c'),
            frame: frame.id,
            node: node?.id,
            x: node?.x ?? 0,
            y: node?.y ?? 0,
            text: note.trim(),
            done: false,
          })
        })
      }}
    >
      <label>
        {frame.title} · {node ? label(node) : '画框'}
        <textarea
          value={note}
          onChange={(e) => write(e.target.value)}
          maxLength={900}
          required
          placeholder="写下批注…"
        />
      </label>
      <button className="primary" disabled={!note.trim()}>
        保存批注
      </button>
      {doc.comments
        .filter((c) => c.frame === frame.id)
        .map((c) => (
          <div className="line note" key={c.id}>
            <span>{c.text}</span>
            <button
              type="button"
              onClick={() =>
                edit((d) => {
                  d.comments.find((i) => i.id === c.id)!.done = !c.done
                })
              }
            >
              {c.done ? '重新打开' : '完成'}
            </button>
          </div>
        ))}
    </form>
  )
}

export function Preview({
  doc,
  trail,
  go,
  exit,
}: {
  doc: Doc
  trail: string[]
  go: (ids: string[]) => void
  exit: () => void
}) {
  const f = doc.frames.find((f) => f.id === trail.at(-1)) || doc.frames[0]
  const start = doc.entry || doc.frames[0].id
  const area = useRef<HTMLDivElement>(null)
  const [actual, toggle] = useState(false)
  const [scale, setScale] = useState(1)
  const [run, reset] = useState(0)
  useEffect(() => {
    const el = area.current!
    const ro = new ResizeObserver(() =>
      setScale(Math.min(1, (el.clientWidth - 40) / f.width, (el.clientHeight - 40) / f.height)),
    )
    ro.observe(el)
    el.scrollTo(0, 0)
    return () => ro.disconnect()
  }, [f])
  const k = actual ? 1 : scale
  const navigate = (id: string) => go([...trail, id])
  const back = () => go(trail.length > 1 ? trail.slice(0, -1) : [start])
  return (
    <div className="preview">
      <header>
        <button title="上一页" onClick={back}>
          <ArrowLeft />
        </button>
        <select aria-label="预览页面" value={f.id} onChange={(e) => navigate(e.target.value)}>
          {doc.frames.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <button
          title="从头预览"
          onClick={() => {
            go([start])
            reset(run + 1)
          }}
        >
          <RotateCcw />
        </button>
        <button title="切换原始尺寸" onClick={() => toggle(!actual)}>
          {actual ? <Maximize /> : <ZoomIn />}
          {Math.round(k * 100)}%
        </button>
        <button className="primary" onClick={exit}>
          <X />
          退出预览
        </button>
      </header>
      <div ref={area} className="preview-area">
        <div
          style={{
            width: f.width * k,
            height: f.height * k,
            flexShrink: 0,
            margin: 'auto',
            overflow: 'hidden',
            borderRadius: (f.radius || 0) * k,
            boxShadow: '0 14px 50px #242c4026',
          }}
        >
          <div style={{ transform: 'scale(' + k + ')', transformOrigin: '0 0' }}>
            <InteractivePage key={f.id + run} doc={doc} frame={f} navigate={navigate} back={back} />
          </div>
        </div>
      </div>
    </div>
  )
}
