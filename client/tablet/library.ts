import { check, uid, type Doc } from '../../shared/document'
import { sample } from '../../shared/sample'
import { coffee } from './coffee'

export type Sheet = {
  key: string
  doc: Doc
  version: number
  cloud?: { base: number; dirty: boolean }
}
export type Summary = Omit<Sheet, 'doc'> & { title: string; count: number; updated: number }
export type RemoteBoard = { id: string; title: string; rev: number; frameCount: number }
const recent = 'tablet-recent'

let connection: Promise<IDBDatabase> | undefined
function open() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('huaye-tablet', 1)
    req.onupgradeneeded = () => {
      for (const name of ['sheets', 'index']) req.result.createObjectStore(name, { keyPath: 'key' })
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  }))
}

export function createSheet(data: unknown, base?: number): Sheet {
  const doc = check(data)
  if (base === undefined) doc.id = uid('d')
  return { key: uid('s'), doc, version: 1, cloud: base === undefined ? undefined : { base, dirty: false } }
}

export async function saveSheet(sheet: Sheet, writeAssets = true) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const { doc, ...meta } = sheet
    const tx = db.transaction(['sheets', 'index'], 'readwrite')
    const index = tx.objectStore('index')
    const prev = index.get(sheet.key)
    let conflict = false
    prev.onsuccess = () => {
      if ((prev.result?.version || 0) !== sheet.version - 1) {
        conflict = true
        tx.abort()
        return
      }
      // 图片与画稿同事务保存。移动控件或改文字时不重复拷贝整份图片。
      const sheets = tx.objectStore('sheets')
      if (writeAssets || !prev.result?.splitAssets)
        sheets.put({ key: 'images:' + sheet.key, assets: doc.assets })
      sheets.put({ ...sheet, doc: { ...doc, assets: {} } })
      index.put({
        ...meta,
        title: doc.title,
        count: doc.frames.length,
        updated: Date.now(),
        splitAssets: true,
      })
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () =>
      reject(Error(conflict ? '其他窗口已修改画稿，请导出副本' : '本机保存失败，请导出备份并检查可用空间'))
  })
}

export async function listSheets(): Promise<Summary[]> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const req = db.transaction('index').objectStore('index').getAll()
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.updated - a.updated))
    req.onerror = () => reject(req.error)
  })
}

export async function readSheet(key: string): Promise<Sheet> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sheets')
    const sheets = tx.objectStore('sheets')
    const req = sheets.get(key),
      images = sheets.get('images:' + key)
    tx.oncomplete = () => {
      if (!req.result?.doc) return reject(Error('本机没有这份画稿'))
      if (images.result) req.result.doc.assets = images.result.assets
      resolve(req.result)
    }
    tx.onabort = () => reject(tx.error)
  })
}

export function remember(sheet: Sheet) {
  try {
    localStorage.setItem(recent, sheet.key)
  } catch {
    /* 文档仍保存在 IndexedDB */
  }
}

export async function initialSheet() {
  const list = await listSheets()
  if (list.length) {
    let key: string | null = null
    try {
      key = localStorage.getItem(recent)
    } catch {}
    return readSheet(list.find((s) => s.key === key)?.key || list[0].key)
  }
  await saveSheet(createSheet(sample()))
  const sheet = createSheet(coffee())
  await saveSheet(sheet)
  return sheet
}
