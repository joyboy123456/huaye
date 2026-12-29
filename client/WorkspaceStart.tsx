import { useState } from 'react'
import { ArrowUpRight, LayoutTemplate, Plus, Sparkles, Upload } from 'lucide-react'

function Curve({ right = false }: { right?: boolean }) {
  const id = right ? 'sea' : 'ink'
  return (
    <svg className={'workspaceCurve' + (right ? ' right' : '')} viewBox="0 0 420 230" aria-hidden="true">
      <defs>
        <linearGradient id={id}>
          <stop stopColor="currentColor" stopOpacity=".05" />
          <stop offset=".6" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".05" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={'url(#' + id + ')'}>
        {Array.from({ length: 19 }, (_, i) => (
          <path
            key={i}
            d={`M-5 ${60 + i * 6} C110 ${310 - i * 9} 157 ${46 + i * 4} 240 ${82 + i * 3} S347 ${239 - i * 5} 420 ${116 + i * 3}`}
            opacity={i === 0 ? 1 : 0.35 - i * 0.014}
            strokeWidth={i === 0 ? 1.6 : 1}
          />
        ))}
      </g>
      <path d="M157 46 323 118" stroke="currentColor" strokeOpacity=".8" />
      <g fill="currentColor">
        <circle cx="157" cy="46" r="3.3" />
        <circle cx="323" cy="118" r="3.3" />
        <rect
          x="235.5"
          y="77.5"
          width="9"
          height="9"
          fill="var(--home-ground)"
          stroke="currentColor"
          strokeWidth="2"
        />
      </g>
      <path
        d="M0 0 6 23 11 13 22 10Z"
        fill="currentColor"
        stroke="white"
        strokeLinejoin="round"
        strokeWidth="1.4"
        transform={right ? 'translate(246 92) rotate(-10)' : 'translate(248 92) rotate(-7)'}
      />
    </svg>
  )
}

export function WorkspaceStart({
  create,
  template,
  upload,
  connect,
  busy,
}: {
  create: (name: string) => void
  template: (name: string) => void
  upload: () => void
  connect?: () => void
  busy: boolean
}) {
  const [name, setName] = useState('')
  return (
    <section className="workspaceStart">
      <Curve />
      <Curve right />
      <h1>今天想设计什么？</h1>
      <form
        className="workspaceCreator"
        onSubmit={(e) => {
          e.preventDefault()
          create(name.trim())
        }}
      >
        <input
          aria-label="新项目名称"
          maxLength={70}
          placeholder="给新项目起个名字…"
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary" type="submit" disabled={busy}>
          <Plus />
          新建画布
        </button>
      </form>
      <div className="workspaceLinks">
        <button onClick={upload} title="导入 JSON 或 .vetd.zip">
          <Upload />
          导入文件
        </button>
        <button onClick={() => template(name.trim())}>
          <LayoutTemplate />
          从模板开始
        </button>
        {connect && (
          <button onClick={connect}>
            <Sparkles />
            MCP 连接
            <ArrowUpRight />
          </button>
        )}
      </div>
    </section>
  )
}
