import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleStop,
  CornerUpLeft,
  Frame,
  Layers,
  Palette,
  Plus,
  Settings2,
  Sparkles,
  SquareRoundCorner,
  Type,
  X,
  Zap,
} from 'lucide-react'
import { tabs, type Tab } from './Sidebar'
import { label, frameOf, type Doc, type Selection } from '../../shared/document'
import { context, localCommand, parseAnswer, type Proposal } from './commands'
import { android, complete, configure, clearModel, type Model, type Message } from './bridge'

export function Settings({ config, done }: { config: Model | null; done: (config: Model | null) => void }) {
  const [url, address] = useState(config?.url || '')
  const [model, name] = useState(config?.model || '')
  const [key, secret] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [keep, retain] = useState(!!config?.hasKey)
  const same = url === config?.url
  async function save(clear = false) {
    wait(true)
    fail('')
    try {
      if (clear) {
        await clearModel()
        done(null)
      } else done(await configure(url, model, key.trim(), same && keep && !key))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <p>
        使用兼容 OpenAI Chat Completions
        的服务。仅在发送消息时提交对话、画框和部分图层文字与样式，不上传图片及批注。
      </p>
      <label>
        接口地址
        <input
          value={url}
          required
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => address(e.target.value)}
          placeholder="https://llm.example.com/v1"
        />
      </label>
      <label>
        模型名称
        <input
          value={model}
          required
          maxLength={180}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => name(e.target.value)}
          placeholder="填写服务提供的模型 ID"
        />
      </label>
      <label>
        API 密钥（可选）
        <input
          value={key}
          type="password"
          autoComplete="new-password"
          maxLength={4096}
          onChange={(e) => secret(e.target.value)}
          placeholder={keep && same ? '已保存 · 留空沿用' : '无需认证可留空'}
        />
      </label>
      {same && keep && !key && (
        <button type="button" onClick={() => retain(false)}>
          改为不使用密钥
        </button>
      )}
      <small>
        {android
          ? '密钥通过 Android Keystore 加密保存在此设备，修改地址需重新输入。'
          : '浏览器预览只在本次打开期间保留配置，模型服务须允许跨域访问。'}
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="line">
        {config && (
          <button type="button" disabled={busy} onClick={() => save(true)}>
            移除模型配置
          </button>
        )}
        <button className="primary" disabled={busy}>
          <Check />
          保存配置
        </button>
      </div>
    </form>
  )
}

type Props = {
  config: Model | null
  doc: Doc
  selection: Selection
  open: boolean
  settings: () => void
  tab: Tab
  onTab: (tab: Tab) => void
  children: import('react').ReactNode
  propose: (p: Proposal) => void
  pending: boolean
  clearSelection: () => void
}

