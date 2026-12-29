import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { transformSync } from 'esbuild'

// Node 22.14 默认未启用 TypeScript 类型擦除，复用项目的构建工具。
const source = readFileSync(new URL('../shared/pixelDiff.ts', import.meta.url), 'utf8')
const { code } = transformSync(source, { loader: 'ts', format: 'esm' })
const { pixelDiff } = await import('data:text/javascript,' + encodeURIComponent(code))
const rgba = (...bytes) => new Uint8ClampedArray(bytes)

test('pixel mask uses a strict per-channel threshold while mean error counts every channel', () => {
  const ref = rgba(0, 0, 0, 255, 10, 10, 10, 255)
  const page = rgba(8, 8, 8, 255, 10, 1, 10, 255)
  const diff = pixelDiff(ref, page)
  assert.equal(diff.changed, 1)
  assert.equal(diff.ratio, 0.5)
  assert.equal(diff.meanAbsDiff, 5.5)
  assert.deepEqual(diff.pixels, rgba(0, 0, 0, 0, 255, 0, 0, 255))
  assert.equal(pixelDiff(ref, page, 0).ratio, 1)
  assert.equal(pixelDiff(ref, page, 255).ratio, 0)
})

test('transparent and translucent pixels compare by their visible color on white', () => {
  const ref = rgba(20, 0, 255, 0, 255, 0, 0, 128)
  const page = rgba(255, 255, 255, 255, 255, 127, 127, 255)
  const diff = pixelDiff(ref, page, 0)
  assert.equal(diff.meanAbsDiff, 0)
  assert.equal(diff.changed, 0)
  assert.deepEqual(diff.pixels, new Uint8ClampedArray(8))
  assert.equal(pixelDiff(rgba(0, 0, 0, 0), rgba(0, 0, 0, 255)).meanAbsDiff, 255)
})

test('invalid RGBA arrays and invalid tolerance values are rejected', () => {
  const valid = rgba(0, 0, 0, 0)
  for (const invalid of [rgba(), rgba(1, 2, 3)]) assert.throws(() => pixelDiff(invalid, invalid), RangeError)
  assert.throws(() => pixelDiff(valid, new Uint8ClampedArray(8)), RangeError)
  for (const value of [-1, 256, NaN, Infinity]) assert.throws(() => pixelDiff(valid, valid, value), RangeError)
})
