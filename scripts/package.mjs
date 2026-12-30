import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { resolve, relative, sep } from 'node:path'
import { zipSync } from 'fflate'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { buildPlugin } from './codex-plugin.mjs'
execFileSync(process.execPath, ['scripts/build.mjs', '--plugin'], { stdio: 'inherit' })
const items = {}
function put(path) {
  const bytes = readFileSync(path)
  items['huaye/' + path.split(sep).join('/')] =
    path === '画页.command' ? [bytes, { os: 3, attrs: 0o100755 << 16 }] : bytes
}
for (const path of [
  'huaye.html',
  'start.mjs',
  'README.md',
  'LICENSE',
  '画页.command',
  'macos/Info.plist',
  'macos/main.swift',
  'macos/Workspace.swift',
  '启动画页.cmd',
  'AGENTS.example.md',
  'package-lock.json',
  'package.json',
  'tsconfig.json',
  ...buildPlugin(),
  // Antigravity 仍连接独立启动的本机服务，旧 Codex 运行时不再分发。
  'plugins/huaye/plugin.json',
  'plugins/huaye/mcp_config.json',
  'plugins/huaye/skills/canvas-design/SKILL.md',
  'plugins/huaye/skills/web-rebuild/SKILL.md',
  'plugins/huaye/assets/huaye.png',
  'plugins/huaye/assets/huaye.svg',
  'scripts/reference-runtime.html',
  'third-party/DEPENDENCIES.txt',
  'third-party/open-vetta/LICENSE',
  'third-party/open-vetta/NOTICE',
  'third-party/open-vetta/PROVENANCE.json',
  'examples/周日看展.huaye.json',
  'tests/browser.mjs',
  'tests/browser-mcp.mjs',
  'tests/codex.mjs',
  'tests/env.mjs',
  'tests/forward.test.mjs',
  'tests/pixelDiff.test.mjs',
  'tests/plugin.mjs',
  'tests/presence.test.mjs',
  'tests/reference-browser.mjs',
  'tests/reference.test.mjs',
  'tests/server.test.mjs',
  'tests/share.test.mjs',
  'tests/workspace.test.mjs',
])
  put(path)
// 同时兼容读取便携 mcp.json 的客户端，避免引用未分发的旧 stdio 进程。
items['huaye/plugins/huaye/mcp.json'] = Buffer.from(JSON.stringify({
  $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
  mcpServers: { huaye: { type: 'streamable-http', url: 'http://127.0.0.1:41866/mcp' } },
}, null, 2) + '\n')
for (const dir of [
  'shared',
  'client',
  'server',
  'vetta',
  'scripts',
  // 网页浏览器通过独立的 Node 子进程加载，保留 Playwright 的目录结构及许可证。
  'node_modules/playwright-core',
]) {
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue
    const path = relative(process.cwd(), resolve(file.parentPath, file.name))
    if (path.split(sep).some((part) => part.startsWith('.'))) continue
    if (dir === 'node_modules/playwright-core' || /\.(?:mjs|tsx?|css)$/.test(file.name)) put(path)
  }
}
const manifest = JSON.parse(readFileSync('third-party/open-vetta/PROVENANCE.json', 'utf8'))
for (const [file, item] of Object.entries(manifest.modules)) {
  const content = items['huaye/vetta/' + file]
  if (item.adapted && !content.toString('utf8').includes('Derived from Open Vetta'))
    throw Error('Missing modification notice: ' + file)
  if (!item.adapted && createHash('sha256').update(content).digest('hex') !== item.upstreamSha256)
    throw Error('Extraction mismatch: ' + file)
}
mkdirSync('dist', { recursive: true })
writeFileSync('dist/huaye.zip', zipSync(items, { level: 7 }))
console.log('Verified canvas sources and packaged', Object.keys(items).length, 'files')
