import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash } from 'node:crypto'
import { check, discard, selectionOf, newLayer } from '../shared/document.ts'
import { sample } from '../shared/sample.ts'

export class CanvasError extends Error {}
export function ensure(value, msg) {
  if (!value) throw new CanvasError(msg)
}
const identity = ({ id, title, rev, updated, author, digest, approved }) => ({
  id,
  title,
  rev,
  updated,
  author,
  digest,
  approved: !!approved,
})
const publicRow = (row) => ({ ...identity(row), doc: JSON.parse(row.data) })
const phrase = (row, token) =>
  '确认《' + row.title + '》V' + row.rev + '，按此稿实现 [' + row.id + '] #' + token
export function database(filename, { seed = true } = {}) {
  const db = new DatabaseSync(filename)
  db.exec(`PRAGMA busy_timeout=4000;
 PRAGMA temp_store=MEMORY;
 CREATE TABLE IF NOT EXISTS sheets(
   id TEXT NOT NULL,rev INTEGER NOT NULL,title TEXT NOT NULL,
   author TEXT NOT NULL, updated TEXT NOT NULL,digest TEXT NOT NULL,
   data TEXT NOT NULL,approved TEXT, receipt TEXT, PRIMARY KEY(id,rev)
 );
 CREATE TABLE IF NOT EXISTS shares(
   token TEXT PRIMARY KEY,
   board_id TEXT NOT NULL UNIQUE,
   rev INTEGER,
   enabled INTEGER NOT NULL DEFAULT 1,
   created TEXT NOT NULL,
   updated TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS categories(
   id TEXT PRIMARY KEY,
   name TEXT NOT NULL UNIQUE,
   color TEXT NOT NULL DEFAULT '#5057E7',
   sort_order INTEGER NOT NULL DEFAULT 0,
   created TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS board_meta(
   board_id TEXT PRIMARY KEY,
   category_id TEXT,
   last_opened TEXT
 );`)
  const atomic = (op) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = op()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const head = (id) => db.prepare('SELECT * FROM sheets WHERE id=? ORDER BY rev DESC LIMIT 1').get(id)
  const isLatest = (id, rev) => db.prepare('SELECT MAX(rev) AS rev FROM sheets WHERE id=?').get(id).rev === rev
  const read = (id, rev) => {
    const row =
      rev === undefined ? head(id) : db.prepare('SELECT * FROM sheets WHERE id=? AND rev=?').get(id, rev)
    ensure(row, '找不到画布或版本，请先列出已有画布')
    return publicRow(row)
  }
  function current(id, base) {
    const row = head(id)
    ensure(row && row.rev === base, '画布已有新版本，请先读取最新稿。不要覆盖手动修改。')
    return row
  }
  function list() {
    const rows = db
      .prepare(
        `SELECT a.id,a.rev,a.title,a.updated,a.author,a.digest,a.approved,
                json_array_length(a.data,'$.frames') AS frame_count,
                substr(json_extract(a.data,'$.brief'),1,140) AS brief,
                m.category_id,m.last_opened,s.enabled AS share_enabled
         FROM sheets a
         LEFT JOIN board_meta m ON m.board_id=a.id
         LEFT JOIN shares s ON s.board_id=a.id
         WHERE a.rev=(SELECT max(rev) FROM sheets b WHERE a.id=b.id)
         ORDER BY a.updated DESC`,
      )
      .all()
    return rows.map((row) => ({
        ...identity(row),
        categoryId: row.category_id ?? null,
        lastOpened: row.last_opened ?? null,
        frameCount: row.frame_count ?? 0,
        brief: row.brief ?? '',
        shared: !!row.share_enabled,
    }))
  }
  function thumb(id) {
    const row = head(id)
    ensure(row, '找不到画布')
    const doc = JSON.parse(row.data)
    const frame = doc.frames.find((f) => f.id === doc.entry) || doc.frames[0] || null
    const assets = {}
    if (frame && doc.assets) {
      for (const n of frame.nodes || []) {
        if (n.asset && Object.hasOwn(doc.assets, n.asset)) assets[n.asset] = doc.assets[n.asset]
      }
    }
    return { id: row.id, rev: row.rev, frame, assets }
  }
  function listCategories() {
    const cats = db
      .prepare('SELECT id,name,color,sort_order,created FROM categories ORDER BY sort_order ASC, created ASC')
      .all()
    const counts = new Map(
      db
        .prepare(
          `SELECT m.category_id, COUNT(DISTINCT s.id) AS cnt
           FROM sheets s
           JOIN board_meta m ON m.board_id=s.id
           WHERE m.category_id IS NOT NULL
           GROUP BY m.category_id`,
        )
        .all()
        .map((r) => [r.category_id, Number(r.cnt)]),
    )
    return cats.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      sortOrder: c.sort_order,
      created: c.created,
      count: counts.get(c.id) || 0,
    }))
  }
  function createCategory(name, color = '#5057E7') {
    const clean = String(name || '').trim()
    ensure(clean.length >= 1 && clean.length <= 32, '分类名称需为 1-32 个字')
    ensure(/^#[\da-fA-F]{6}$/.test(color), '颜色格式不正确')
    return atomic(() => {
      ensure(!db.prepare('SELECT 1 FROM categories WHERE name=?').get(clean), '分类名称已存在')
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM categories').get().m
      const id = 'cat_' + randomBytes(6).toString('hex')
      const now = new Date().toISOString()
      db.prepare('INSERT INTO categories(id,name,color,sort_order,created) VALUES(?,?,?,?,?)').run(
        id,
        clean,
        color,
        maxOrder + 1,
        now,
      )
      return { id, name: clean, color, sortOrder: maxOrder + 1, created: now, count: 0 }
    })
  }
  function updateCategory(id, { name, color }) {
    return atomic(() => {
      const existing = db.prepare('SELECT * FROM categories WHERE id=?').get(id)
      ensure(existing, '分类不存在')
      const nextName = name !== undefined ? String(name).trim() : existing.name
      const nextColor = color !== undefined ? String(color) : existing.color
      ensure(nextName.length >= 1 && nextName.length <= 32, '分类名称需为 1-32 个字')
      ensure(/^#[\da-fA-F]{6}$/.test(nextColor), '颜色格式不正确')
      if (nextName !== existing.name) {
        ensure(!db.prepare('SELECT 1 FROM categories WHERE name=? AND id!=?').get(nextName, id), '分类名称已存在')
      }
      db.prepare('UPDATE categories SET name=?,color=? WHERE id=?').run(nextName, nextColor, id)
      return { id, name: nextName, color: nextColor, sortOrder: existing.sort_order, created: existing.created }
    })
  }
  function deleteCategory(id) {
    return atomic(() => {
      const existing = db.prepare('SELECT 1 FROM categories WHERE id=?').get(id)
      ensure(existing, '分类不存在')
      db.prepare('UPDATE board_meta SET category_id=NULL WHERE category_id=?').run(id)
      db.prepare('DELETE FROM categories WHERE id=?').run(id)
      return { ok: true, id }
    })
  }
  function setBoardCategory(boardId, categoryId) {
    return atomic(() => {
      ensure(head(boardId), '找不到画布')
      if (categoryId !== null) {
        ensure(db.prepare('SELECT 1 FROM categories WHERE id=?').get(categoryId), '分类不存在')
      }
      db.prepare(
        `INSERT INTO board_meta(board_id,category_id) VALUES(?,?)
         ON CONFLICT(board_id) DO UPDATE SET category_id=excluded.category_id`,
      ).run(boardId, categoryId)
      return { id: boardId, categoryId }
    })
  }
  function touchBoard(boardId) {
    try {
      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO board_meta(board_id,last_opened) VALUES(?,?)
         ON CONFLICT(board_id) DO UPDATE SET last_opened=excluded.last_opened`,
      ).run(boardId, now)
    } catch {}
  }
  function renameBoard(boardId, title) {
    const latest = read(boardId)
    const nextTitle = String(title || '').trim()
    ensure(nextTitle.length >= 1 && nextTitle.length <= 70, '画布名称需为 1-70 个字')
    const doc = { ...latest.doc, title: nextTitle }
    return save(doc, latest.rev, '画布')
  }
  function duplicateBoard(boardId) {
    const latest = read(boardId)
    const meta = db.prepare('SELECT category_id FROM board_meta WHERE board_id=?').get(boardId)
    const newId = 'd' + randomBytes(6).toString('hex')
    const nextTitle = latest.doc.title.slice(0, 62) + ' 副本'
    const doc = { ...latest.doc, id: newId, title: nextTitle }
    const info = save(doc, 0, '画布')
    if (meta?.category_id) setBoardCategory(newId, meta.category_id)
    return { ...info, categoryId: meta?.category_id ?? null }
  }
  function deleteBoard(boardId) {
    return atomic(() => {
      ensure(head(boardId), '找不到画布')
      db.prepare('DELETE FROM shares WHERE board_id=?').run(boardId)
      db.prepare('DELETE FROM board_meta WHERE board_id=?').run(boardId)
      db.prepare('DELETE FROM sheets WHERE id=?').run(boardId)
      return { ok: true, id: boardId }
    })
  }
  function history(id) {
    return db
      .prepare(
        'SELECT id,rev,title,updated,author,digest,approved FROM sheets WHERE id=? ORDER BY rev DESC LIMIT 120',
      )
      .all(id)
      .map(identity)
  }
  function save(raw, base, author) {
    const doc = check(raw),
      data = JSON.stringify(doc)
    ensure(Buffer.byteLength(data) < 10000000, '单份画布过大，请压缩图片')
    return atomic(() => {
      const last = head(doc.id)
      ensure((last?.rev ?? 0) === base, '画布版本已更新，请先读取最新稿或另存为副本。')
      if (last && last.data === data) return identity(last)
      const rev = base + 1
      const digest = createHash('sha256').update(data).digest('hex')
      if (last?.receipt) db.prepare('UPDATE sheets SET receipt=NULL WHERE id=? AND rev=?').run(doc.id, base)
      db.prepare('INSERT INTO sheets(id,rev,title,author,updated,digest,data) VALUES(?,?,?,?,?,?,?)').run(
        doc.id,
        rev,
        doc.title,
        author,
        new Date().toISOString(),
        digest,
        data,
      )
      return identity(head(doc.id))
    })
  }
  function issue(id, rev) {
    return atomic(() => {
      const row = current(id, rev)
      ensure(!row.approved, '本版已经确认，可直接按版本读取')
      ensure(JSON.parse(row.data).frames.length, '请先创建画框')
      const key = row.receipt || randomBytes(9).toString('base64url')
      db.prepare('UPDATE sheets SET receipt=? WHERE id=? AND rev=?').run(key, id, rev)
      return phrase(row, key)
    })
  }
  function handoff(id, rev, digest, userReply) {
    return atomic(() => {
      const row = current(id, rev)
      ensure(row.digest === digest, '摘要与目标版本不一致')
      if (!row.approved) {
        ensure(
          row.receipt && userReply === phrase(row, row.receipt),
          '需用户把画布中「导出 → 复制确认语」的完整内容发回对话。未确认前不要实现。',
        )
        db.prepare('UPDATE sheets SET approved=?, receipt=NULL WHERE id=? AND rev=?').run(
          new Date().toISOString(),
          id,
          rev,
        )
      }
      return read(id, rev)
    })
  }
  const shareRow = (row) =>
    row
      ? {
          boardId: row.board_id,
          token: row.token,
          rev: row.rev ?? null,
          enabled: !!row.enabled,
          created: row.created,
          updated: row.updated,
        }
      : null
  function getShare(boardId) {
    ensure(head(boardId), '找不到画布')
    const row = db.prepare('SELECT * FROM shares WHERE board_id=?').get(boardId)
    return shareRow(row) || { boardId, token: null, rev: null, enabled: false, created: null, updated: null }
  }
  function saveShare(boardId, { enabled, rev, rotate = false }) {
    return atomic(() => {
      const latest = head(boardId)
      ensure(latest, '找不到画布')
      if (rev !== null && rev !== undefined) {
        const pinned = db.prepare('SELECT rev FROM sheets WHERE id=? AND rev=?').get(boardId, rev)
        ensure(pinned, '指定版本不存在')
      }
      const existing = db.prepare('SELECT * FROM shares WHERE board_id=?').get(boardId)
      const now = new Date().toISOString()
      const nextRev = rev === undefined ? (existing ? existing.rev : null) : rev
      const nextEnabled = enabled === undefined ? (existing ? existing.enabled : 1) : enabled ? 1 : 0
      if (!existing) {
        if (!nextEnabled && !rotate)
          return { boardId, token: null, rev: null, enabled: false, created: null, updated: null }
        const token = randomBytes(18).toString('base64url')
        db.prepare(
          'INSERT INTO shares(token,board_id,rev,enabled,created,updated) VALUES(?,?,?,?,?,?)',
        ).run(token, boardId, nextRev, nextEnabled, now, now)
      } else {
        const token = rotate ? randomBytes(18).toString('base64url') : existing.token
        db.prepare('UPDATE shares SET token=?,rev=?,enabled=?,updated=? WHERE board_id=?').run(
          token,
          nextRev,
          nextEnabled,
          now,
          boardId,
        )
      }
      return shareRow(db.prepare('SELECT * FROM shares WHERE board_id=?').get(boardId))
    })
  }
  function readShare(token) {
    const share = db.prepare('SELECT * FROM shares WHERE token=? AND enabled=1').get(token)
    ensure(share, '分享链接不存在或已关闭')
    const row =
      share.rev == null
        ? head(share.board_id)
        : db.prepare('SELECT * FROM sheets WHERE id=? AND rev=?').get(share.board_id, share.rev)
    ensure(row, '分享的画布版本不存在')
    const doc = JSON.parse(row.data)
    return {
      token: share.token,
      rev: row.rev,
      updated: row.updated,
      pinned: share.rev != null,
      doc: {
        id: doc.id,
        title: doc.title,
        brief: doc.brief,
        checks: [],
        entry: doc.entry,
        frames: doc.frames,
        assets: doc.assets,
        comments: [],
      },
    }
  }
  if (seed && !list().length) save(sample(), 0, '示例')
  return {
    save,
    list,
    read,
    thumb,
    current,
    isLatest,
    history,
    issue,
    handoff,
    getShare,
    saveShare,
    readShare,
    listCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    setBoardCategory,
    touchBoard,
    renameBoard,
    duplicateBoard,
    deleteBoard,
    close: () => db.close(),
  }
}

export function apply(d, a) {
  const frame = (id) => {
    const f = d.frames.find((f) => f.id === id)
    ensure(f, '画框不存在 ' + id)
    return f
  }
  const locate = (id) => {
    for (const f of d.frames) {
      if (f.id === id) return { target: f, isPage: true }
      const n = f.nodes.find((n) => n.id === id)
      if (n) return { target: n, parent: f }
    }
    throw new CanvasError('找不到图层或画框 ' + id)
  }
  for (const item of a.frames || []) {
    const { nodes = [], x, y, ...other } = item
    d.frames.push({
      x: x ?? (d.frames.length ? Math.max(...d.frames.map((f) => f.x + f.width)) + 72 : 0),
      y: y ?? 0,
      radius: 10,
      fill: '#FFFFFF',
      ...other,
      nodes: nodes.map((n) => newLayer(n.type, n.x, n.y, n)),
    })
    d.entry ??= item.id
  }
  for (const group of a.insert || []) {
    const f = frame(group.frame)
    f.nodes.push(...group.nodes.map((n) => newLayer(n.type, n.x, n.y, n)))
  }
  for (const op of a.patch || []) {
    const { target, isPage } = locate(op.id)
    ensure(!target.locked || op.values.locked === false, '图层已锁定 ' + op.id)
    for (const [key, value] of Object.entries(op.values)) {
      ensure(
        !['id', 'type', 'nodes', '__proto__', 'constructor', 'prototype'].includes(key),
        '不能修改结构字段 ' + key,
      )
      if (value === null) delete target[key]
      else target[key] = value
    }
    if (!isPage && op.index !== undefined) {
      const list = locate(op.id).parent.nodes
      list.splice(list.indexOf(target), 1)
      list.splice(op.index, 0, target)
    }
  }
  if (a.remove?.length) {
    for (const id of a.remove) {
      const { target, isPage } = locate(id)
      ensure(
        !target.locked && (!isPage || !target.nodes.some((n) => n.locked)),
        '将删除锁定的图层，请先征得同意',
      )
    }
    discard(d, new Set(a.remove))
  }
  if (a.spec) Object.assign(d, a.spec)
  for (const id of a.resolveNotes || []) {
    const c = d.comments.find((x) => x.id === id)
    ensure(c, '批注不存在')
    c.done = true
  }
  return d
}