export function Assistant({
  config,
  doc,
  selection,
  open,
  settings,
  tab,
  onTab,
  children,
  propose,
  pending,
  clearSelection,
}: Props) {
  const [value, write] = useState('')
  const [threads, setThreads] = useState<Message[][]>([[]])
  const [current, thread] = useState(0)
  const [tips, toggle] = useState(false)
  const messages = threads[current]
  const update = (log: Message[]) => setThreads((t) => t.map((m, i) => (i === current ? log : m)))
  function startNew() {
    if (!messages.length) return
    setThreads([[], ...threads.slice(0, 19)])
    thread(0)
    write('')
    fail('')
    toggle(false)
  }
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const controller = useRef<AbortController | null>(null)
  const last = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(doc)
  latest.current = doc
  const page = frameOf(doc, selection)
  const node = page?.nodes.find((n) => n.id === selection?.ids[0])
  const target = node ? label(node) : page?.title
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (tips) last.current?.parentElement?.scrollTo(0, 0)
    else last.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, error, busy, open, tab, tips])
  async function send(message = value) {
    const prompt = message.trim()
    if (busy || pending || !prompt) return
    write('')
    fail('')
    toggle(false)
    setBusy(true)
    const req = new AbortController()
    controller.current = req
    const timer = setTimeout(() => req.abort('timeout'), 90000)
    const next: Message[] = [...messages, { role: 'user', content: prompt }]
    update(next)
    try {
      const result = config
        ? parseAnswer(doc, await complete(config, context(doc, selection, messages, prompt), req.signal))
        : localCommand(doc, selection, prompt)
      if (req.signal.aborted) return
      if (latest.current !== doc && result.proposal) throw Error('画布已更新，未应用旧结果，请重新发送')
      update([...next, { role: 'assistant', content: result.reply }])
      if (result.proposal) propose(result.proposal)
    } catch (e) {
      fail(
        req.signal.aborted
          ? req.signal.reason === 'timeout'
            ? '请求超时，请重试'
            : '已停止'
          : (e as Error).message.slice(0, 240),
      )
      write(prompt)
      update(messages)
    } finally {
      clearTimeout(timer)
      setBusy(false)
      controller.current = null
    }
  }
  const suggestions = config
    ? ([
        ['优化当前页面的视觉层次', Sparkles],
        ['把主按钮改成蓝色', Palette],
        ['新增一页并连接交互', Plus],
      ] as const)
    : node
      ? ([
          ['改成蓝色', Palette],
          ['圆角改为 16', SquareRoundCorner],
          ['文字改为立即出发', Type],
        ] as const)
      : ([
          ['把强调色改成蓝色', Palette],
          [page ? '把画框圆角改为 12' : '把按钮圆角改为 24', SquareRoundCorner],
          [page ? '把背景改为 #263041' : '把画框背景改为 #F0F5FF', Frame],
        ] as const)
  return (
    <aside className="assistant" hidden={!open}>
      <section className="dock sidebar">
        <nav className="side-tabs">
          {tabs.map((t) => (
            <button
              key={t}
              className={t === tab ? 'active' : ''}
              aria-pressed={t === tab}
              onClick={() => onTab(t)}
            >
              {t}
            </button>
          ))}
        </nav>
        {tab === '对话' && (
          <div className="threads">
            <select
              aria-label="切换对话"
              value={current}
              disabled={busy || pending}
              onChange={(e) => {
                thread(Number(e.target.value))
                write('')
                fail('')
                toggle(false)
              }}
            >
              {threads.map((m, i) => (
                <option key={i} value={i}>
                  {m[0]?.content.slice(0, 22) || '新对话'}
                </option>
              ))}
            </select>
            <button title="新对话" onClick={startNew} disabled={busy || pending}>
              <Plus />
              新建
            </button>
          </div>
        )}
        {tab !== '对话' && children}
        <div hidden={tab !== '对话'} className="conversation" aria-live="polite">
          {tips && (
            <div className="greet">
              <div className="suggestions">
                {suggestions.map(([text, Icon]) => (
                  <button
                    key={text}
                    disabled={busy || pending}
                    onClick={() => {
                      if (config) {
                        write(text)
                        input.current?.focus()
                      } else void send(text)
                    }}
                  >
                    <Icon />
                    <span>{text}</span>
                    <ArrowUpRight />
                  </button>
                ))}
              </div>
              {!config && (
                <button className="connect" onClick={settings} disabled={pending}>
                  <Settings2 />
                  连接私有模型
                </button>
              )}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={'message ' + (m.role === 'user' ? 'user' : 'reply')}>
              {m.role === 'assistant' && <Sparkles className="accent" size={18} />}
              <span>{m.content}</span>
            </div>
          ))}
          {busy && (
            <div className="message">
              <Sparkles className="accent" size={18} />
              正在处理…
            </div>
          )}
          {error && <div className="error">{error}</div>}
          <div ref={last} />
        </div>
      </section>
      <div hidden={tab !== '对话'} className="compose dock">
        {target && (
          <div className="context">
            <Layers />
            <span>{target}</span>
            <button title="清除选区" disabled={pending} onClick={clearSelection}>
              <X />
            </button>
          </div>
        )}
        <textarea
          ref={input}
          aria-label="输入指令"
          placeholder={
            pending ? '请先确认或取消预览…' : config ? '描述想要的设计…' : '输入本地指令，或连接模型…'
          }
          maxLength={3000}
          value={value}
          disabled={busy || pending}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="line">
          <button className="attach" title="快捷指令" onClick={() => toggle(!tips)}>
            <Plus />
          </button>
          <button className="provider" title="模型设置" onClick={settings} disabled={busy || pending}>
            {config ? <Sparkles /> : <Zap />}
            <span>{config?.model || '本地指令'}</span>
            <ChevronDown />
          </button>
          {busy ? (
            <button title="停止" onClick={() => controller.current?.abort()}>
              <CircleStop />
            </button>
          ) : (
            <button title="发送" className="send" disabled={pending || !value.trim()} onClick={() => send()}>
              <ArrowUp />
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}

export function Review({
  proposal,
  apply,
  discard,
}: {
  proposal: Proposal
  apply: () => void
  discard: () => void
}) {
  return (
    <div className="review float">
      <span>
        <Sparkles />
        预览 · {proposal.summary}
      </span>
      <div className="line">
        <button onClick={discard}>
          <CornerUpLeft />
          取消
        </button>
        <button className="primary" onClick={apply}>
          <Check />
          应用修改
        </button>
      </div>
    </div>
  )
}
