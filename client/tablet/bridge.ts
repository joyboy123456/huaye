import type { Doc } from '../../shared/document'

declare global {
  interface Window {
    Huaye?: { request: (id: number, method: string, payload: string) => void }
    huayeReply: (id: number, error: string, result: string) => void
    huayeBack?: () => boolean
  }
}

export const android = !!window.Huaye
const pending = new Map<number, (error: string, result: string) => void>()
let serial = 0

window.huayeReply = (id, error, result) => pending.get(id)?.(error, result)

export function native<T>(method: string, payload: unknown = {}, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!window.Huaye) return reject(Error('请在安卓应用中操作'))
    const id = ++serial
    const cancel = () => {
      window.Huaye?.request(id, 'cancel', '{}')
      window.huayeReply(id, '已停止', '')
    }
    pending.set(id, (error, result) => {
      pending.delete(id)
      signal?.removeEventListener('abort', cancel)
      if (error) return reject(Error(error))
      try {
        resolve(JSON.parse(result))
      } catch {
        reject(Error('服务返回格式异常'))
      }
    })
    signal?.addEventListener('abort', cancel)
    try {
      window.Huaye.request(id, method, JSON.stringify(payload))
    } catch {
      window.huayeReply(id, '无法连接系统服务', '')
    }
  })
}

export type Model = { url: string; model: string; hasKey: boolean }
let webKey = ''
let webModel: Model | null = null

export function endpoint(raw: string) {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw Error('请填写完整的 HTTPS 接口地址')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('仅接受不含账号、查询参数和片段的 HTTPS 地址')
  const base = url.href.replace(/\/+$/, '')
  return base.endsWith('/chat/completions') ? base : base + '/chat/completions'
}

export const readModel = () => (android ? native<Model | null>('model') : Promise.resolve(webModel))
export async function clearModel() {
  if (android) await native('clear')
  webModel = null
  webKey = ''
}

export async function configure(url: string, model: string, key: string, keep: boolean) {
  url = endpoint(url)
  model = model.trim()
  if (!model || model.length > 180) throw Error('请填写模型名称')
  if (android) return native<Model>('configure', { url, model, key, keep })
  webKey = keep && webModel?.url === url ? webKey : key
  return (webModel = { url, model, hasKey: !!webKey })
}

export type Message = { role: 'system' | 'user' | 'assistant'; content: string }
type Completion = { choices?: { message?: { content?: string } }[] }

export async function complete(config: Model, messages: Message[], signal: AbortSignal) {
  const body = { messages, model: config.model, stream: false }
  let data: Completion
  if (android) data = await native<Completion>('chat', body, signal)
  else {
    const response = await fetch(config.url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(webKey ? { Authorization: 'Bearer ' + webKey } : {}),
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw Error('模型请求失败 · HTTP ' + response.status)
    data = await response.json()
  }
  const reply = data?.choices?.[0]?.message?.content
  if (!reply || typeof reply !== 'string' || reply.length > 120000)
    throw Error('模型回复为空或超长，试试缩小修改范围')
  return reply.trim()
}

export async function exportDoc(doc: Doc) {
  const name = doc.title.replace(/[\\/:*?"<>|]/g, '_') + '.huaye.json'
  if (android) return native('export', { name, data: JSON.stringify(doc) })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
