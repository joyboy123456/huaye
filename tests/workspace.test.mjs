import test from 'node:test'
import assert from 'node:assert/strict'
import { environment } from './env.mjs'

test('workspace categories, thumbnails, rename, duplicate and delete work cleanly', async (t) => {
  const app = await environment()
  t.after(app.close)

  // Initial list has seeded weekend board with frameCount & thumb
  const initialList = await (await fetch(app.base + '/api/list')).json()
  assert.equal(initialList.length, 1)
  assert.equal(initialList[0].id, 'weekend')
  assert(initialList[0].frameCount >= 2)
  assert.equal(initialList[0].categoryId, null)

  const thumb = await (await fetch(app.base + '/api/thumb?id=weekend&rev=' + initialList[0].rev)).json()
  assert.equal(thumb.id, 'weekend')
  assert(thumb.frame && thumb.frame.nodes.length > 0)

  // Create category & assign board
  const cat = await (await app.post('category-create', { name: '移动端原型', color: '#0EA5E9' })).json()
  assert.match(cat.id, /^cat_[a-f0-9]{12}$/)
  assert.equal(cat.name, '移动端原型')

  assert.equal((await app.post('board-category', { id: 'weekend', categoryId: cat.id })).status, 200)
  const cats = await (await fetch(app.base + '/api/categories')).json()
  assert.equal(cats.length, 1)
  assert.equal(cats[0].count, 1)

  // Rename category
  const updatedCat = await (await app.post('category-update', { id: cat.id, name: 'App 端', color: '#10B981' })).json()
  assert.equal(updatedCat.name, 'App 端')

  // Duplicate board inherits category
  const dup = await (await app.post('board-duplicate', { id: 'weekend' })).json()
  assert.notEqual(dup.id, 'weekend')
  assert.equal(dup.categoryId, cat.id)
  assert(dup.title.endsWith('副本'))

  // Rename duplicate board
  const renamed = await (await app.post('board-rename', { id: dup.id, title: '全新命名' })).json()
  assert.equal(renamed.title, '全新命名')
  assert.equal(renamed.rev, 2)

  // Deleting category moves boards back to uncategorized without deleting boards
  assert.equal((await app.post('category-delete', { id: cat.id })).status, 200)
  const afterDelCat = await (await fetch(app.base + '/api/list')).json()
  assert.equal(afterDelCat.length, 2)
  assert(afterDelCat.every((b) => b.categoryId === null))

  // Delete duplicate board
  assert.equal((await app.post('board-delete', { id: dup.id })).status, 200)
  const afterDelBoard = await (await fetch(app.base + '/api/list')).json()
  assert.equal(afterDelBoard.length, 1)
  assert.equal(afterDelBoard[0].id, 'weekend')
})
