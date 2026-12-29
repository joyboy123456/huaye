import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

// 在开发机上预渲染内置插画，避免设备首次打开时执行 SVG 噪声滤镜。
const bundle = await build({ entryPoints: ['client/covers.ts'], write: false, format: 'esm' })
const { covers } = await import('data:text/javascript,' + encodeURIComponent(bundle.outputFiles[0].text))
const browser = await chromium.launch({ executablePath: process.argv[2] || undefined })
try {
  const page = await browser.newPage()
  mkdirSync('client/tablet/covers', { recursive: true })
  for (const [name, src] of Object.entries(covers)) {
    const url = await page.evaluate(async (image) => {
      const img = new Image()
      img.src = image
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 960
      canvas.height = 780
      canvas.getContext('2d').drawImage(img, 0, 0, 960, 780)
      return canvas.toDataURL('image/webp', 0.93)
    }, src)
    writeFileSync('client/tablet/covers/' + name + '.webp', Buffer.from(url.split(',')[1], 'base64'))
  }
} finally {
  await browser.close()
}
