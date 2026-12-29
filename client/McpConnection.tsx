import { Copy, Download, RefreshCw } from 'lucide-react'
import type { McpConfig } from './workspace'

type Props = {
  config: McpConfig | null
  busy: boolean
  copy: (value: string) => void
  update: (patch: { enabled?: boolean; rotate?: boolean }) => void
}

export function McpConnection({ config, busy, copy, update }: Props) {
  return (
    <section className="mcpConnection">
      <div className="between shareRow">
        <div>
          <b>画页 · Codex 插件</b>
          <p>使用画页账号登录并授权访问个人画库。</p>
        </div>
        <button
          className={config?.enabled ? 'primary' : 'secondary'}
          disabled={busy || !config}
          title="停用连接会撤销已有授权"
          onClick={() => update({ enabled: !config?.enabled })}
        >
          {config?.enabled ? '已开启' : '已停用'}
        </button>
      </div>
      {config?.enabled ? (
        <>
          <div className="row">
            <a href="/download/huaye-desktop.zip" download>
              <Download size={15} /> Windows 安装包
            </a>
            <a href="/download/huaye-codex.zip" download>
              <Download size={15} /> 通用插件包
            </a>
          </div>
          <p>首次安装请解压并按包内说明操作。已安装新版的用户可在 Codex 连接画页，登录后选择「允许连接」。</p>
          <div className="between code">
            <code>{config.bearerUrl}</code>
            <button title="复制 OAuth 连接地址" onClick={() => copy(config.bearerUrl)}>
              <Copy />
            </button>
          </div>
          <details>
            <summary>兼容旧客户端的专属密钥</summary>
            <p>以下链接含访问密钥，请勿公开。重置会使旧链接和 Codex 授权失效。</p>
            <div className="row">
              <button className="secondary" onClick={() => copy(config.url)}>
                复制 MCP 链接
              </button>
              <button
                className="secondary"
                onClick={() => copy(JSON.stringify({ mcpServers: { huaye: { url: config.url } } }, null, 2))}
              >
                复制 JSON 配置
              </button>
              <button
                title="重置密钥，旧链接立即失效"
                disabled={busy}
                onClick={() => update({ enabled: true, rotate: true })}
              >
                <RefreshCw />
              </button>
            </div>
          </details>
        </>
      ) : (
        <p>{busy ? '正在读取连接配置…' : '远程 MCP 已停用。开启后可重新授权。'}</p>
      )}
    </section>
  )
}
