import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'

const read = (name) => readFileSync(name, 'utf8')
const logo = 'data:image/svg+xml;base64,' + readFileSync('plugins/huaye/assets/huaye.svg').toString('base64')
const font = readFileSync('client/tablet/matrix.otf').toString('base64')
const pictures = {
  name: 'tablet-covers',
  setup(b) {
    b.onLoad({ filter: /[/\\]client[/\\]covers\.ts$/ }, () => {
      const covers = Object.fromEntries(
        readdirSync('client/tablet/covers')
          .filter((f) => f.endsWith('.webp'))
          .map((f) => [
            f.slice(0, -5),
            'data:image/webp;base64,' + readFileSync('client/tablet/covers/' + f).toString('base64'),
          ]),
      )
      return { contents: 'export const covers = ' + JSON.stringify(covers) }
    })
  },
}
const result = await build({
  plugins: [pictures],
  entryPoints: ['client/tablet/start.tsx'],
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'chrome105',
  jsx: 'automatic',
  minify: true,
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const script = result.outputFiles[0].text.replaceAll('LOGO_DATA', logo).replace(/<\/script/gi, '<\\/script')
const hash = createHash('sha256').update(script).digest('base64')
const notice = [
  'third-party/open-vetta/NOTICE',
  'third-party/open-vetta/LICENSE',
  'third-party/DEPENDENCIES.txt',
]
  .map(read)
  .join('\n')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src https:; base-uri 'none'; form-action 'none'">
<title>画页 · 平板</title><style>@font-face{font-family:"Huaye Matrix";src:url(data:font/otf;base64,${font}) format("opentype");font-display:swap}
${read('client/tablet/tablet.css')}</style></head>
<body><div id="app"></div><script>${script}</script><template>${notice}</template></body></html>`
mkdirSync('dist', { recursive: true })
writeFileSync('dist/huaye-tablet.html', html)
console.log('平板页面已生成 · ' + Math.round(Buffer.byteLength(html) / 1024) + ' KiB')
