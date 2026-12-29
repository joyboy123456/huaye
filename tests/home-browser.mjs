import { chromium } from 'playwright-core'
import { environment } from './env.mjs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync } from 'node:fs'
import assert from 'node:assert/strict'

const scratch = join(homedir(), '.cache/huaye-home')
mkdirSync(scratch, { recursive: true })
const home = mkdtempSync(join(scratch, 'trial-'))
const app = await environment(home)
const ctx = await chromium.launchPersistentContext(join(home, 'chromium'), {
  executablePath: process.argv[2] || undefined,
  artifactsDir: home,
  ignoreDefaultArgs: ['--disable-dev-shm-usage'],
  viewport: { width: 1369, height: 739 },
  hasTouch: true,
})
try {
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const label = (name) => p.getByLabel(name, { exact: true })
  const q = (s) => p.locator(s)
  const go = async () => {
    await p.goto(app.base)
    await q('[data-project-card=weekend] .homeThumbFrame').waitFor()
  }
  await go()
  await button('项目分类').tap()
  await button('新建分类').tap()
  await q('input[name=name]').fill('平板原型')
  await button('创建分类').tap()
  await button('项目分类').tap()
  await q('.homeCatBtn').filter({ hasText: '平板原型' }).tap()
  await label('新项目名称').fill('看展手册')
  await button('从模板开始').tap()
  assert.equal(await q('input[name=title]').inputValue(), '看展手册')
  await q('select[name=template]').selectOption('tablet')
  await button('创建并进入画布').tap()
  await p.waitForURL(/\?id=/)
  const id = new URL(p.url()).searchParams.get('id')
  const { doc } = await (await fetch(app.base + '/api/open?id=' + id)).json()
  assert.equal(doc.title, '看展手册')
  assert.deepEqual(
    doc.frames.map((f) => [f.width, f.height]),
    [[1280, 800]],
  )
  await go()
  await q('[data-project-card="' + id + '"] .homeCatPill')
    .filter({ hasText: '平板原型' })
    .waitFor()
  await p.keyboard.press('Control+k')
  assert.equal(await label('搜索项目').evaluate((el) => el === document.activeElement), true)
  await label('搜索项目').fill('周末')
  assert.equal(await q('[data-project-card]').count(), 1)
  await button('预览 周末旅行指南').tap()
  await q('[data-element=hero]').tap()
  await q('[data-element=plan]').waitFor()
  await p.getByTitle('返回工作台').tap()
  assert.equal(await label('搜索项目').inputValue(), '周末')
  await button('清除搜索').tap()
  await p.getByTitle('列表视图').tap()
  assert.equal(await q('[data-project-row]').count(), 2)
  await label('排序方式').selectOption('title')
  await p.getByTitle('卡片网格').tap()
  await button('项目操作 周末旅行指南').tap()
  await button('重命名').tap()
  await p.keyboard.press('Escape')
  await q('.dialog').waitFor({ state: 'hidden' })
  for (const width of [1440, 1024, 820, 710, 600, 390, 320]) {
    await p.setViewportSize({ width, height: 760 })
    await p.waitForTimeout(100)
    const problems = await p.evaluate(() => {
      const shell = document.querySelector('.homeShell')
      return [
        shell.scrollWidth - shell.clientWidth,
        ...Array.from(
          document.querySelectorAll('.homeCardStage,.homeTopTools,.homeFilters,.workspaceCreator'),
          (el) => Math.max(0, el.getBoundingClientRect().right - innerWidth),
        ),
      ]
    })
    assert.ok(
      problems.every((x) => x < 1),
      width + ' 发生溢出 ' + problems,
    )
  }
  await button('预览 周末旅行指南').tap()
  await q('[data-element=hero]').waitFor()
  await p.getByTitle('返回工作台').tap()
  await p.getByTitle('浅色外观').tap()
  assert.equal(await q('html').getAttribute('data-theme'), 'light')
  await label('新项目名称').fill('空白画布')
  await button('新建画布').tap()
  await p.waitForURL(/\?id=/)
  const newId = new URL(p.url()).searchParams.get('id')
  const blank = await (await fetch(app.base + '/api/open?id=' + newId)).json()
  assert.equal(blank.doc.title, '空白画布')
  assert.equal(blank.doc.frames.length, 0)
  assert.deepEqual(errors, [])
  console.log('工作台创建、分类、搜索、预览跳转、列表、主题、窄屏布局通过')
} finally {
  await ctx.close()
  await app.close()
}
