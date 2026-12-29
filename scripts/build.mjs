import { canvasCSS } from './canvas-css.mjs'
import { buildPlugin, packagePlugin } from './codex-plugin.mjs'
import { build } from 'esbuild'
import fs from 'node:fs'
import { dirname, resolve } from 'node:path'
const raw = {
  name: 'embed',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (a) => ({
      path: resolve(a.resolveDir, a.path.slice(0, -4)),
      namespace: 'raw',
    }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({
      contents: fs.readFileSync(a.path, 'utf8'),
      loader: 'text',
    }))
  },
}
export const compile = (entry, platform) =>
  build({
    entryPoints: [entry],
    plugins: [raw],
    bundle: true,
    write: false,
    metafile: true,
    platform,
    target: platform === 'browser' ? 'es2021' : 'node22',
    jsx: 'automatic',
    format: platform === 'browser' ? 'iife' : 'esm',
    minify: platform === 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'inline',
    ...(platform === 'node'
      ? {
          banner: {
            js: 'import {createRequire as makeRequire} from "node:module";const require=makeRequire(import.meta.url);',
          },
        }
      : {}),
  })
const client = await compile('client/start.tsx', 'browser')
const runtime = await compile('client/referenceRuntime.tsx', 'browser')
const style = [
  fs.readFileSync('client/app.css', 'utf8'),
  await canvasCSS(),
  fs.readFileSync('client/shell.css', 'utf8'),
  fs.readFileSync('client/web-browser.css', 'utf8'),
  fs.readFileSync('client/reference-bar.css', 'utf8'),
].join('\n')
const page = (bundle) =>
  '<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>画页 · 原型设计</title><style>' +
  style +
  '</style><div id="app"></div><script>' +
  bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') +
  '</script></html>'
const html = page(client)
fs.writeFileSync('scripts/reference-runtime.html', page(runtime))
fs.writeFileSync('huaye.html', html)
console.log('Offline canvas:', html.length)
const results = [client, runtime]
if (fs.existsSync('server/start.mjs')) {
  const server = await compile('server/start.mjs', 'node')
  fs.writeFileSync('start.mjs', server.outputFiles[0].text)
  results.push(server)
}
const packages = new Set(['node_modules/tailwindcss'])
for (const r of results)
  for (const path of Object.keys(r.metafile.inputs)) {
    const name = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
    if (name) packages.add(name)
  }
const notices = [...packages]
  .sort()
  .map((dir) => {
    const { name, version } = JSON.parse(fs.readFileSync(dir + '/package.json', 'utf8'))
    const files = fs.readdirSync(dir).filter((file) => /^(license|notice|copying)(\.|$)/i.test(file))
    if (!files.length) throw Error('Missing license for ' + name)
    return (
      name + ' ' + version + '\n' + files.map((file) => fs.readFileSync(dir + '/' + file, 'utf8')).join('\n')
    )
  })
  .join('\n\n')
fs.writeFileSync('third-party/DEPENDENCIES.txt', notices)
const notice = [
  'Open Vetta canvas components, Copyright 2026 Vetta, with modifications by Huaye.',
  fs.readFileSync('third-party/open-vetta/NOTICE', 'utf8'),
  fs.readFileSync('third-party/open-vetta/LICENSE', 'utf8'),
  notices,
].join('\n')
fs.writeFileSync(
  'huaye.html',
  html.replace(
    '</html>',
    () =>
      '<template id="notices">' +
      notice.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</template></html>',
  ),
)
const pluginFiles = buildPlugin()
if (process.argv.includes('--plugin')) packagePlugin(pluginFiles)
