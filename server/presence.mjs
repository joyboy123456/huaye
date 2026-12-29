import { randomUUID } from 'node:crypto'

const lifetime = 12000

function displayName(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40)
}

// 只在内存里保存显示信息。客户端名和别名均不作为权限凭据。
export function createPresence(emit) {
  const clients = new Map()
  const active = new Map()

  function register(name) {
    const session = randomUUID()
    if (clients.size >= 256) clients.delete(clients.keys().next().value)
    const label = displayName(name)
    clients.set(session, /^codex(?:[-_ ]|$)/i.test(label) ? 'Codex' : label || 'Agent')
    return session
  }

  function recent(id) {
    return [...active.values()].filter((item) => item.id === id && item.until > Date.now())
  }

  function move(session, id, rev, target, alias) {
    if (!target) return
    const name = displayName(alias) || clients.get(session) || 'Agent'
    const identity = JSON.stringify([id, clients.has(session) ? session : null, name])
    const previous = active.get(identity)
    let slot = previous?.event.slot ?? 0
    let label = previous?.event.label ?? name
    if (!previous) {
      const peers = recent(id)
      if (peers.length >= 16 || active.size >= 256) return
      while (peers.some((p) => p.event.slot === slot)) slot++
      let n = 2
      while (peers.some((p) => p.event.label === label)) label = name + ' ' + n++
    }
    // 画布只接收独立的临时标识，绝不广播 MCP 会话 ID。
    const key = previous?.event.key ?? randomUUID()
    const event = { type: 'cursor', key, label, slot, target, rev, ttl: lifetime }
    clearTimeout(previous?.timer)
    const timer = setTimeout(() => active.delete(identity), lifetime).unref()
    active.set(identity, { id, event, timer, until: Date.now() + lifetime })
    emit(id, event)
  }

  function replay(id, send) {
    for (const { event, until } of recent(id)) send({ ...event, ttl: until - Date.now() })
  }

  function clear(id) {
    for (const [identity, item] of active) {
      if (id !== undefined && item.id !== id) continue
      clearTimeout(item.timer)
      active.delete(identity)
    }
  }

  return { register, move, replay, clear }
}
